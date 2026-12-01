<?php
/**
 * Доступ к таблицам базы данных career_match.
 * Читает базу знаний целиком, записывает изменения эксперта одной транзакцией
 * и ведёт журнал подборов в таблице RECOMMENDATIONS.
 */
declare(strict_types=1);

final class KnowledgeRepository
{
    public function __construct(private readonly PDO $db)
    {
    }

    /** База знаний для браузера: справочники, правила, проверки ввода и тестовые пользователи. */
    public function load(): array
    {
        $editable = $this->editable();

        return $editable + [
            'professions' => array_map(static fn (array $p) => [
                'prof_id' => (int) $p['prof_id'],
                'title' => $p['title'],
                'category' => $p['category'],
                'descr' => $p['descr'],
                'avg_sal' => $p['avg_sal'] === null ? null : (float) $p['avg_sal'],
            ], $this->db->query('SELECT prof_id, title, category, descr, avg_sal FROM PROFESSIONS ORDER BY prof_id')->fetchAll()),

            'requirements' => array_map(static fn (array $r) => [
                'prof_id' => (int) $r['prof_id'],
                'skl_id' => (int) $r['skl_id'],
                'weight' => (float) $r['weight'],
                'is_req' => (bool) $r['is_req'],
            ], $this->db->query('SELECT prof_id, skl_id, weight, is_req FROM REQUIREMENTS ORDER BY prof_id, skl_id')->fetchAll()),

            'validations' => array_map(static fn (array $v) => [
                'field' => $v['field_name'],
                'condition' => $v['condition'],
                'message' => $v['err_msg'],
            ], $this->db->query('SELECT field_name, `condition`, err_msg FROM VALIDATIONS ORDER BY rul_id')->fetchAll()),

            'testUsers' => $this->testUsers(),
            'revision' => self::revisionOf($editable),
        ];
    }

    /** Редактируемая экспертом часть: правила, поправки, навыки. */
    public function editable(): array
    {
        return [
            'rules' => array_map(static fn (array $r) => [
                'rul_id' => (int) $r['rul_id'],
                'name' => $r['name'],
                'condition' => $r['condition'],
                'conclusion' => $r['conclusion'],
                'priority' => (int) $r['priority'],
            ], $this->db->query('SELECT rul_id, name, `condition`, conclusion, priority FROM KNOWLEDGE ORDER BY rul_id')->fetchAll()),

            'comparisons' => array_map(static fn (array $c) => [
                'rul_id' => (int) $c['rul_id'],
                'prof_id' => (int) $c['prof_id'],
                'cond_type' => $c['cond_type'],
                'operator' => $c['operator'],
                'value' => $c['value'],
                'action' => $c['action'],
            ], $this->db->query('SELECT rul_id, prof_id, cond_type, operator, value, action FROM COMPARISONS ORDER BY rul_id')->fetchAll()),

            'skills' => array_map(static fn (array $s) => [
                'skl_id' => (int) $s['skl_id'],
                'name' => $s['name'],
                'type' => $s['type'],
                'aliases' => $s['aliases'],
            ], $this->db->query('SELECT skl_id, name, type, aliases FROM SKILLS ORDER BY skl_id')->fetchAll()),
        ];
    }

    /**
     * Версия базы знаний. Редактор присылает версию, с которой начал правку;
     * если база успела измениться, запись отклоняется, и чужие изменения не теряются.
     */
    public static function revisionOf(array $editable): string
    {
        return sha1(json_encode($editable, JSON_UNESCAPED_UNICODE));
    }

    public function professions(): array
    {
        return $this->db->query('SELECT prof_id, title FROM PROFESSIONS')->fetchAll();
    }

    /** @return int[] навыки, на которые ссылается REQUIREMENTS */
    public function requiredSkillIds(): array
    {
        return array_map('intval', $this->db->query('SELECT DISTINCT skl_id FROM REQUIREMENTS')->fetchAll(PDO::FETCH_COLUMN));
    }

    /**
     * Заменяет правила, поправки и справочник навыков одной транзакцией:
     * либо записывается всё, либо ничего.
     */
    public function replaceEditable(array $snapshot): void
    {
        $this->db->beginTransaction();
        try {
            $this->db->exec('DELETE FROM KNOWLEDGE');
            $rule = $this->db->prepare('INSERT INTO KNOWLEDGE (rul_id, name, `condition`, conclusion, priority, upd_by) VALUES (?, ?, ?, ?, ?, NULL)');
            foreach ($snapshot['rules'] as $r) {
                $rule->execute([$r['rul_id'], trim($r['name']), trim($r['condition']), $r['conclusion'], $r['priority']]);
            }

            $this->db->exec('DELETE FROM COMPARISONS');
            $comparison = $this->db->prepare('INSERT INTO COMPARISONS (rul_id, prof_id, cond_type, operator, value, action, upd_by) VALUES (?, ?, ?, ?, ?, ?, NULL)');
            foreach ($snapshot['comparisons'] as $c) {
                $comparison->execute([$c['rul_id'], $c['prof_id'], $c['cond_type'], $c['operator'], (string) $c['value'], $c['action']]);
            }

            // Навыки обновляются, а не пересоздаются: на них ссылается REQUIREMENTS.
            $keepIds = array_column($snapshot['skills'], 'skl_id');
            $existing = array_map('intval', $this->db->query('SELECT skl_id FROM SKILLS')->fetchAll(PDO::FETCH_COLUMN));
            $delete = $this->db->prepare('DELETE FROM SKILLS WHERE skl_id = ?');
            foreach (array_diff($existing, $keepIds) as $id) {
                $delete->execute([$id]);
            }
            $skill = $this->db->prepare('INSERT INTO SKILLS (skl_id, name, type, aliases) VALUES (?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE name = VALUES(name), type = VALUES(type), aliases = VALUES(aliases)');
            foreach ($snapshot['skills'] as $s) {
                $type = in_array($s['type'] ?? null, ['hard', 'soft'], true) ? $s['type'] : 'hard';
                $skill->execute([$s['skl_id'], trim($s['name']), $type, $s['aliases'] ?? null]);
            }

            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /** Последний профиль и последняя цель каждого пользователя. */
    private function testUsers(): array
    {
        $sql = 'SELECT u.usr_id, u.email, p.exp_years, p.edu_level, p.skills, g.sal_min
            FROM USERS u
            JOIN PROFILES p ON p.prfl_id = (SELECT MAX(prfl_id) FROM PROFILES WHERE usr_id = u.usr_id)
            LEFT JOIN GOALS g ON g.goal_id = (SELECT MAX(goal_id) FROM GOALS WHERE usr_id = u.usr_id)
            WHERE u.status = \'active\'
            ORDER BY u.usr_id';

        return array_map(static fn (array $u) => [
            'usr_id' => (int) $u['usr_id'],
            'email' => $u['email'],
            'exp_years' => $u['exp_years'] === null ? null : (int) $u['exp_years'],
            'edu_level' => $u['edu_level'],
            'skills' => $u['skills'] ?? '',
            'sal_min' => $u['sal_min'] === null ? null : (float) $u['sal_min'],
        ], $this->db->query($sql)->fetchAll());
    }

    // ---------- журнал подборов ----------

    /** Записывает результат одного подбора; все строки получают одно время created_at. */
    public function saveRecommendations(?int $userId, array $rows): void
    {
        $this->db->beginTransaction();
        try {
            $now = $this->db->query('SELECT NOW()')->fetchColumn();
            $insert = $this->db->prepare('INSERT INTO RECOMMENDATIONS (usr_id, prof_id, score, matched, filtered, rank_pos, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
            foreach ($rows as $row) {
                $insert->execute([$userId, $row['prof_id'], $row['score'], (int) $row['matched'], (int) $row['filtered'], $row['rank_pos'], $now]);
            }
            $this->db->commit();
        } catch (Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    /** Последние подборы: один подбор = строки одного пользователя с одинаковым временем. */
    public function recentRuns(int $limit = 10): array
    {
        $statement = $this->db->prepare('SELECT r.created_at, r.usr_id, u.email,
                SUM(r.rank_pos IS NOT NULL) AS ranked,
                MAX(CASE WHEN r.rank_pos = 1 THEN p.title END) AS top
            FROM RECOMMENDATIONS r
            LEFT JOIN USERS u ON u.usr_id = r.usr_id
            LEFT JOIN PROFESSIONS p ON p.prof_id = r.prof_id
            GROUP BY r.created_at, r.usr_id, u.email
            ORDER BY r.created_at DESC
            LIMIT ?');
        $statement->bindValue(1, $limit, PDO::PARAM_INT);
        $statement->execute();

        return array_map(static fn (array $run) => [
            'time' => $run['created_at'],
            'who' => $run['email'] ?? 'анкета без пользователя',
            'top' => $run['top'] ?? 'нет подходящих',
            'count' => (int) $run['ranked'],
        ], $statement->fetchAll());
    }
}

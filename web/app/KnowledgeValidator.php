<?php
/**
 * Серверная проверка базы знаний перед записью в MySQL.
 *
 * Интеллектуальный анализ (невыполнимые условия, дубли, конфликты) выполняет
 * редактор в браузере. Сервер браузеру не доверяет и проверяет то, без чего
 * данные станут некорректными: формат правил, словарь фактов, ссылки на
 * профессии и навыки, длины полей и целостность справочника навыков.
 */
declare(strict_types=1);

final class KnowledgeValidator
{
    private const FACT_OPERATORS = [
        'exp_years' => ['>=', '>', '<=', '<', '=', '!='],
        'edu_level' => ['=', '!='],
        'has_skill' => ['=', '!='],
    ];
    private const EDUCATION = ['school', 'college', 'bachelor', 'master', 'phd'];
    private const MAX_ITEMS = 500;
    private const MAX_NAME = 255;
    private const MAX_PRIORITY = 1000000;

    /** @var string[] */
    private array $errors = [];

    /**
     * @param array $snapshot  редактируемая часть: rules, comparisons, skills
     * @param array $professions  строки PROFESSIONS
     * @param int[] $requiredSkillIds  навыки, на которые ссылается REQUIREMENTS
     * @return string[] список ошибок; пустой список означает, что данные корректны
     */
    public function validate(array $snapshot, array $professions, array $requiredSkillIds): array
    {
        $this->errors = [];
        foreach (['rules', 'comparisons', 'skills'] as $part) {
            if (!isset($snapshot[$part]) || !is_array($snapshot[$part]) || !array_is_list($snapshot[$part])) {
                $this->errors[] = "Нет списка {$part}.";
            } elseif (count($snapshot[$part]) > self::MAX_ITEMS) {
                $this->errors[] = "Слишком много элементов в {$part}.";
            }
        }
        if ($this->errors) {
            return $this->errors;
        }

        $skillNames = $this->validateSkills($snapshot['skills'], $requiredSkillIds);
        $titles = array_column($professions, 'title');
        $professionIds = array_map('intval', array_column($professions, 'prof_id'));
        $this->validateRules($snapshot['rules'], $titles, $skillNames);
        $this->validateComparisons($snapshot['comparisons'], $professionIds);

        return $this->errors;
    }

    /** @return string[] названия навыков */
    private function validateSkills(array $skills, array $requiredSkillIds): array
    {
        $ids = [];
        $spellings = [];
        $names = [];
        foreach ($skills as $i => $skill) {
            $label = 'Навык №' . ($i + 1);
            $id = $skill['skl_id'] ?? null;
            $name = trim((string) ($skill['name'] ?? ''));
            if (!is_int($id) || $id < 1 || isset($ids[$id])) {
                $this->errors[] = "{$label}: неверный или повторяющийся skl_id.";
                continue;
            }
            $ids[$id] = true;
            if ($name === '' || mb_strlen($name) > self::MAX_NAME || preg_match('/[,;]/u', $name)) {
                $this->errors[] = "{$label}: название пустое, длиннее 255 символов или содержит запятую.";
                continue;
            }
            $names[] = $name;
            $aliases = $skill['aliases'] ?? null;
            if ($aliases !== null && (!is_string($aliases) || mb_strlen($aliases) > 1000)) {
                $this->errors[] = "Навык {$name}: синонимы должны быть строкой не длиннее 1000 символов.";
                continue;
            }
            $terms = array_merge([$name], $aliases === null ? [] : array_filter(array_map('trim', explode(',', $aliases)), 'strlen'));
            foreach ($terms as $term) {
                $key = self::normalize($term);
                if (isset($spellings[$key]) && $spellings[$key] !== $name) {
                    $this->errors[] = "Написание «{$term}» относится сразу к навыкам {$spellings[$key]} и {$name}.";
                }
                $spellings[$key] = $name;
            }
        }
        foreach ($requiredSkillIds as $requiredId) {
            if (!isset($ids[$requiredId])) {
                $this->errors[] = "Навык с skl_id {$requiredId} используется в требованиях профессий и не может быть удалён.";
            }
        }
        return $names;
    }

    private function validateRules(array $rules, array $titles, array $skillNames): void
    {
        $ids = [];
        foreach ($rules as $i => $rule) {
            $id = $rule['rul_id'] ?? null;
            $label = is_int($id) ? "K{$id}" : 'Правило №' . ($i + 1);
            if (!is_int($id) || $id < 1 || isset($ids[$id])) {
                $this->errors[] = "{$label}: неверный или повторяющийся rul_id.";
                continue;
            }
            $ids[$id] = true;
            $name = trim((string) ($rule['name'] ?? ''));
            if ($name === '' || mb_strlen($name) > self::MAX_NAME) {
                $this->errors[] = "{$label}: название пустое или длиннее 255 символов.";
            }
            $priority = $rule['priority'] ?? null;
            if (!is_int($priority) || $priority < 0 || $priority > self::MAX_PRIORITY) {
                $this->errors[] = "{$label}: приоритет должен быть целым числом от 0 до 1000000.";
            }
            if (!preg_match('/^(recommend|exclude): *(.+)$/u', (string) ($rule['conclusion'] ?? ''), $m) || !in_array(trim($m[2]), $titles, true)) {
                $this->errors[] = "{$label}: вывод должен иметь вид «recommend: профессия» или «exclude: профессия» с профессией из справочника.";
            }
            $this->validateCondition($label, (string) ($rule['condition'] ?? ''), $skillNames);
        }
    }

    private function validateCondition(string $label, string $condition, array $skillNames): void
    {
        $condition = trim($condition);
        if ($condition === '' || mb_strlen($condition) > 2000) {
            $this->errors[] = "{$label}: условие пустое или слишком длинное.";
            return;
        }
        foreach (preg_split('/\s+AND\s+/u', $condition) as $fragment) {
            if (!preg_match('/^(\S+)\s+(!=|<=|>=|=|<|>)\s+(.+)$/u', trim($fragment), $m)) {
                $this->errors[] = "{$label}: часть «{$fragment}» не соответствует виду «факт оператор значение».";
                continue;
            }
            [, $fact, $op, $value] = $m;
            $value = trim($value);
            if (!isset(self::FACT_OPERATORS[$fact])) {
                $this->errors[] = "{$label}: неизвестный факт «{$fact}».";
            } elseif (!in_array($op, self::FACT_OPERATORS[$fact], true)) {
                $this->errors[] = "{$label}: оператор «{$op}» недопустим для факта {$fact}.";
            } elseif ($fact === 'exp_years' && !preg_match('/^(0|[1-9]\d*)$/', $value)) {
                $this->errors[] = "{$label}: опыт сравнивается с целым числом.";
            } elseif ($fact === 'edu_level' && !in_array($value, self::EDUCATION, true)) {
                $this->errors[] = "{$label}: неизвестный уровень образования «{$value}».";
            } elseif ($fact === 'has_skill' && !in_array($value, $skillNames, true)) {
                $this->errors[] = "{$label}: навыка «{$value}» нет в справочнике.";
            }
        }
    }

    private function validateComparisons(array $comparisons, array $professionIds): void
    {
        $ids = [];
        foreach ($comparisons as $i => $comparison) {
            $id = $comparison['rul_id'] ?? null;
            $label = is_int($id) ? "C{$id}" : 'Поправка №' . ($i + 1);
            if (!is_int($id) || $id < 1 || isset($ids[$id])) {
                $this->errors[] = "{$label}: неверный или повторяющийся rul_id.";
                continue;
            }
            $ids[$id] = true;
            $ok = in_array($comparison['prof_id'] ?? null, $professionIds, true)
                && ($comparison['cond_type'] ?? null) === 'exp_years'
                && in_array($comparison['operator'] ?? null, self::FACT_OPERATORS['exp_years'], true)
                && preg_match('/^(0|[1-9]\d*)$/', (string) ($comparison['value'] ?? ''))
                && preg_match('/^score [+-]= (\d+(?:\.\d+)?)$/', (string) ($comparison['action'] ?? ''), $m)
                && (float) $m[1] > 0;
            if (!$ok) {
                $this->errors[] = "{$label}: поправка должна ссылаться на профессию и иметь вид «опыт оператор число, score += N».";
            }
        }
    }

    /** «Python 3» и «python3» считаются одним написанием. */
    public static function normalize(string $text): string
    {
        return mb_strtolower(preg_replace('/\s+/u', '', $text));
    }
}

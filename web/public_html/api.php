<?php
/**
 * Единственная точка входа серверной части: api.php?action=...
 *
 * GET  knowledge        база знаний (читать может любой посетитель)
 * GET  session          вошёл ли эксперт; CSRF-токен для изменяющих запросов
 * POST login            вход эксперта по паролю
 * POST logout           выход
 * POST knowledge        сохранить правила, поправки и навыки (только эксперт)
 * POST reset            вернуть исходную базу знаний (только эксперт)
 * POST recommendations  записать результат подбора в RECOMMENDATIONS
 * GET  journal          последние подборы
 */
declare(strict_types=1);

$config = require __DIR__ . '/../app/bootstrap.php';

Auth::startSession();
$auth = new Auth($config['editor']['password_hash']);
$repository = new KnowledgeRepository(Database::connect($config['db']));

$action = (string) ($_GET['action'] ?? '');
$method = $_SERVER['REQUEST_METHOD'];
$route = "{$method} {$action}";

/** Тело POST-запроса в формате JSON (не больше 1 МБ). */
function jsonBody(): array
{
    $raw = file_get_contents('php://input', false, null, 0, 1048576);
    $data = json_decode($raw === false ? '' : $raw, true);
    if (!is_array($data)) {
        respond(400, ['error' => 'Ожидается JSON-объект.']);
    }
    return $data;
}

/** Изменять базу знаний может только вошедший эксперт с верным CSRF-токеном. */
function requireEditor(Auth $auth): void
{
    if (!$auth->authorize($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
        respond(401, ['error' => 'Нужно войти в редактор.']);
    }
}

/** Сохраняет снимок базы знаний, если он корректен и база не изменилась с момента загрузки. */
function saveSnapshot(KnowledgeRepository $repository, array $snapshot, mixed $baseRevision): never
{
    if (!is_string($baseRevision) || !hash_equals(KnowledgeRepository::revisionOf($repository->editable()), $baseRevision)) {
        respond(409, ['error' => 'База знаний изменилась с момента загрузки (возможно, в другой вкладке). Обновите страницу.']);
    }
    $errors = (new KnowledgeValidator())->validate($snapshot, $repository->professions(), $repository->requiredSkillIds());
    if ($errors) {
        respond(422, ['error' => 'Данные не прошли проверку на сервере.', 'details' => $errors]);
    }
    $repository->replaceEditable($snapshot);
    respond(200, $repository->load());
}

switch ($route) {
    case 'GET knowledge':
        respond(200, $repository->load());

    case 'GET session':
        respond(200, ['editor' => $auth->isEditor(), 'csrf' => $auth->csrfToken()]);

    case 'POST login':
        $error = $auth->login((string) (jsonBody()['password'] ?? ''));
        if ($error !== null) {
            respond(401, ['error' => $error]);
        }
        respond(200, ['editor' => true, 'csrf' => $auth->csrfToken()]);

    case 'POST logout':
        $auth->logout();
        respond(200, ['editor' => false, 'csrf' => null]);

    case 'POST knowledge':
        requireEditor($auth);
        $body = jsonBody();
        saveSnapshot($repository, (array) ($body['snapshot'] ?? []), $body['baseRevision'] ?? null);

    case 'POST reset':
        requireEditor($auth);
        saveSnapshot($repository, require __DIR__ . '/../app/seed.php', jsonBody()['baseRevision'] ?? null);

    case 'POST recommendations':
        $body = jsonBody();
        $rows = $body['rows'] ?? null;
        $userId = $body['usr_id'] ?? null;
        $professionIds = array_map('intval', array_column($repository->professions(), 'prof_id'));
        $valid = is_array($rows) && array_is_list($rows) && count($rows) > 0 && count($rows) <= count($professionIds)
            && ($userId === null || (is_int($userId) && in_array($userId, array_column($repository->load()['testUsers'], 'usr_id'), true)));
        foreach ($valid ? $rows : [] as $row) {
            $valid = $valid
                && in_array($row['prof_id'] ?? null, $professionIds, true)
                && is_numeric($row['score'] ?? null) && $row['score'] >= 0 && $row['score'] <= 100
                && is_bool($row['matched'] ?? null) && is_bool($row['filtered'] ?? null)
                && (($row['rank_pos'] ?? null) === null || (is_int($row['rank_pos']) && $row['rank_pos'] > 0));
        }
        if (!$valid) {
            respond(422, ['error' => 'Неверный формат результата подбора.']);
        }
        $saved = $_SESSION['saves'] ?? [];
        $saved = array_filter($saved, static fn (int $time) => $time > time() - 3600);
        if (count($saved) >= 30) {
            respond(429, ['error' => 'Слишком много сохранений за час.']);
        }
        $repository->saveRecommendations($userId, $rows);
        $_SESSION['saves'] = [...$saved, time()];
        respond(201, ['saved' => count($rows)]);

    case 'GET journal':
        respond(200, ['runs' => $repository->recentRuns()]);

    default:
        respond(404, ['error' => 'Неизвестное действие.']);
}

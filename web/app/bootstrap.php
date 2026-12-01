<?php
/**
 * Начальная загрузка серверной части: подключает классы, читает настройки
 * и перехватывает необработанные ошибки, чтобы посетитель не увидел
 * подробности сервера (пути, текст SQL), а они попали в журнал ошибок.
 */
declare(strict_types=1);

require __DIR__ . '/Database.php';
require __DIR__ . '/KnowledgeRepository.php';
require __DIR__ . '/KnowledgeValidator.php';
require __DIR__ . '/Auth.php';

ini_set('display_errors', '0');
error_reporting(E_ALL);

/** Ответ в формате JSON и завершение запроса. */
function respond(int $status, array $body): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($body, JSON_UNESCAPED_UNICODE);
    exit;
}

set_exception_handler(static function (Throwable $e): void {
    error_log('[career-match] ' . $e::class . ': ' . $e->getMessage() . ' in ' . $e->getFile() . ':' . $e->getLine());
    respond(500, ['error' => 'Внутренняя ошибка сервера. Подробности записаны в журнал ошибок.']);
});

$configFile = __DIR__ . '/config.php';
if (!is_file($configFile)) {
    respond(500, ['error' => 'Нет файла настроек app/config.php: создайте его по образцу config.example.php.']);
}

return require $configFile;

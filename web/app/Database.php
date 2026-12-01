<?php
/**
 * Подключение к MySQL через PDO.
 * Здесь только открывается соединение и задаются настройки:
 * ошибки SQL превращаются в исключения, строки приходят массивами,
 * а подготовленные выражения выполняет сам MySQL (без имитации в PHP).
 * Сами запросы с параметрами «?» написаны в KnowledgeRepository.php.
 */
declare(strict_types=1);

final class Database
{
    /** Часовой пояс для NOW(): время в журнале подборов показывается по Красноярску. */
    private const TIME_ZONE = '+07:00';

    public static function connect(array $config): PDO
    {
        $dsn = sprintf('mysql:host=%s;dbname=%s;charset=%s', $config['host'], $config['name'], $config['charset']);

        $pdo = new PDO($dsn, $config['user'], $config['password'], [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,       // ошибка SQL -> исключение, а не тихий false
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,  // строки как ассоциативные массивы
            PDO::ATTR_EMULATE_PREPARES => false,               // настоящие подготовленные выражения на сервере MySQL
        ]);
        $pdo->exec("SET time_zone = '" . self::TIME_ZONE . "'");

        return $pdo;
    }
}

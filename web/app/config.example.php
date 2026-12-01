<?php
/**
 * Образец настроек. Скопируйте файл в config.php рядом с ним и впишите свои значения.
 * Файл лежит вне public_html, поэтому из интернета он недоступен.
 *
 * Хеш пароля редактора получают в SSH-консоли:
 *   php -r "echo password_hash('ваш_пароль', PASSWORD_DEFAULT), PHP_EOL;"
 */
declare(strict_types=1);

return [
    'db' => [
        'host' => 'localhost',
        'name' => 'cm557587_career',     // имя базы из панели Timeweb
        'user' => 'cm557587_career',     // пользователь базы (на Timeweb совпадает с именем базы)
        'password' => 'ПАРОЛЬ_ОТ_БАЗЫ',
        'charset' => 'utf8mb4',
    ],
    'editor' => [
        'password_hash' => 'ХЕШ_ПАРОЛЯ_РЕДАКТОРА',
    ],
];

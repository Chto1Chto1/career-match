<?php
/**
 * Вход эксперта в редактор.
 * Пароль хранится только в виде хеша (password_hash), вход запоминается в сессии.
 * Изменяющие запросы дополнительно требуют CSRF-токен: чужой сайт не сможет
 * отправить запрос от имени вошедшего эксперта.
 */
declare(strict_types=1);

final class Auth
{
    private const MAX_FAILURES = 5;
    private const LOCK_SECONDS = 600;

    public function __construct(private readonly string $passwordHash)
    {
    }

    public static function startSession(): void
    {
        session_set_cookie_params([
            'httponly' => true,      // cookie недоступна JavaScript
            'samesite' => 'Strict',  // не отправляется с запросами чужих сайтов
            'secure' => ($_SERVER['HTTPS'] ?? '') === 'on' || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https',
        ]);
        session_name('career_match');
        session_start();
    }

    public function isEditor(): bool
    {
        return ($_SESSION['editor'] ?? false) === true;
    }

    public function csrfToken(): ?string
    {
        return $this->isEditor() ? $_SESSION['csrf'] : null;
    }

    /** @return string|null текст ошибки или null при успешном входе */
    public function login(string $password): ?string
    {
        $failures = $_SESSION['failures'] ?? [];
        $failures = array_filter($failures, static fn (int $time) => $time > time() - self::LOCK_SECONDS);
        if (count($failures) >= self::MAX_FAILURES) {
            return 'Слишком много попыток. Попробуйте через 10 минут.';
        }
        if (!password_verify($password, $this->passwordHash)) {
            $failures[] = time();
            $_SESSION['failures'] = $failures;
            sleep(1); // замедляет подбор пароля
            return 'Неверный пароль.';
        }
        session_regenerate_id(true); // новая сессия после входа: защита от фиксации сессии
        $_SESSION = ['editor' => true, 'csrf' => bin2hex(random_bytes(32))];
        return null;
    }

    public function logout(): void
    {
        $_SESSION = [];
        session_regenerate_id(true);
    }

    /** Вошёл ли эксперт и совпадает ли CSRF-токен из заголовка запроса. */
    public function authorize(?string $token): bool
    {
        return $this->isEditor() && is_string($token) && hash_equals($_SESSION['csrf'], $token);
    }
}

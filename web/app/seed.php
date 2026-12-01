<?php
/**
 * Исходная база знаний из 1_database.sql: правила, поправки и навыки.
 * Используется кнопкой редактора «Вернуть исходную базу знаний».
 */
declare(strict_types=1);

$skill = static fn (int $id, string $name, string $type, ?string $aliases) => ['skl_id' => $id, 'name' => $name, 'type' => $type, 'aliases' => $aliases];
$rule = static fn (int $id, string $name, string $condition, string $conclusion, int $priority) => ['rul_id' => $id, 'name' => $name, 'condition' => $condition, 'conclusion' => $conclusion, 'priority' => $priority];
$comparison = static fn (int $id, int $profId, string $op, string $value, string $action) => ['rul_id' => $id, 'prof_id' => $profId, 'cond_type' => 'exp_years', 'operator' => $op, 'value' => $value, 'action' => $action];

return [
    'skills' => [
        $skill(1, 'Python', 'hard', 'Питон, Python3, Py'),
        $skill(2, 'Django', 'hard', null),
        $skill(3, 'PostgreSQL', 'hard', 'Postgres, PgSQL'),
        $skill(4, 'SQL', 'hard', null),
        $skill(5, 'Git', 'hard', 'Гит'),
        $skill(6, 'Docker', 'hard', 'Докер'),
        $skill(7, 'JavaScript', 'hard', 'JS, Java Script'),
        $skill(8, 'React', 'hard', 'ReactJS, React.js'),
        $skill(9, 'HTML/CSS', 'hard', 'HTML, CSS'),
        $skill(10, 'Excel', 'hard', 'Эксель, MS Excel'),
        $skill(11, 'Statistics', 'hard', 'Статистика'),
        $skill(12, 'Testing', 'hard', 'Тестирование, QA'),
        $skill(13, 'Communication', 'soft', 'Общение, Коммуникабельность'),
        $skill(14, 'Teamwork', 'soft', 'Командная работа, Работа в команде'),
    ],
    'comparisons' => [
        $comparison(1, 1, '>=', '3', 'score += 5'),
        $comparison(2, 1, '<', '1', 'score -= 10'),
        $comparison(3, 6, '>', '2', 'score -= 30'),
    ],
    'rules' => [
        $rule(1, 'Junior Python', 'exp_years < 1 AND has_skill = Python', 'recommend: Junior Python Developer', 10),
        $rule(2, 'Опытный Python-разработчик', 'exp_years >= 3 AND has_skill = Python', 'recommend: Python Developer', 10),
        $rule(3, 'Слишком опытный для Junior', 'exp_years >= 3', 'exclude: Junior Python Developer', 20),
        $rule(4, 'Python и SQL ведут в аналитику', 'has_skill = Python AND has_skill = SQL', 'recommend: Data Analyst', 8),
        $rule(5, 'Бэкенд-опыт - не аналитик', 'exp_years >= 3 AND has_skill = Django', 'exclude: Data Analyst', 12),
        $rule(6, 'Django ведёт в Python Developer', 'has_skill = Django', 'recommend: Python Developer', 5),
    ],
];

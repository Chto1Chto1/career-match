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
        $skill(15, '1C', 'hard', '1С, 1С:Бухгалтерия, 1С Бухгалтерия'),
        $skill(16, 'Accounting', 'hard', 'Бухучёт, Бухучет, Бухгалтерский учёт, Бухгалтерский учет'),
        $skill(17, 'Taxation', 'hard', 'Налоги, Налогообложение'),
        $skill(18, 'SMM', 'hard', 'Соцсети, Социальные сети'),
        $skill(19, 'Copywriting', 'hard', 'Копирайтинг, Тексты'),
        $skill(20, 'Web Analytics', 'hard', 'Веб-аналитика, Яндекс Метрика, Google Analytics'),
        $skill(21, 'Figma', 'hard', 'Фигма'),
        $skill(22, 'Photoshop', 'hard', 'Фотошоп, Adobe Photoshop'),
        $skill(23, 'Illustrator', 'hard', 'Иллюстратор, Adobe Illustrator'),
        $skill(24, 'Negotiation', 'soft', 'Переговоры, Ведение переговоров'),
        $skill(25, 'CRM', 'hard', 'amoCRM, Битрикс24'),
        $skill(26, 'Recruiting', 'hard', 'Рекрутинг, Подбор персонала'),
        $skill(27, 'Labor Law', 'hard', 'Трудовое право, ТК РФ'),
    ],
    'comparisons' => [
        $comparison(1, 1, '>=', '3', 'score += 5'),
        $comparison(2, 1, '<', '1', 'score -= 10'),
        $comparison(3, 6, '>', '2', 'score -= 30'),
        $comparison(4, 10, '>=', '2', 'score += 5'),
        $comparison(5, 7, '<', '1', 'score -= 10'),
    ],
    'rules' => [
        $rule(1, 'Junior Python', 'exp_years < 1 AND has_skill = Python', 'recommend: Junior Python Developer', 10),
        $rule(2, 'Опытный Python-разработчик', 'exp_years >= 3 AND has_skill = Python', 'recommend: Python Developer', 10),
        $rule(3, 'Слишком опытный для Junior', 'exp_years >= 3', 'exclude: Junior Python Developer', 20),
        $rule(4, 'Python и SQL ведут в аналитику', 'has_skill = Python AND has_skill = SQL', 'recommend: Data Analyst', 8),
        $rule(5, 'Бэкенд-опыт - не аналитик', 'exp_years >= 3 AND has_skill = Django', 'exclude: Data Analyst', 12),
        $rule(6, 'Django ведёт в Python Developer', 'has_skill = Django', 'recommend: Python Developer', 5),
        $rule(7, 'Бухучёт и 1С ведут в бухгалтерию', 'has_skill = Accounting AND has_skill = 1C', 'recommend: Accountant', 10),
        $rule(8, 'Бухгалтеру нужно профобразование', 'edu_level = school', 'exclude: Accountant', 15),
        $rule(9, 'SMM и тексты ведут в маркетинг', 'has_skill = SMM AND has_skill = Copywriting', 'recommend: Marketing Specialist', 10),
        $rule(10, 'Figma и Photoshop ведут в дизайн', 'has_skill = Figma AND has_skill = Photoshop', 'recommend: Graphic Designer', 10),
        $rule(11, 'Переговоры ведут в продажи', 'has_skill = Negotiation AND has_skill = Communication', 'recommend: Sales Manager', 8),
        $rule(12, 'Рекрутинг ведёт в HR', 'has_skill = Recruiting', 'recommend: HR Manager', 10),
    ],
];

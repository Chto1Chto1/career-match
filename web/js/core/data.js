/**
 * Исходная база знаний: копия тестовых данных скрипта 1_database.sql.
 * Имена полей совпадают со столбцами таблиц, чтобы данные можно было
 * переносить между приложением и базой данных без преобразований.
 */
(function (CM) {
  'use strict';

  const requirement = ([prof_id, skl_id, weight, is_req]) => ({ prof_id, skl_id, weight, is_req });

  CM.data = CM.utils.deepFreeze({
    /** Параметры модели вывода. */
    config: {
      bonusRecommend: 5,  // надбавка, если для профессии победило правило recommend
      minScore: 40,       // порог рекомендации
      scoreMin: 0,
      scoreMax: 100
    },

    educationLevels: [
      { code: 'school', label: 'школа' },
      { code: 'college', label: 'колледж' },
      { code: 'bachelor', label: 'бакалавриат' },
      { code: 'master', label: 'магистратура' },
      { code: 'phd', label: 'аспирантура' }
    ],

    /** SKILLS */
    skills: [
      { skl_id: 1, name: 'Python', type: 'hard', aliases: 'Питон, Python3, Py' },
      { skl_id: 2, name: 'Django', type: 'hard', aliases: null },
      { skl_id: 3, name: 'PostgreSQL', type: 'hard', aliases: 'Postgres, PgSQL' },
      { skl_id: 4, name: 'SQL', type: 'hard', aliases: null },
      { skl_id: 5, name: 'Git', type: 'hard', aliases: 'Гит' },
      { skl_id: 6, name: 'Docker', type: 'hard', aliases: 'Докер' },
      { skl_id: 7, name: 'JavaScript', type: 'hard', aliases: 'JS, Java Script' },
      { skl_id: 8, name: 'React', type: 'hard', aliases: 'ReactJS, React.js' },
      { skl_id: 9, name: 'HTML/CSS', type: 'hard', aliases: 'HTML, CSS' },
      { skl_id: 10, name: 'Excel', type: 'hard', aliases: 'Эксель, MS Excel' },
      { skl_id: 11, name: 'Statistics', type: 'hard', aliases: 'Статистика' },
      { skl_id: 12, name: 'Testing', type: 'hard', aliases: 'Тестирование, QA' },
      { skl_id: 13, name: 'Communication', type: 'soft', aliases: 'Общение, Коммуникабельность' },
      { skl_id: 14, name: 'Teamwork', type: 'soft', aliases: 'Командная работа, Работа в команде' }
    ],

    /** PROFESSIONS */
    professions: [
      { prof_id: 1, title: 'Python Developer', avg_sal: 200000 },
      { prof_id: 2, title: 'Data Analyst', avg_sal: 160000 },
      { prof_id: 3, title: 'Frontend Developer', avg_sal: 180000 },
      { prof_id: 4, title: 'Project Manager', avg_sal: 190000 },
      { prof_id: 5, title: 'QA Engineer', avg_sal: 120000 },
      { prof_id: 6, title: 'Junior Python Developer', avg_sal: 90000 }
    ],

    /** REQUIREMENTS: [prof_id, skl_id, weight, is_req] */
    requirements: [
      [1, 1, 5, true], [1, 2, 4, false], [1, 3, 3, false], [1, 5, 2, false], [1, 6, 3, false], [1, 13, 1, false],
      [2, 4, 5, true], [2, 1, 3, false], [2, 11, 4, false], [2, 10, 2, false], [2, 13, 1, false],
      [3, 7, 5, true], [3, 8, 4, false], [3, 9, 4, true], [3, 5, 2, false],
      [4, 13, 5, true], [4, 14, 4, true], [4, 10, 2, false],
      [5, 12, 5, true], [5, 4, 2, false], [5, 1, 2, false], [5, 5, 1, false],
      [6, 1, 5, true], [6, 5, 2, false], [6, 4, 2, false]
    ].map(requirement),

    /** COMPARISONS: поправки к баллу профессии */
    comparisons: [
      { rul_id: 1, prof_id: 1, cond_type: 'exp_years', operator: '>=', value: '3', action: 'score += 5' },
      { rul_id: 2, prof_id: 1, cond_type: 'exp_years', operator: '<', value: '1', action: 'score -= 10' },
      { rul_id: 3, prof_id: 6, cond_type: 'exp_years', operator: '>', value: '2', action: 'score -= 30' }
    ],

    /** KNOWLEDGE: продукционные правила «ЕСЛИ -> ТО» */
    rules: [
      { rul_id: 1, name: 'Junior Python', condition: 'exp_years < 1 AND has_skill = Python', conclusion: 'recommend: Junior Python Developer', priority: 10 },
      { rul_id: 2, name: 'Опытный Python-разработчик', condition: 'exp_years >= 3 AND has_skill = Python', conclusion: 'recommend: Python Developer', priority: 10 },
      { rul_id: 3, name: 'Слишком опытный для Junior', condition: 'exp_years >= 3', conclusion: 'exclude: Junior Python Developer', priority: 20 },
      { rul_id: 4, name: 'Python и SQL ведут в аналитику', condition: 'has_skill = Python AND has_skill = SQL', conclusion: 'recommend: Data Analyst', priority: 8 },
      { rul_id: 5, name: 'Бэкенд-опыт - не аналитик', condition: 'exp_years >= 3 AND has_skill = Django', conclusion: 'exclude: Data Analyst', priority: 12 },
      { rul_id: 6, name: 'Django ведёт в Python Developer', condition: 'has_skill = Django', conclusion: 'recommend: Python Developer', priority: 5 }
    ],

    /** VALIDATIONS: правила проверки ввода */
    validations: [
      { field: 'email', condition: 'REGEXP:^[^@ ]+@[^@ ]+[.][^@ ]+$', message: 'Некорректный email' },
      { field: 'exp_years', condition: 'RANGE:0..60', message: 'Опыт должен быть от 0 до 60 лет' },
      { field: 'edu_level', condition: 'IN:school,college,bachelor,master,phd', message: 'Недопустимый уровень образования' },
      { field: 'sal_min', condition: 'RANGE:0..10000000', message: 'Недопустимая минимальная зарплата' }
    ],

    /** PROFILES + GOALS тестовых пользователей */
    testUsers: [
      { usr_id: 1, email: 'ivan@mail.ru', exp_years: 5, edu_level: 'master', skills: 'Python3, Django, Postgres, SQL, Git, Общение', sal_min: 150000 },
      { usr_id: 2, email: 'anna@mail.ru', exp_years: 0, edu_level: 'bachelor', skills: 'python, SQL, Git, Excel, Statistics, Teamwork, Figma', sal_min: 80000 }
    ]
  });
})(globalThis.CareerMatch);

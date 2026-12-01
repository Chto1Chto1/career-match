/**
 * Параметры модели вывода и подписи уровней образования.
 * Сами правила, справочники и пользователи хранятся в базе данных MySQL
 * и приходят с сервера (api.php?action=knowledge).
 */
(function (CM) {
  'use strict';

  CM.config = CM.utils.deepFreeze({
    model: {
      bonusRecommend: 5, // надбавка, если для профессии победило правило recommend
      minScore: 40,      // порог рекомендации
      scoreMin: 0,
      scoreMax: 100
    },
    /** Сферы профессий (столбец PROFESSIONS.category) и их подписи на сайте. */
    categories: {
      IT: 'Информационные технологии',
      Management: 'Управление',
      Finance: 'Финансы и учёт',
      Marketing: 'Маркетинг',
      Design: 'Дизайн',
      Sales: 'Продажи',
      HR: 'Управление персоналом'
    },
    educationLevels: [
      { code: 'school', label: 'школа' },
      { code: 'college', label: 'колледж' },
      { code: 'bachelor', label: 'бакалавриат' },
      { code: 'master', label: 'магистратура' },
      { code: 'phd', label: 'аспирантура' }
    ]
  });
})(globalThis.CareerMatch);

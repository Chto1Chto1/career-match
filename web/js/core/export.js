/**
 * Выгрузка результатов и базы знаний: SQL для MySQL и массивы JavaScript.
 */
(function (CM) {
  'use strict';

  const quote = (value) => (value == null ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`);

  /**
   * INSERT в журнал RECOMMENDATIONS.
   * @param {number|null} usrId идентификатор пользователя; null для анкеты, которой нет в USERS
   */
  function recommendationsSql(rows, usrId) {
    const user = usrId ?? 'NULL';
    const values = rows.map((row) => `(${user}, ${row.profId}, ${row.score.toFixed(4)}, ${row.matched ? 1 : 0}, `
      + `${row.filtered ? 1 : 0}, ${row.rank ?? 'NULL'})`);
    return `INSERT INTO RECOMMENDATIONS (usr_id, prof_id, score, matched, filtered, rank_pos) VALUES\n ${values.join(',\n ')};`;
  }

  /**
   * SQL-скрипт переноса базы знаний в базу данных.
   * KNOWLEDGE и COMPARISONS перезаполняются; SKILLS обновляется без удаления,
   * потому что на навыки ссылается таблица REQUIREMENTS.
   */
  function knowledgeBaseSql(kb) {
    const parts = [`-- База знаний, выгруженная из редактора ${CM.utils.nowLabel()}`, 'DELETE FROM KNOWLEDGE;'];
    if (kb.rules.length) {
      parts.push('INSERT INTO KNOWLEDGE (rul_id, name, `condition`, conclusion, priority, upd_by) VALUES\n'
        + kb.rules.map((r) => ` (${r.rul_id}, ${quote(r.name)}, ${quote(r.condition)}, ${quote(r.conclusion)}, ${r.priority}, 1)`).join(',\n') + ';');
    }
    parts.push('', 'DELETE FROM COMPARISONS;');
    if (kb.comparisons.length) {
      parts.push('INSERT INTO COMPARISONS (rul_id, prof_id, cond_type, operator, value, action, upd_by) VALUES\n'
        + kb.comparisons.map((c) => ` (${c.rul_id}, ${c.prof_id}, ${quote(c.cond_type)}, ${quote(c.operator)}, ${quote(c.value)}, ${quote(c.action)}, 1)`).join(',\n') + ';');
    }
    if (kb.skills.length) {
      parts.push('', '-- навыки не удаляются: на них ссылается таблица REQUIREMENTS',
        'INSERT INTO SKILLS (skl_id, name, type, aliases) VALUES\n'
        + kb.skills.map((s) => ` (${s.skl_id}, ${quote(s.name)}, ${quote(s.type || 'hard')}, ${quote(s.aliases)})`).join(',\n')
        + '\nON DUPLICATE KEY UPDATE name = VALUES(name), aliases = VALUES(aliases);');
    }
    return `${parts.join('\n')}\n`;
  }

  /** Массивы для замены в файле 2_knowledge_base.js. */
  function knowledgeBaseJs(kb) {
    const block = (name, value) => `const ${name} = ${JSON.stringify(value, null, 2)};`;
    return ['// Скопируйте вместо одноимённых массивов в 2_knowledge_base.js',
      block('SKILLS', kb.skills.map(({ skl_id, name, aliases }) => ({ skl_id, name, aliases }))),
      block('COMPARISONS', kb.comparisons),
      block('KNOWLEDGE', kb.rules), ''].join('\n\n');
  }

  CM.exporters = Object.freeze({ recommendationsSql, knowledgeBaseSql, knowledgeBaseJs });
})(globalThis.CareerMatch);

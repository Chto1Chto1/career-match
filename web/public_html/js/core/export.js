/**
 * Резервная копия базы знаний в виде SQL-скрипта: правила, поправки и навыки.
 * Скрипт восстанавливает эти таблицы в любой копии базы career_match.
 */
(function (CM) {
  'use strict';

  const quote = (value) => (value == null ? 'NULL' : `'${String(value).replace(/'/g, "''")}'`);

  /**
   * SQL-скрипт базы знаний.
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

  CM.exporters = Object.freeze({ knowledgeBaseSql });
})(globalThis.CareerMatch);

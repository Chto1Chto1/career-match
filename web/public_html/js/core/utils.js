/**
 * Общие вспомогательные функции без зависимостей от DOM.
 * Модуль создаёт пространство имён CareerMatch, остальные модули его дополняют.
 */
(function (CM) {
  'use strict';

  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  /** Экранирует текст перед вставкой в HTML. */
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
  }

  /** Округляет число до заданного количества знаков после запятой. */
  function round(value, digits = 4) {
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  /** 93.3333 -> «93,33» */
  function formatNumber(value, digits = 2) {
    return String(round(value, digits)).replace('.', ',');
  }

  /** 200000 -> «200 000 ₽» */
  function formatMoney(value) {
    return `${Number(value).toLocaleString('ru-RU')} ₽`;
  }

  function deepClone(value) {
    return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  }

  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.values(value).forEach(deepFreeze);
      Object.freeze(value);
    }
    return value;
  }

  /** Ключ сравнения навыков: «Python 3», «python3» и «PYTHON3» совпадают. */
  function normalizeToken(text) {
    return String(text ?? '').toLowerCase().replace(/\s+/g, '');
  }

  /** Разбивает строку навыков по запятой и точке с запятой. */
  function splitList(text) {
    return String(text ?? '').split(/[,;]/).map((item) => item.trim()).filter(Boolean);
  }

  /**
   * Русское склонение после числа: plural(3, ['балл', 'балла', 'баллов']).
   * Для дробных чисел используется форма «балла».
   */
  function plural(value, [one, few, many]) {
    if (!Number.isInteger(value)) return few;
    const n = Math.abs(value) % 100;
    const n1 = n % 10;
    if (n > 10 && n < 20) return many;
    if (n1 === 1) return one;
    if (n1 >= 2 && n1 <= 4) return few;
    return many;
  }

  /** Расстояние Левенштейна между строками без учёта регистра. */
  function levenshtein(a, b) {
    const s = a.toLowerCase();
    const t = b.toLowerCase();
    let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
    for (let i = 1; i <= s.length; i += 1) {
      const curr = [i];
      for (let j = 1; j <= t.length; j += 1) {
        const cost = s[i - 1] === t[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      prev = curr;
    }
    return prev[t.length];
  }

  /**
   * Ближайшее слово из списка для подсказки «возможно, имелось в виду».
   * Допустимое расстояние: не больше двух символов или трети длины слова.
   */
  function findClosest(word, candidates) {
    const limit = Math.max(2, Math.floor(word.length / 3));
    let best = null;
    let bestDistance = Infinity;
    for (const candidate of candidates) {
      const distance = levenshtein(word, candidate);
      if (distance < bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
    return bestDistance <= limit ? best : null;
  }

  function nowLabel() {
    return new Date().toLocaleString('ru-RU');
  }

  CM.utils = Object.freeze({
    escapeHtml, round, formatNumber, formatMoney, deepClone, deepFreeze,
    normalizeToken, splitList, plural, levenshtein, findClosest, nowLabel
  });
})(globalThis.CareerMatch = globalThis.CareerMatch || {});

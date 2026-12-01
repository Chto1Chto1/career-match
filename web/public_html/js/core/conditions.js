/**
 * Язык условий базы знаний: «exp_years >= 3 AND has_skill = Python».
 * Разбор, вычисление, обратная запись и запись на естественном языке.
 */
(function (CM) {
  'use strict';

  const { plural } = CM.utils;

  const OPERATORS = ['>=', '>', '<=', '<', '=', '!='];
  const OPERATOR_SYMBOLS = { '=': '=', '!=': '≠', '<': '<', '<=': '≤', '>': '>', '>=': '≥' };

  /** Словарь фактов: допустимые операторы и тип значения. */
  const FACTS = Object.freeze({
    exp_years: { label: 'опыт, лет', type: 'integer', operators: OPERATORS, domain: { min: 0, max: 60 } },
    edu_level: { label: 'образование', type: 'enum', operators: ['=', '!='] },
    has_skill: { label: 'навык', type: 'skill', operators: ['=', '!='] }
  });

  const ATOM_PATTERN = /^(\S+)\s+(!=|<=|>=|=|<|>)\s+(.+)$/;
  const NUMBER_PATTERN = /^-?\d+(\.\d+)?$/;
  const SCORE_ACTION_PATTERN = /^score ([+-])= (\d+(?:\.\d+)?)$/;

  class ConditionSyntaxError extends Error {
    constructor(fragment) {
      super(`часть «${fragment}» не соответствует виду «факт оператор значение»`);
      this.name = 'ConditionSyntaxError';
      this.fragment = fragment;
    }
  }

  /** Строка условия -> массив атомов { fact, op, value }. */
  function parse(text) {
    const source = String(text ?? '').trim();
    if (!source) throw new ConditionSyntaxError('');
    return source.split(/\s+AND\s+/).map((fragment) => {
      const match = fragment.trim().match(ATOM_PATTERN);
      if (!match) throw new ConditionSyntaxError(fragment.trim());
      return { fact: match[1], op: match[2], value: match[3].trim() };
    });
  }

  /** Безопасный разбор: null вместо исключения. */
  function tryParse(text) {
    try {
      return parse(text);
    } catch (error) {
      if (error instanceof ConditionSyntaxError) return null;
      throw error;
    }
  }

  function serialize(atoms) {
    return atoms.map(({ fact, op, value }) => `${fact} ${op} ${value}`).join(' AND ');
  }

  function compareNumbers(left, op, right) {
    switch (op) {
      case '=': return left === right;
      case '!=': return left !== right;
      case '<': return left < right;
      case '<=': return left <= right;
      case '>': return left > right;
      case '>=': return left >= right;
      default: return false;
    }
  }

  /**
   * Истинность атома на фактах пользователя.
   * Для списка навыков «!=» означает «такого навыка нет».
   */
  function evaluateAtom(facts, atom) {
    const factValue = facts[atom.fact];
    if (Array.isArray(factValue) && atom.op === '!=') {
      return !evaluateAtom(facts, { ...atom, op: '=' });
    }
    const values = factValue === undefined ? [] : [].concat(factValue);
    return values.some((item) => {
      if (NUMBER_PATTERN.test(atom.value)) {
        return typeof item === 'number' && compareNumbers(item, atom.op, parseFloat(atom.value));
      }
      if (typeof item !== 'string') return false;
      const left = item.toLowerCase();
      const right = atom.value.toLowerCase();
      if (atom.op === '=') return left === right;
      if (atom.op === '!=') return left !== right;
      return false;
    });
  }

  function evaluate(facts, atoms) {
    return atoms.every((atom) => evaluateAtom(facts, atom));
  }

  /** «exp_years >= 3» -> «опыт ≥ 3 лет». */
  function describeAtom(atom, educationLabel = (code) => code) {
    const symbol = OPERATOR_SYMBOLS[atom.op] ?? atom.op;
    switch (atom.fact) {
      case 'exp_years': {
        const years = parseInt(atom.value, 10);
        return `опыт ${symbol} ${atom.value} ${plural(years, ['года', 'лет', 'лет'])}`;
      }
      case 'edu_level':
        return `образование ${atom.op === '=' ? '' : 'не '}${educationLabel(atom.value)}`;
      case 'has_skill':
        return `${atom.op === '=' ? 'есть навык' : 'нет навыка'} ${atom.value}`;
      default:
        return `${atom.fact} ${atom.op} ${atom.value}`;
    }
  }

  /** «recommend: Data Analyst» -> { kind: 'recommend', target: 'Data Analyst' } */
  function parseConclusion(text) {
    const source = String(text ?? '');
    const colon = source.indexOf(':');
    return {
      kind: (colon < 0 ? source : source.slice(0, colon)).trim().toLowerCase(),
      target: colon < 0 ? '' : source.slice(colon + 1).trim()
    };
  }

  function serializeConclusion(kind, target) {
    return `${kind}: ${target}`;
  }

  /** «score -= 10» -> -10; неверный формат -> null. */
  function parseScoreAction(action) {
    const match = String(action ?? '').match(SCORE_ACTION_PATTERN);
    if (!match) return null;
    return (match[1] === '-' ? -1 : 1) * parseFloat(match[2]);
  }

  function formatScoreAction(delta) {
    return `score ${delta < 0 ? '-' : '+'}= ${Math.abs(delta)}`;
  }

  /** «score += 5» -> «+5 к баллу» */
  function describeScoreAction(action) {
    const delta = parseScoreAction(action);
    if (delta === null) return action;
    return `${delta < 0 ? '−' : '+'}${Math.abs(delta)} к баллу`;
  }

  CM.conditions = Object.freeze({
    FACTS, OPERATORS, OPERATOR_SYMBOLS, ConditionSyntaxError,
    parse, tryParse, serialize, evaluateAtom, evaluate, describeAtom,
    parseConclusion, serializeConclusion, parseScoreAction, formatScoreAction, describeScoreAction
  });
})(globalThis.CareerMatch);

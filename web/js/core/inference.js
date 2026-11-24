/**
 * Механизм вывода продукционной экспертной системы.
 * Алгоритм совпадает с программой 2_knowledge_base.js:
 *   R0 проверка ввода -> факты -> R1 балл по навыкам -> R3 поправки ->
 *   R4 правила ЕСЛИ -> ТО -> R6 разрешение конфликтов -> R2 обязательные
 *   навыки и порог -> R5 зарплата -> R7 рейтинг.
 */
(function (CM) {
  'use strict';

  const { round, splitList } = CM.utils;
  const { tryParse, evaluate, evaluateAtom, parseConclusion, parseScoreAction } = CM.conditions;

  class InferenceEngine {
    /** @param {CM.KnowledgeBase} kb */
    constructor(kb) {
      this.kb = kb;
    }

    // ---------- R0: проверка ввода ----------

    /**
     * Проверяет профиль по правилам VALIDATIONS.
     * @returns {{field: string, message: string}[]}
     */
    validateProfile(profile) {
      return this.kb.validations
        .filter((rule) => InferenceEngine.violates(rule, profile[rule.field]))
        .map((rule) => ({ field: rule.field, message: rule.message }));
    }

    static violates(rule, value) {
      if (value === undefined || value === null) return false;
      const [kind, ...rest] = rule.condition.split(':');
      const spec = rest.join(':');
      switch (kind) {
        case 'REGEXP':
          return !new RegExp(spec).test(String(value));
        case 'RANGE': {
          if (typeof value !== 'number' || !Number.isFinite(value)) return true;
          const [min, max] = spec.split('..').map(parseFloat);
          return value < min || value > max;
        }
        case 'IN':
          return !spec.split(',').includes(String(value));
        default:
          return false;
      }
    }

    // ---------- факты ----------

    /** Разбор строки навыков: найденные навыки справочника и неизвестные написания. */
    parseSkills(text) {
      const ids = new Set();
      const unknown = [];
      for (const term of splitList(text)) {
        const skill = this.kb.resolveSkill(term);
        if (skill) ids.add(skill.skl_id);
        else unknown.push(term);
      }
      return { ids, unknown };
    }

    computeFacts(profile) {
      const { ids, unknown } = this.parseSkills(profile.skills);
      return {
        exp_years: profile.exp_years,
        edu_level: profile.edu_level,
        has_skill: this.kb.skills.filter((s) => ids.has(s.skl_id)).map((s) => s.name),
        skillIds: ids,
        unknownSkills: unknown
      };
    }

    // ---------- R4, R6: правила и конфликты ----------

    /** Правила, условие которых истинно. Неразборчивые правила пропускаются. */
    firedRules(facts) {
      return this.kb.rules
        .map((rule) => ({ rule, atoms: tryParse(rule.condition) }))
        .filter(({ atoms }) => atoms && evaluate(facts, atoms))
        .map(({ rule }) => ({ ...rule, ...parseConclusion(rule.conclusion) }));
    }

    /**
     * Для каждой профессии побеждает правило с наибольшим приоритетом,
     * при равенстве exclude сильнее recommend, затем меньший номер.
     * @returns {Map<string, object>} профессия -> правило-победитель
     */
    static resolveConflicts(fired) {
      const winners = new Map();
      [...fired]
        .sort((a, b) => (b.priority - a.priority)
          || ((b.kind === 'exclude') - (a.kind === 'exclude'))
          || (a.rul_id - b.rul_id))
        .forEach((rule) => {
          if (!winners.has(rule.target)) winners.set(rule.target, rule);
        });
      return winners;
    }

    // ---------- R3: поправки ----------

    appliedComparisons(facts, profId) {
      return this.kb.comparisons
        .filter((c) => c.prof_id === profId)
        .filter((c) => evaluateAtom(facts, { fact: c.cond_type, op: c.operator, value: String(c.value) }))
        .filter((c) => parseScoreAction(c.action) !== null);
    }

    // ---------- полный вывод ----------

    recommend(profile) {
      const { config } = this.kb;
      const facts = this.computeFacts(profile);
      const fired = this.firedRules(facts);
      const winners = InferenceEngine.resolveConflicts(fired);

      const rows = this.kb.professions.map((profession) => {
        const requirements = this.kb.requirementsOf(profession.prof_id);
        const has = (r) => facts.skillIds.has(r.skl_id);
        const totalWeight = requirements.reduce((sum, r) => sum + r.weight, 0);
        const gotWeight = requirements.filter(has).reduce((sum, r) => sum + r.weight, 0);
        const missingRequired = requirements.filter((r) => r.is_req && !has(r)).map((r) => this.kb.skill(r.skl_id)?.name ?? `#${r.skl_id}`);

        const comparisons = this.appliedComparisons(facts, profession.prof_id);
        const winner = winners.get(profession.title) ?? null;

        const base = round(totalWeight > 0 ? (100 * gotWeight) / totalWeight : 0);
        const delta = comparisons.reduce((sum, c) => sum + parseScoreAction(c.action), 0);
        const bonus = winner?.kind === 'recommend' ? config.bonusRecommend : 0;
        const rawScore = base + delta + bonus;
        const score = round(Math.min(config.scoreMax, Math.max(config.scoreMin, rawScore)));

        const requirementsMet = missingRequired.length === 0;
        const matched = requirementsMet && score >= config.minScore;
        const excludedBy = winner?.kind === 'exclude' ? winner : null;
        const belowSalary = profile.sal_min != null && profession.avg_sal != null && profession.avg_sal < profile.sal_min;

        return {
          profId: profession.prof_id,
          title: profession.title,
          avgSalary: profession.avg_sal,
          totalWeight, gotWeight, missingRequired, comparisons, winner,
          base, delta, bonus, rawScore, score,
          requirementsMet, matched, excludedBy, belowSalary,
          filtered: Boolean(excludedBy) || belowSalary,
          rank: null,
          reason: ''
        };
      });

      rows
        .filter((row) => row.matched && !row.filtered)
        .sort((a, b) => (b.score - a.score) || (a.profId - b.profId))
        .forEach((row, index) => { row.rank = index + 1; });

      rows.forEach((row) => { row.reason = InferenceEngine.reasonOf(row, config); });
      return { facts, fired, winners, rows };
    }

    static reasonOf(row, config) {
      if (row.excludedBy) return `отсеяна правилом K${row.excludedBy.rul_id}`;
      if (row.belowSalary) return 'зарплата профессии ниже желаемой';
      if (!row.requirementsMet) return 'нет обязательного навыка';
      if (!row.matched) return `балл ниже порога ${config.minScore}`;
      return `рекомендована, место ${row.rank}`;
    }

    /** Статус строки для интерфейса. */
    static statusOf(row) {
      if (row.rank !== null) return { code: 'ranked', label: `место ${row.rank}` };
      if (row.filtered) return { code: 'filtered', label: 'отсеяна' };
      return { code: 'unmatched', label: 'не подходит' };
    }
  }

  CM.InferenceEngine = InferenceEngine;
})(globalThis.CareerMatch);

/**
 * Модель базы знаний. Хранит справочники и правила, строит индекс написаний
 * навыков и даёт методы изменения. Механизм вывода и анализатор работают
 * с экземпляром KnowledgeBase, а не с глобальными массивами: черновик
 * изменения проверяется на копии, исходная база не затрагивается.
 *
 * Редактируются правила, поправки и справочник навыков; профессии,
 * требования и правила проверки ввода только читаются.
 */
(function (CM) {
  'use strict';

  const { deepClone, normalizeToken, splitList } = CM.utils;
  const { parseConclusion } = CM.conditions;

  const EDITABLE_PARTS = ['skills', 'comparisons', 'rules'];

  class KnowledgeBase {
    constructor(parts) {
      this.config = parts.config;
      this.educationLevels = parts.educationLevels;
      this.professions = parts.professions;
      this.requirements = parts.requirements;
      this.validations = parts.validations;
      this.skills = deepClone(parts.skills);
      this.comparisons = deepClone(parts.comparisons);
      this.rules = deepClone(parts.rules);
      this.skillIndex = null;
    }

    static fromData(data) {
      return new KnowledgeBase(data);
    }

    /** Восстановление сохранённых изменений поверх исходных данных. */
    static fromSnapshot(data, snapshot) {
      const valid = snapshot && EDITABLE_PARTS.every((key) => Array.isArray(snapshot[key]));
      return new KnowledgeBase(valid ? { ...data, ...snapshot } : data);
    }

    /** Редактируемая часть базы для сохранения и отмены. */
    toSnapshot() {
      return deepClone({ skills: this.skills, comparisons: this.comparisons, rules: this.rules });
    }

    clone() {
      return new KnowledgeBase({ ...this, ...this.toSnapshot() });
    }

    // ---------- справочники ----------

    educationLabel(code) {
      return this.educationLevels.find((level) => level.code === code)?.label ?? code;
    }

    educationCodes() {
      return this.educationLevels.map((level) => level.code);
    }

    profession(profId) {
      return this.professions.find((p) => p.prof_id === profId) ?? null;
    }

    professionByTitle(title) {
      return this.professions.find((p) => p.title === title) ?? null;
    }

    requirementsOf(profId) {
      return this.requirements.filter((r) => r.prof_id === profId);
    }

    skill(sklId) {
      return this.skills.find((s) => s.skl_id === sklId) ?? null;
    }

    skillByName(name) {
      return this.skills.find((s) => s.name === name) ?? null;
    }

    /** Все написания навыков: название и синонимы. */
    skillTerms() {
      return this.skills.flatMap((skill) => [
        { term: skill.name, skill },
        ...splitList(skill.aliases).map((alias) => ({ term: alias, skill }))
      ]);
    }

    /** Написание пользователя -> навык справочника или null. */
    resolveSkill(term) {
      if (!this.skillIndex) {
        this.skillIndex = new Map();
        for (const { term: spelling, skill } of this.skillTerms()) {
          const key = normalizeToken(spelling);
          if (!this.skillIndex.has(key)) this.skillIndex.set(key, skill);
        }
      }
      return this.skillIndex.get(normalizeToken(term)) ?? null;
    }

    /** Где используется навык: правила и требования профессий. */
    skillUsage(name) {
      const skill = this.skillByName(name);
      const inRules = this.rules
        .filter((rule) => (CM.conditions.tryParse(rule.condition) ?? []).some((a) => a.fact === 'has_skill' && a.value === name))
        .map((rule) => `K${rule.rul_id}`);
      const inRequirements = skill
        ? this.requirements.filter((r) => r.skl_id === skill.skl_id).map((r) => this.profession(r.prof_id).title)
        : [];
      return [...inRules, ...inRequirements];
    }

    rule(ruleId) {
      return this.rules.find((r) => r.rul_id === ruleId) ?? null;
    }

    ruleConclusion(rule) {
      return parseConclusion(rule.conclusion);
    }

    // ---------- изменения ----------

    static nextId(items, key) {
      return items.reduce((max, item) => Math.max(max, item[key]), 0) + 1;
    }

    nextRuleId() { return KnowledgeBase.nextId(this.rules, 'rul_id'); }
    nextComparisonId() { return KnowledgeBase.nextId(this.comparisons, 'rul_id'); }
    nextSkillId() { return KnowledgeBase.nextId(this.skills, 'skl_id'); }

    upsertRule(rule) {
      const index = this.rules.findIndex((r) => r.rul_id === rule.rul_id);
      if (index >= 0) this.rules[index] = { ...rule };
      else this.rules.push({ ...rule });
      return this;
    }

    removeRule(ruleId) {
      this.rules = this.rules.filter((r) => r.rul_id !== ruleId);
      return this;
    }

    addComparison(comparison) {
      this.comparisons.push({ ...comparison });
      return this;
    }

    removeComparison(comparisonId) {
      this.comparisons = this.comparisons.filter((c) => c.rul_id !== comparisonId);
      return this;
    }

    /** Добавляет навык или меняет синонимы существующего. */
    upsertSkill(name, aliases) {
      const aliasText = aliases.length ? aliases.join(', ') : null;
      const existing = this.skillByName(name);
      if (existing) existing.aliases = aliasText;
      else this.skills.push({ skl_id: this.nextSkillId(), name, type: 'hard', aliases: aliasText });
      this.skillIndex = null;
      return this;
    }

    removeSkill(name) {
      this.skills = this.skills.filter((s) => s.name !== name);
      this.skillIndex = null;
      return this;
    }
  }

  CM.KnowledgeBase = KnowledgeBase;
})(globalThis.CareerMatch);

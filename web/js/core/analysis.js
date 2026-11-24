/**
 * Интеллектуальный анализ базы знаний.
 *
 * Условие правила рассматривается как множество профилей, при которых оно
 * истинно (ConditionRegion): допустимые целые значения опыта 0..60,
 * допустимые уровни образования, обязательные и запрещённые навыки.
 * На трёх операциях с такими множествами строятся все проверки:
 *   выполнимость  - множество не пусто;
 *   следование    - A ⇒ B, если A вложено в B;
 *   пересечение   - условия могут выполниться одновременно.
 */
(function (CM) {
  'use strict';

  const { findClosest, normalizeToken } = CM.utils;
  const { FACTS, parse, ConditionSyntaxError, parseConclusion, parseScoreAction } = CM.conditions;

  const EXP_DOMAIN = FACTS.exp_years.domain;
  const MAX_NAME_LENGTH = 255;
  const MAX_PRIORITY = 1000000;
  const INTEGER_PATTERN = /^(0|[1-9]\d*)$/;

  const Level = Object.freeze({ ERROR: 'error', WARNING: 'warning', INFO: 'info' });
  const issue = (level, message) => ({ level, message });

  // =====================================================================
  // Область истинности условия
  // =====================================================================
  class ConditionRegion {
    constructor(experience, education, required, forbidden) {
      this.experience = experience; // number[]
      this.education = education;   // string[]
      this.required = required;     // Set<string>
      this.forbidden = forbidden;   // Set<string>
    }

    static of(atoms, educationCodes) {
      const experience = [];
      for (let year = EXP_DOMAIN.min; year <= EXP_DOMAIN.max; year += 1) experience.push(year);
      let years = experience;
      let education = [...educationCodes];
      const required = new Set();
      const forbidden = new Set();

      for (const atom of atoms) {
        if (atom.fact === 'exp_years') {
          const limit = parseFloat(atom.value);
          years = years.filter((year) => CM.conditions.evaluateAtom({ exp_years: year }, { ...atom, value: String(limit) }));
        } else if (atom.fact === 'edu_level') {
          education = education.filter((code) => (atom.op === '=' ? code === atom.value : code !== atom.value));
        } else if (atom.fact === 'has_skill') {
          (atom.op === '=' ? required : forbidden).add(atom.value);
        }
      }
      return new ConditionRegion(years, education, required, forbidden);
    }

    get conflictingSkills() {
      return [...this.required].filter((skill) => this.forbidden.has(skill));
    }

    get satisfiable() {
      return this.experience.length > 0 && this.education.length > 0 && this.conflictingSkills.length === 0;
    }

    /** Условие не накладывает никаких ограничений. */
    isUniversal(educationCount) {
      return this.experience.length === EXP_DOMAIN.max - EXP_DOMAIN.min + 1
        && this.education.length === educationCount
        && this.required.size === 0 && this.forbidden.size === 0;
    }

    /** this ⇒ other: каждый профиль из this входит в other. */
    implies(other) {
      if (!this.satisfiable) return true;
      const contains = (inner, outer) => inner.every((x) => outer.includes(x));
      const subset = (inner, outer) => [...inner].every((x) => outer.has(x));
      return contains(this.experience, other.experience)
        && contains(this.education, other.education)
        && subset(other.required, this.required)
        && subset(other.forbidden, this.forbidden);
    }

    unsatisfiableReason() {
      if (!this.experience.length) return `ни одно значение опыта от ${EXP_DOMAIN.min} до ${EXP_DOMAIN.max} лет не удовлетворяет ограничениям`;
      if (!this.education.length) return 'ограничения на образование несовместимы';
      if (this.conflictingSkills.length) return `навык ${this.conflictingSkills.join(', ')} одновременно требуется и запрещается`;
      return '';
    }
  }

  // =====================================================================
  // Анализатор
  // =====================================================================
  class KnowledgeAnalyzer {
    /** @param {CM.KnowledgeBase} kb */
    constructor(kb) {
      this.kb = kb;
    }

    region(atoms) {
      return ConditionRegion.of(atoms, this.kb.educationCodes());
    }

    // ---------- правило ЕСЛИ -> ТО ----------

    /** Полная проверка правила относительно остальной базы. */
    analyzeRule(rule) {
      const issues = [...this.checkRuleFields(rule)];
      const conclusion = parseConclusion(rule.conclusion);

      let atoms;
      try {
        atoms = parse(rule.condition);
      } catch (error) {
        if (!(error instanceof ConditionSyntaxError)) throw error;
        issues.push(issue(Level.ERROR, `Условие не разобрано: ${error.message}.`));
        return issues;
      }
      issues.push(...this.checkVocabulary(atoms));
      if (issues.some((i) => i.level === Level.ERROR)) return issues;

      const region = this.region(atoms);
      if (!region.satisfiable) {
        issues.push(issue(Level.ERROR, `Условие никогда не выполнится: ${region.unsatisfiableReason()}.`));
        return issues;
      }
      if (region.isUniversal(this.kb.educationLevels.length)) {
        issues.push(issue(Level.WARNING, 'Условие истинно для любого профиля: правило срабатывает всегда.'));
      }

      const others = this.kb.rules.filter((other) => other.rul_id !== rule.rul_id);
      for (const other of others) {
        issues.push(...this.compareRules({ rule, atoms, region, conclusion }, other));
      }
      return issues;
    }

    checkRuleFields(rule) {
      const issues = [];
      const name = String(rule.name ?? '').trim();
      if (!name) issues.push(issue(Level.ERROR, 'Укажите название правила.'));
      if (name.length > MAX_NAME_LENGTH) issues.push(issue(Level.ERROR, `Название длиннее ${MAX_NAME_LENGTH} символов: столбец KNOWLEDGE.name его не вместит.`));

      const priority = String(rule.priority ?? '');
      if (!INTEGER_PATTERN.test(priority)) issues.push(issue(Level.ERROR, 'Приоритет должен быть целым числом от 0.'));
      else if (Number(priority) > MAX_PRIORITY) issues.push(issue(Level.ERROR, 'Приоритет больше 1 000 000: задайте разумное значение.'));

      const { kind, target } = parseConclusion(rule.conclusion);
      if (kind !== 'recommend' && kind !== 'exclude') issues.push(issue(Level.ERROR, 'Действие должно быть «рекомендовать» или «исключить».'));
      if (!this.kb.professionByTitle(target)) {
        const hint = findClosest(target, this.kb.professions.map((p) => p.title));
        issues.push(issue(Level.ERROR, `Профессии «${target}» нет в справочнике PROFESSIONS.${hint ? ` Возможно, имелась в виду «${hint}».` : ''}`));
      }
      return issues;
    }

    /** Факты, операторы и значения существуют в словаре и справочниках. */
    checkVocabulary(atoms) {
      const issues = [];
      const educationCodes = this.kb.educationCodes();
      const skillNames = this.kb.skills.map((s) => s.name);

      for (const atom of atoms) {
        const schema = FACTS[atom.fact];
        if (!schema) {
          issues.push(issue(Level.ERROR, `Неизвестный факт «${atom.fact}». Допустимы: ${Object.keys(FACTS).join(', ')}.`));
          continue;
        }
        if (!schema.operators.includes(atom.op)) {
          issues.push(issue(Level.ERROR, `Оператор «${atom.op}» нельзя применять к факту ${atom.fact} (допустимы: ${schema.operators.join(' ')}).`));
        }
        if (schema.type === 'integer' && !INTEGER_PATTERN.test(atom.value)) {
          issues.push(issue(Level.ERROR, `Опыт сравнивается с целым числом лет без лишних нулей, а не с «${atom.value}».`));
        }
        if (schema.type === 'enum' && !educationCodes.includes(atom.value)) {
          const hint = findClosest(atom.value, educationCodes);
          issues.push(issue(Level.ERROR, `Уровень образования «${atom.value}» неизвестен.${hint ? ` Возможно, «${hint}».` : ''} Допустимы: ${educationCodes.join(', ')}.`));
        }
        if (schema.type === 'skill' && !skillNames.includes(atom.value)) {
          const hint = this.kb.resolveSkill(atom.value)?.name ?? findClosest(atom.value, skillNames);
          issues.push(issue(Level.ERROR, `Навыка «${atom.value}» нет в справочнике SKILLS.${hint ? ` Возможно, имелся в виду «${hint}».` : ' Добавьте его в справочник навыков.'}`));
        }
      }

      const keys = atoms.map((a) => `${a.fact}${a.op}${a.value.toLowerCase()}`);
      if (new Set(keys).size !== keys.length) issues.push(issue(Level.WARNING, 'Одна и та же часть условия повторяется.'));
      return issues;
    }

    /** Дубли, избыточность и конфликты между двумя правилами. */
    compareRules(draft, other) {
      const otherAtoms = CM.conditions.tryParse(other.condition);
      if (!otherAtoms) return [];
      const otherConclusion = parseConclusion(other.conclusion);
      const otherRegion = this.region(otherAtoms);
      if (!otherRegion.satisfiable || otherConclusion.target !== draft.conclusion.target) return [];

      const id = `K${other.rul_id}`;
      const p = Number(draft.rule.priority);
      const q = Number(other.priority);

      if (otherConclusion.kind === draft.conclusion.kind) {
        // Правило избыточно, если более общее правило с тем же выводом не слабее:
        // любое противоположное правило, побеждающее общее, побеждает и это.
        const forward = draft.region.implies(otherRegion);
        const backward = otherRegion.implies(draft.region);
        if (forward && backward && p === q) return [issue(Level.WARNING, `Дублирует правило ${id}: то же условие, тот же вывод и приоритет.`)];
        if (forward && q >= p) return [issue(Level.WARNING, `Избыточно: всякий раз, когда срабатывает это правило, срабатывает и ${backward ? 'равносильное' : 'более общее'} правило ${id} с тем же выводом и не меньшим приоритетом (${q}).`)];
        if (backward && p >= q) return [issue(Level.INFO, `Это правило ${forward ? 'равносильно' : 'более общее, чем'} ${id} с тем же выводом и не меньшим приоритетом: ${id} становится избыточным.`)];
        return [];
      }

      const together = this.region([...draft.atoms, ...otherAtoms]);
      if (!together.satisfiable) return [];

      const draftWins = p > q || (p === q && draft.conclusion.kind === 'exclude');
      const kindLabel = otherConclusion.kind === 'exclude' ? 'исключить' : 'рекомендовать';
      if (p === q) return [issue(Level.WARNING, `Конфликт с ${id} при равных приоритетах (${p}): победит исключение. Лучше задать разные приоритеты.`)];
      if (!draftWins && draft.region.implies(otherRegion)) return [issue(Level.WARNING, `Никогда не повлияет на результат: всегда срабатывает вместе с ${id} (приоритет ${q}), а оно сильнее.`)];
      return [issue(Level.INFO, `Возможен конфликт с ${id} («${kindLabel}», приоритет ${q}). При одновременном срабатывании победит ${draftWins ? 'это правило' : id}.`)];
    }

    // ---------- поправка к баллу ----------

    analyzeComparison(comparison) {
      const issues = [];
      if (!this.kb.profession(Number(comparison.prof_id))) issues.push(issue(Level.ERROR, 'Выберите профессию.'));
      if (!INTEGER_PATTERN.test(String(comparison.value))) issues.push(issue(Level.ERROR, 'Значение опыта должно быть целым числом без лишних нулей.'));
      const delta = parseScoreAction(comparison.action);
      if (delta === null || delta === 0) issues.push(issue(Level.ERROR, 'Изменение балла должно быть положительным числом.'));
      if (issues.length) return issues;

      const region = this.region([{ fact: comparison.cond_type, op: comparison.operator, value: String(comparison.value) }]);
      if (!region.satisfiable) issues.push(issue(Level.ERROR, `Условие никогда не выполнится: ${region.unsatisfiableReason()}.`));
      if (region.isUniversal(this.kb.educationLevels.length)) issues.push(issue(Level.WARNING, 'Условие выполняется при любом опыте: это постоянная поправка.'));

      for (const other of this.kb.comparisons) {
        if (other.rul_id === comparison.rul_id || Number(other.prof_id) !== Number(comparison.prof_id)) continue;
        const otherRegion = this.region([{ fact: other.cond_type, op: other.operator, value: String(other.value) }]);
        if (region.implies(otherRegion) && otherRegion.implies(region)) {
          issues.push(issue(Level.WARNING, `Повторяет условие поправки C${other.rul_id} для той же профессии: поправки сложатся.`));
        }
      }
      if (Math.abs(delta) > 50) issues.push(issue(Level.WARNING, 'Поправка больше 50 баллов почти всегда решает исход сама по себе.'));
      return issues;
    }

    // ---------- навык ----------

    analyzeSkill(name, aliases) {
      const issues = [];
      if (!name) return [issue(Level.ERROR, 'Укажите название навыка.')];

      const existing = this.kb.skills.find((s) => normalizeToken(s.name) === normalizeToken(name));
      if (existing && existing.name !== name) {
        return [issue(Level.ERROR, `Такой навык уже есть под написанием «${existing.name}». Выберите его, чтобы изменить синонимы.`)];
      }
      if (name.length > MAX_NAME_LENGTH) issues.push(issue(Level.ERROR, `Название длиннее ${MAX_NAME_LENGTH} символов.`));

      const spellings = [name, ...aliases];
      spellings.forEach((term, index) => {
        if (/[,;]/.test(term)) issues.push(issue(Level.ERROR, `«${term}» содержит запятую или точку с запятой: при вводе навыков это разделители, такое написание не распознается.`));
        if (spellings.slice(0, index).some((prev) => normalizeToken(prev) === normalizeToken(term))) issues.push(issue(Level.WARNING, `Синоним «${term}» повторяется.`));
      });

      for (const { term, skill } of this.kb.skillTerms()) {
        if (existing && skill.name === existing.name) continue;
        for (const spelling of spellings) {
          if (normalizeToken(spelling) === normalizeToken(term)) {
            issues.push(issue(Level.ERROR, `«${spelling}» уже означает навык ${skill.name}. Один синоним не может относиться к двум навыкам.`));
          }
        }
      }

      if (!existing) {
        const similar = findClosest(name, this.kb.skills.map((s) => s.name));
        if (similar) issues.push(issue(Level.INFO, `Похожий навык уже есть: «${similar}». Возможно, «${name}» стоит добавить к нему синонимом.`));
      }
      return issues;
    }

    // ---------- вся база ----------

    audit() {
      const findings = [];
      for (const rule of this.kb.rules) {
        this.analyzeRule(rule).forEach((i) => findings.push({ ref: `K${rule.rul_id}`, ...i }));
      }
      for (const comparison of this.kb.comparisons) {
        this.analyzeComparison(comparison).forEach((i) => findings.push({ ref: `C${comparison.rul_id}`, ...i }));
      }
      return findings;
    }

    /** Правила, которые не срабатывают ни для одного профиля из списка. */
    unusedRules(profiles) {
      const engine = new CM.InferenceEngine(this.kb);
      const firedIds = new Set(profiles.flatMap((p) => engine.firedRules(engine.computeFacts(p)).map((r) => r.rul_id)));
      return this.kb.rules.filter((rule) => !firedIds.has(rule.rul_id));
    }
  }

  // =====================================================================
  // Оценка влияния изменения: результаты до и после
  // =====================================================================
  function compareOutcomes(kbBefore, kbAfter, profiles) {
    const before = new CM.InferenceEngine(kbBefore);
    const after = new CM.InferenceEngine(kbAfter);
    const changes = [];

    for (const profile of profiles) {
      const rowsBefore = before.recommend(profile).rows;
      const rowsAfter = after.recommend(profile).rows;
      rowsBefore.forEach((was, index) => {
        const now = rowsAfter[index];
        const statusWas = CM.InferenceEngine.statusOf(was);
        const statusNow = CM.InferenceEngine.statusOf(now);
        if (statusWas.label === statusNow.label && Math.abs(was.score - now.score) < 1e-9) return;
        const improved = (now.rank !== null && (was.rank === null || now.rank < was.rank))
          || (statusWas.label === statusNow.label && now.score > was.score);
        changes.push({
          who: profile.email || `пользователь ${profile.usr_id}`,
          title: was.title,
          before: { status: statusWas.label, score: was.score },
          after: { status: statusNow.label, score: now.score },
          improved
        });
      });
    }
    return changes;
  }

  CM.analysis = Object.freeze({ Level, ConditionRegion, KnowledgeAnalyzer, compareOutcomes });
})(globalThis.CareerMatch);

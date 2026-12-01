/**
 * Страница «Подбор профессии»: анкета, проверка ввода, навыки с подсказками,
 * результат с объяснением, анализ «что если» и журнал подборов.
 * База знаний загружается с сервера, результат подбора записывается
 * в таблицу RECOMMENDATIONS базы данных.
 */
(function (CM) {
  'use strict';

  const { escapeHtml, formatNumber, formatMoney, normalizeToken, splitList, plural, findClosest } = CM.utils;
  const { describeAtom, describeScoreAction } = CM.conditions;
  const { qs, onAction, STATUS_STYLE, errorHtml } = CM.ui;
  const { InferenceEngine } = CM;

  const FIELDS = [
    { name: 'email', input: 'u-email' },
    { name: 'exp_years', input: 'u-exp' },
    { name: 'edu_level', input: 'u-edu' },
    { name: 'sal_min', input: 'u-sal' }
  ];

  class UserPage {
    constructor(root, context) {
      this.root = root;
      this.context = context;
      this.skills = [];           // навыки в написании пользователя
      this.presetUserId = null;   // usr_id, если анкета заполнена тестовым пользователем и не менялась
      this.lastRun = null;
      this.el = {
        form: qs('#u-form', root), skillInput: qs('#u-skill-in', root), chips: qs('#u-chips', root),
        suggestions: qs('#u-sugg', root), status: qs('#u-status', root), result: qs('#u-result', root),
        best: qs('#u-best', root), advice: qs('#u-advice', root), list: qs('#u-list', root),
        saved: qs('#u-saved', root), journal: qs('#u-journal', root), load: qs('#u-load', root),
        professions: qs('#u-profs', root), professionsTitle: qs('#u-profs-title', root)
      };
    }

    get kb() {
      return this.context.store.current;
    }

    async init() {
      try {
        await this.context.store.load();
      } catch (error) {
        this.el.load.innerHTML = errorHtml(error);
        this.el.form.querySelectorAll('button, input, select').forEach((control) => { control.disabled = true; });
        return;
      }
      onAction(this.root, {
        preset: (button) => this.fillPreset(Number(button.dataset.userIndex)),
        clear: () => this.clearForm(),
        'remove-skill': (button) => this.removeSkill(Number(button.dataset.index)),
        'replace-skill': (button) => this.replaceSkill(button.dataset.from, button.dataset.to),
        'add-skill': (button) => this.addSkills(button.dataset.term, { focus: true }),
        save: (button) => this.saveToJournal(button)
      });

      this.el.form.addEventListener('submit', (event) => { event.preventDefault(); this.run(); });
      this.el.skillInput.addEventListener('keydown', (event) => this.onSkillKeydown(event));
      this.el.skillInput.addEventListener('input', () => this.renderSuggestions());
      for (const field of FIELDS) {
        const input = qs(`#${field.input}`, this.root);
        input.addEventListener('input', () => { this.presetUserId = null; });
        input.addEventListener('blur', () => this.showFieldErrors(this.fieldErrors(this.readProfile(), { skipEmpty: true })));
      }

      // База знаний изменилась (в редакторе или другой вкладке): пересчитываем результат.
      this.context.store.subscribe(() => {
        this.renderChips();
        if (this.lastRun) this.run();
      });

      this.renderChips();
      this.renderProfessions();
      this.renderJournal();
    }

    /** Список профессий из таблицы PROFESSIONS, сгруппированный по сферам. */
    renderProfessions() {
      const { categories } = CM.config;
      const groups = new Map();
      for (const profession of this.kb.professions) {
        const sphere = categories[profession.category] ?? profession.category ?? 'Другое';
        if (!groups.has(sphere)) groups.set(sphere, []);
        groups.get(sphere).push(profession);
      }
      this.el.professionsTitle.textContent = `Какие профессии подбирает система: ${this.kb.professions.length} в ${groups.size} сферах`;
      this.el.professions.innerHTML = [...groups].map(([sphere, list]) => `<div class="sphere"><b>${escapeHtml(sphere)}</b><ul class="tight">`
        + list.map((p) => `<li>${escapeHtml(p.title)}${p.descr ? `: ${escapeHtml(p.descr.charAt(0).toLowerCase() + p.descr.slice(1))}` : ''}`
          + `${p.avg_sal ? `, в среднем ${formatMoney(p.avg_sal)}` : ''}</li>`).join('')
        + '</ul></div>').join('');
    }

    // ---------- анкета ----------

    readProfile() {
      const value = (id) => qs(`#${id}`, this.root).value;
      const experience = value('u-exp');
      const salary = value('u-sal');
      return {
        usr_id: this.presetUserId,
        email: value('u-email').trim() || null,
        exp_years: experience === '' ? NaN : Number(experience),
        edu_level: value('u-edu'),
        sal_min: salary === '' ? null : Number(salary),
        skills: this.skills.join(', ')
      };
    }

    /** Ошибки по полям: правила VALIDATIONS и обязательность опыта. */
    fieldErrors(profile, { skipEmpty = false } = {}) {
      const engine = new InferenceEngine(this.kb);
      const errors = Object.fromEntries(engine.validateProfile(profile).map((e) => [e.field, e.message]));
      const experienceText = qs('#u-exp', this.root).value;
      if (Number.isNaN(profile.exp_years)) {
        if (!(skipEmpty && experienceText === '')) errors.exp_years = 'Укажите опыт работы в годах (0, если опыта нет)';
        else delete errors.exp_years;
      } else if (!Number.isInteger(profile.exp_years)) {
        errors.exp_years = 'Опыт указывается целым числом лет';
      }
      return errors;
    }

    showFieldErrors(errors) {
      for (const field of FIELDS) {
        qs(`#e-${field.name}`, this.root).textContent = errors[field.name] ?? '';
        qs(`#${field.input}`, this.root).setAttribute('aria-invalid', String(Boolean(errors[field.name])));
      }
    }

    fillPreset(index) {
      const user = this.kb.testUsers[index];
      if (!user) return;
      qs('#u-email', this.root).value = user.email;
      qs('#u-exp', this.root).value = user.exp_years;
      qs('#u-edu', this.root).value = user.edu_level;
      qs('#u-sal', this.root).value = user.sal_min ?? '';
      this.skills = splitList(user.skills);
      this.presetUserId = user.usr_id;
      this.renderChips();
      this.showFieldErrors({});
      this.run();
    }

    clearForm() {
      this.el.form.reset();
      this.skills = [];
      this.presetUserId = null;
      this.lastRun = null;
      this.renderChips();
      this.showFieldErrors({});
      this.el.result.hidden = true;
      this.el.status.textContent = '';
    }

    // ---------- навыки ----------

    onSkillKeydown(event) {
      const input = this.el.skillInput;
      if (event.key === 'Enter' || event.key === ',') {
        event.preventDefault();
        this.addSkills(input.value);
      } else if (event.key === 'Backspace' && !input.value && this.skills.length) {
        this.removeSkill(this.skills.length - 1);
      }
    }

    addSkills(text, { focus = false } = {}) {
      for (const term of splitList(text)) {
        if (!this.skills.some((s) => normalizeToken(s) === normalizeToken(term))) this.skills.push(term);
      }
      this.el.skillInput.value = '';
      this.presetUserId = null;
      this.renderChips();
      if (focus) this.el.skillInput.focus();
    }

    removeSkill(index) {
      this.skills.splice(index, 1);
      this.presetUserId = null;
      this.renderChips();
    }

    replaceSkill(from, to) {
      const index = this.skills.indexOf(from);
      if (index >= 0) this.skills[index] = to;
      this.renderChips();
    }

    renderChips() {
      this.el.chips.querySelectorAll('.chip').forEach((chip) => chip.remove());
      const markup = this.skills.map((term, index) => {
        const skill = this.kb.resolveSkill(term);
        const renamed = skill && normalizeToken(skill.name) !== normalizeToken(term);
        const title = skill ? (renamed ? `Распознано как ${skill.name}` : 'Навык из справочника') : 'Нет в справочнике: в подборе не участвует';
        return `<span class="chip${skill ? '' : ' unk'}" title="${escapeHtml(title)}">${escapeHtml(term)}${renamed ? ` → ${escapeHtml(skill.name)}` : ''}`
          + `<button type="button" data-action="remove-skill" data-index="${index}" aria-label="Удалить навык ${escapeHtml(term)}">×</button></span>`;
      }).join('');
      this.el.skillInput.insertAdjacentHTML('beforebegin', markup);
      this.renderUnknownHints();
    }

    /** Подсказки для неизвестных навыков: ближайшее написание из справочника. */
    renderUnknownHints() {
      const spellings = this.kb.skillTerms().map((t) => t.term);
      this.el.suggestions.innerHTML = this.skills
        .filter((term) => !this.kb.resolveSkill(term))
        .map((term) => {
          const hint = findClosest(term, spellings);
          return hint
            ? `<span class="muted">«${escapeHtml(term)}» нет в справочнике. Возможно:</span> <button type="button" class="small" data-action="replace-skill" data-from="${escapeHtml(term)}" data-to="${escapeHtml(hint)}">${escapeHtml(hint)}</button>`
            : `<span class="muted">«${escapeHtml(term)}» нет в справочнике навыков, в подборе не участвует.</span>`;
        }).join(' ');
    }

    /** Автодополнение по началу названия или синонима. */
    renderSuggestions() {
      const query = normalizeToken(this.el.skillInput.value);
      if (!query) { this.renderUnknownHints(); return; }
      const seen = new Set();
      this.el.suggestions.innerHTML = this.kb.skillTerms()
        .filter(({ term, skill }) => normalizeToken(term).startsWith(query) || normalizeToken(skill.name).startsWith(query))
        .filter(({ term }) => !seen.has(term) && seen.add(term))
        .slice(0, 6)
        .map(({ term, skill }) => `<button type="button" class="small" data-action="add-skill" data-term="${escapeHtml(term)}">`
          + `${escapeHtml(term)}${term !== skill.name ? ` → ${escapeHtml(skill.name)}` : ''}</button>`)
        .join('');
    }

    // ---------- подбор ----------

    run() {
      if (this.el.skillInput.value.trim()) this.addSkills(this.el.skillInput.value);
      const profile = this.readProfile();
      const errors = this.fieldErrors(profile);
      this.showFieldErrors(errors);

      if (Object.keys(errors).length || !this.skills.length) {
        this.el.status.textContent = Object.keys(errors).length ? 'Исправьте поля, отмеченные красным.' : 'Добавьте хотя бы один навык.';
        this.el.result.hidden = true;
        this.lastRun = null;
        return;
      }

      this.el.status.textContent = '';
      const engine = new InferenceEngine(this.kb);
      const result = engine.recommend(profile);
      this.lastRun = { profile, result };
      this.context.storage.write('lastProfile', { ...profile, usr_id: null });

      this.renderBest(result);
      this.el.advice.innerHTML = this.unknownWarning(result) + this.adviceHtml(profile, result);
      this.el.list.innerHTML = UserPage.sortForDisplay(result.rows).map((row) => this.rowHtml(row, result)).join('');
      this.el.saved.textContent = '';
      this.el.result.hidden = false;
    }

    static sortForDisplay(rows) {
      return [...rows].sort((a, b) => ((a.rank === null) - (b.rank === null)) || (a.rank - b.rank) || (b.score - a.score));
    }

    renderBest(result) {
      const ranked = result.rows.filter((r) => r.rank !== null).sort((a, b) => a.rank - b.rank);
      const top = ranked[0];
      this.el.best.innerHTML = top
        ? `<div class="best"><div class="score">${Math.round(top.score)}</div><div><div class="muted">Лучше всего подходит</div>`
          + `<div class="best-title">${escapeHtml(top.title)}</div><div class="muted">Средняя зарплата ${formatMoney(top.avgSalary)}. Подходящих профессий: ${ranked.length}.</div></div></div>`
        : '<div class="alert warn">По вашей анкете нет подходящих профессий. Посмотрите причины ниже и советы, какие навыки добавить.</div>';
    }

    unknownWarning(result) {
      const unknown = result.facts.unknownSkills;
      return unknown.length ? `<div class="alert warn">Не учтены навыки, которых нет в справочнике: ${escapeHtml(unknown.join(', '))}.</div>` : '';
    }

    /**
     * Анализ «что если»: для профессии вне рейтинга перебираем недостающие
     * навыки и находим тот, с которым она войдёт в рейтинг с наибольшим баллом.
     */
    adviceHtml(profile, result) {
      const engine = new InferenceEngine(this.kb);
      const tips = result.rows
        .filter((row) => row.rank === null)
        .map((row) => {
          const candidates = this.kb.requirementsOf(row.profId).filter((r) => !result.facts.skillIds.has(r.skl_id));
          let best = null;
          for (const requirement of candidates) {
            const skill = this.kb.skill(requirement.skl_id);
            const trial = engine.recommend({ ...profile, skills: `${profile.skills}, ${skill.name}` });
            const trialRow = trial.rows.find((r) => r.profId === row.profId);
            if (trialRow.rank !== null && (!best || trialRow.score > best.score)) best = { skill: skill.name, score: trialRow.score };
          }
          return best && `<li>Добавьте навык <b>${escapeHtml(best.skill)}</b>: профессия <b>${escapeHtml(row.title)}</b> станет доступна с баллом ${formatNumber(best.score)}.</li>`;
        })
        .filter(Boolean);
      return tips.length ? `<div class="alert info"><b>Что можно улучшить.</b><ul class="tight">${tips.join('')}</ul></div>` : '';
    }

    rowHtml(row, result) {
      const status = InferenceEngine.statusOf(row);
      const style = STATUS_STYLE[status.code];
      const { minScore } = this.kb.config;
      return `<div class="item"><div class="head"><span class="title">${escapeHtml(row.title)}</span>`
        + `<span class="badge ${style.badge}">${escapeHtml(status.label)} · ${formatNumber(row.score)}</span></div>`
        + `<div class="bar" role="img" aria-label="Балл ${formatNumber(row.score)} из 100, порог ${minScore}">`
        + `<i style="width:${row.score}%;background:${style.color}"></i><u style="left:${minScore}%"></u></div>`
        + `<div><b>Причина:</b> ${escapeHtml(row.reason)}</div>`
        + `<details><summary>Почему так?</summary><ul class="tight">${this.explain(row, result).map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul></details></div>`;
    }

    /** Подсистема объяснения: ход рассуждения для одной профессии. */
    explain(row, result) {
      const { config } = this.kb;
      const label = (code) => this.kb.educationLabel(code);
      const lines = [`Навыки: найдено на вес ${row.gotWeight} из ${row.totalWeight}, это ${formatNumber(row.base)} ${plural(row.base, ['балл', 'балла', 'баллов'])}.`];

      for (const c of row.comparisons) {
        lines.push(`Поправка C${c.rul_id} (${describeAtom({ fact: c.cond_type, op: c.operator, value: c.value }, label)}): ${describeScoreAction(c.action)}.`);
      }
      for (const rule of result.fired.filter((f) => f.target === row.title)) {
        const verdict = row.winner === rule
          ? (rule.kind === 'recommend' ? `применено, +${row.bonus}` : 'применено')
          : `перекрыто правилом K${row.winner.rul_id}`;
        lines.push(`Правило K${rule.rul_id}: ${CM.ui.ruleText(this.kb, rule)} (${verdict}).`);
      }
      if (row.missingRequired.length) lines.push(`Не хватает обязательных навыков: ${row.missingRequired.join(', ')}.`);
      if (row.belowSalary) lines.push(`Средняя зарплата профессии ${formatMoney(row.avgSalary)} ниже желаемой.`);
      if (row.rawScore > config.scoreMax) lines.push(`Сумма ${formatNumber(row.rawScore)} ограничена максимальным баллом ${config.scoreMax}.`);
      if (row.rawScore < config.scoreMin) lines.push(`Сумма ограничена минимальным баллом ${config.scoreMin}.`);
      if (row.score < config.minScore) lines.push(`Итоговый балл ниже порога ${config.minScore}.`);
      return lines;
    }

    // ---------- журнал ----------

    /** Записывает результат подбора в таблицу RECOMMENDATIONS. */
    async saveToJournal(button) {
      if (!this.lastRun) return;
      button.disabled = true;
      this.el.saved.textContent = 'Сохраняю...';
      try {
        const { saved } = await this.context.api.saveRecommendations(this.presetUserId, this.lastRun.result.rows);
        this.el.saved.textContent = `Записано в таблицу RECOMMENDATIONS: ${saved} ${plural(saved, ['строка', 'строки', 'строк'])}.`;
        await this.renderJournal();
      } catch (error) {
        this.el.saved.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    }

    async renderJournal() {
      let runs;
      try {
        ({ runs } = await this.context.api.journal());
      } catch (error) {
        this.el.journal.innerHTML = errorHtml(error);
        return;
      }
      if (!runs.length) {
        this.el.journal.innerHTML = '<p class="muted">Пока пусто.</p>';
        return;
      }
      const rows = runs.map((run) => `<tr><td>${escapeHtml(run.time)}</td><td>${escapeHtml(run.who)}</td><td>${escapeHtml(run.top)}</td><td>${run.count}</td></tr>`).join('');
      this.el.journal.innerHTML = `<div class="scroll"><table><tr><th>Когда</th><th>Пользователь</th><th>Лучшая профессия</th><th>Подходящих</th></tr>${rows}</table></div>`;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    new UserPage(document.getElementById('page'), CM.ui.createContext()).init();
  });
})(globalThis.CareerMatch);

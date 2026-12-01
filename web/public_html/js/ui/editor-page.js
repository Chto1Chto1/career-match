/**
 * Страница «Редактор базы знаний». Состоит из панелей:
 *   RulesPanel        - правила ЕСЛИ -> ТО с конструктором, проверкой и оценкой влияния;
 *   ComparisonsPanel  - поправки к баллу;
 *   SkillsPanel       - справочник навыков и синонимов;
 *   AuditPanel        - проверка всей базы и покрытие правил;
 *   ExportPanel       - резервная копия в SQL и журнал изменений.
 * Все изменения проходят через KnowledgeBaseStore.commit(): записываются
 * в базу данных через api.php, попадают в журнал и отменяются кнопкой
 * «Отменить последнее изменение». Редактор доступен после входа эксперта.
 */
(function (CM) {
  'use strict';

  const { escapeHtml } = CM.utils;
  const { FACTS, OPERATOR_SYMBOLS, tryParse, serialize, serializeConclusion, parseConclusion, describeAtom, describeScoreAction, formatScoreAction } = CM.conditions;
  const { KnowledgeAnalyzer, compareOutcomes } = CM.analysis;
  const { qs, qsa, onAction, issuesHtml, hasErrors, hasWarnings, changesHtml, ruleText, errorHtml, testProfiles, download } = CM.ui;

  const DEFAULT_VALUE = { exp_years: '1', edu_level: 'bachelor' };
  const option = (value, label, selected) => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;

  // =====================================================================
  // Правила ЕСЛИ -> ТО
  // =====================================================================
  class RulesPanel {
    constructor(editor) {
      this.editor = editor;
      this.root = qs('#sub-rules');
      this.currentId = null;   // null = новое правило
      this.atoms = [];
      this.pendingDeleteId = null;
      this.el = {
        list: qs('#r-list'), title: qs('#r-form-title'), name: qs('#r-name'), priority: qs('#r-prio'),
        atoms: qs('#r-atoms'), kind: qs('#r-kind'), target: qs('#r-target'), human: qs('#r-human'),
        raw: qs('#r-raw'), issues: qs('#r-issues'), impact: qs('#r-impact'),
        save: qs('#r-save'), remove: qs('#r-del'), message: qs('#r-msg')
      };
    }

    get kb() { return this.editor.kb; }

    init() {
      onAction(this.root, {
        'open-rule': (button) => this.open(Number(button.dataset.ruleId)),
        'new-rule': () => { this.open(null); this.el.name.focus(); },
        'add-atom': () => this.addAtom(),
        'remove-atom': (button) => this.removeAtom(Number(button.dataset.index)),
        'save-rule': () => this.save(),
        'cancel-rule': () => this.open(this.currentId),
        'delete-rule': () => this.remove()
      });
      // Изменение части условия в конструкторе
      this.el.atoms.addEventListener('input', (event) => this.onAtomEdit(event));
      this.el.atoms.addEventListener('change', (event) => this.onAtomEdit(event));
      [this.el.name, this.el.priority].forEach((input) => input.addEventListener('input', () => this.refreshDraft()));
      [this.el.kind, this.el.target].forEach((input) => input.addEventListener('change', () => this.refreshDraft()));
      this.open(this.kb.rules[0]?.rul_id ?? null);
    }

    /** Текущий черновик правила из полей формы. */
    draft() {
      const priority = this.el.priority.value;
      return {
        rul_id: this.currentId ?? this.kb.nextRuleId(),
        name: this.el.name.value.trim(),
        condition: this.el.raw.value.trim(),
        conclusion: serializeConclusion(this.el.kind.value, this.el.target.value),
        priority: priority === '' ? '' : Number(priority)
      };
    }

    open(ruleId) {
      this.currentId = ruleId;
      this.pendingDeleteId = null;
      const rule = ruleId === null
        ? { rul_id: this.kb.nextRuleId(), name: '', condition: 'exp_years >= 1', conclusion: serializeConclusion('recommend', this.kb.professions[0].title), priority: 5 }
        : this.kb.rule(ruleId);
      const { kind, target } = parseConclusion(rule.conclusion);

      this.el.title.textContent = ruleId === null ? `Новое правило K${rule.rul_id}` : `Правило K${rule.rul_id}`;
      this.el.name.value = rule.name;
      this.el.priority.value = rule.priority;
      this.el.kind.value = kind === 'exclude' ? 'exclude' : 'recommend';
      this.el.target.innerHTML = this.kb.professions.map((p) => option(p.title, p.title, p.title === target)).join('');
      this.el.raw.value = rule.condition;
      this.atoms = tryParse(rule.condition) ?? [];
      this.el.remove.hidden = ruleId === null;
      this.el.remove.textContent = 'Удалить';
      this.el.message.innerHTML = '';
      this.renderAtoms();
      this.refreshDraft();
      this.renderList();
    }

    renderList() {
      const analyzer = new KnowledgeAnalyzer(this.kb);
      this.el.list.innerHTML = [...this.kb.rules].sort((a, b) => a.rul_id - b.rul_id).map((rule) => {
        const issues = analyzer.analyzeRule(rule);
        const badge = hasErrors(issues) ? '<span class="badge b-bad">ошибка</span>'
          : hasWarnings(issues) ? '<span class="badge b-warn">замечание</span>' : '<span class="badge b-ok">ок</span>';
        const { kind, target } = parseConclusion(rule.conclusion);
        return `<li><button type="button" data-action="open-rule" data-rule-id="${rule.rul_id}" aria-current="${rule.rul_id === this.currentId}">`
          + `<span class="rid">K${rule.rul_id}</span><span class="grow"><b>${escapeHtml(rule.name)}</b><br>`
          + `<span class="muted">${kind === 'exclude' ? 'исключить' : 'рекомендовать'} ${escapeHtml(target)} · приоритет ${rule.priority}</span></span>${badge}</button></li>`;
      }).join('');
    }

    // ---------- конструктор условия ----------

    atomRow(atom, index) {
      const schema = FACTS[atom.fact] ?? FACTS.exp_years;
      const facts = Object.entries(FACTS).map(([code, f]) => option(code, f.label, code === atom.fact)).join('')
        + (FACTS[atom.fact] ? '' : option(atom.fact, atom.fact, true));
      const operators = schema.operators.map((op) => option(op, OPERATOR_SYMBOLS[op], op === atom.op)).join('')
        + (schema.operators.includes(atom.op) ? '' : option(atom.op, atom.op, true));

      let valueControl;
      if (atom.fact === 'edu_level') {
        const codes = this.kb.educationCodes();
        valueControl = `<select data-index="${index}" data-part="value" aria-label="Значение">${this.kb.educationLevels.map((l) => option(l.code, l.label, l.code === atom.value)).join('')}`
          + `${codes.includes(atom.value) ? '' : option(atom.value, atom.value, true)}</select>`;
      } else if (atom.fact === 'has_skill') {
        const known = this.kb.skills.some((s) => s.name === atom.value);
        valueControl = `<select data-index="${index}" data-part="value" aria-label="Навык">${this.kb.skills.map((s) => option(s.name, s.name, s.name === atom.value)).join('')}`
          + `${known ? '' : option(atom.value, atom.value, true)}</select>`;
      } else {
        valueControl = `<input data-index="${index}" data-part="value" type="number" step="1" min="0" max="60" value="${escapeHtml(atom.value)}" aria-label="Значение">`;
      }
      return `<div class="atom"><span class="and">${index ? 'И' : ''}</span>`
        + `<select data-index="${index}" data-part="fact" aria-label="Факт">${facts}</select>`
        + `<select data-index="${index}" data-part="op" aria-label="Оператор">${operators}</select>${valueControl}`
        + `<button type="button" class="small" data-action="remove-atom" data-index="${index}" aria-label="Удалить часть условия"${this.atoms.length < 2 ? ' disabled' : ''}>×</button></div>`;
    }

    renderAtoms() {
      this.el.atoms.innerHTML = this.atoms.map((atom, i) => this.atomRow(atom, i)).join('');
    }

    onAtomEdit(event) {
      const control = event.target.closest('[data-part]');
      if (!control || (event.type === 'input' && control.tagName === 'SELECT')) return;
      const atom = this.atoms[Number(control.dataset.index)];
      atom[control.dataset.part] = control.value;
      if (control.dataset.part === 'fact') {
        atom.op = FACTS[atom.fact].operators[0];
        atom.value = DEFAULT_VALUE[atom.fact] ?? this.kb.skills[0].name;
        this.renderAtoms();
      }
      this.syncRaw();
    }

    addAtom() {
      this.atoms.push({ fact: 'has_skill', op: '=', value: this.kb.skills[0].name });
      this.renderAtoms();
      this.syncRaw();
    }

    removeAtom(index) {
      this.atoms.splice(index, 1);
      this.renderAtoms();
      this.syncRaw();
    }

    syncRaw() {
      this.el.raw.value = serialize(this.atoms);
      this.refreshDraft();
    }

    // ---------- проверка и влияние ----------

    refreshDraft() {
      const rule = this.draft();
      const issues = new KnowledgeAnalyzer(this.kb).analyzeRule(rule);
      this.el.issues.innerHTML = issuesHtml(issues);
      this.el.human.textContent = `${ruleText(this.kb, rule)}${rule.priority !== '' ? ` (приоритет ${rule.priority})` : ''}`;
      this.el.save.disabled = hasErrors(issues);

      if (hasErrors(issues)) {
        this.el.impact.innerHTML = '<p class="muted">Появится после исправления ошибок.</p>';
        return;
      }
      const profiles = testProfiles(this.editor.context);
      const engine = new CM.InferenceEngine(this.kb);
      const atoms = tryParse(rule.condition);
      const firedFor = profiles
        .filter((p) => CM.conditions.evaluate(engine.computeFacts(p), atoms))
        .map((p) => p.email || `пользователь ${p.usr_id}`);
      const changes = compareOutcomes(this.kb, this.kb.clone().upsertRule(rule), profiles);
      this.el.impact.innerHTML = `<p class="muted">Срабатывает для: ${firedFor.length ? escapeHtml(firedFor.join(', ')) : 'никого из тестовых пользователей'}.</p>`
        + (changes.length ? changesHtml(changes) : '<p class="muted">Результаты тестовых пользователей не изменятся.</p>');
    }

    async save() {
      const rule = this.draft();
      const issues = new KnowledgeAnalyzer(this.kb).analyzeRule(rule);
      if (hasErrors(issues)) return;
      const verb = this.currentId === null ? 'Добавлено' : 'Изменено';
      if (!await this.editor.commit(`${verb} правило K${rule.rul_id}: ${ruleText(this.kb, rule)}`, (kb) => kb.upsertRule(rule))) return;
      this.open(rule.rul_id);
      this.el.message.innerHTML = `<div class="alert ok">Правило K${rule.rul_id} сохранено${hasWarnings(issues) ? '. Обратите внимание на замечания выше' : ''}.</div>`;
    }

    /** Удаление в два шага: сначала показываются последствия, затем подтверждение. */
    async remove() {
      if (this.currentId === null) return;
      const id = this.currentId;
      const changes = compareOutcomes(this.kb, this.kb.clone().removeRule(id), testProfiles(this.editor.context));
      const consequences = changes.length ? `Изменятся результаты:${changesHtml(changes)}` : 'Результаты тестовых пользователей не изменятся.';

      if (this.pendingDeleteId !== id) {
        this.pendingDeleteId = id;
        this.el.remove.textContent = `Подтвердить удаление K${id}`;
        this.el.message.innerHTML = `<div class="alert warn">Удалить правило K${id}? ${consequences} Нажмите «Подтвердить удаление» ещё раз.</div>`;
        return;
      }
      if (!await this.editor.commit(`Удалено правило K${id}`, (kb) => kb.removeRule(id))) return;
      this.open(this.kb.rules[0]?.rul_id ?? null);
      this.el.message.innerHTML = `<div class="alert ok">Правило K${id} удалено. ${consequences} Отменить можно кнопкой вверху.</div>`;
    }

    refresh() {
      if (this.currentId !== null && !this.kb.rule(this.currentId)) this.open(this.kb.rules[0]?.rul_id ?? null);
      else this.renderList();
    }
  }

  // =====================================================================
  // Поправки к баллу
  // =====================================================================
  class ComparisonsPanel {
    constructor(editor) {
      this.editor = editor;
      this.root = qs('#sub-cmp');
      this.el = {
        table: qs('#c-table'), profession: qs('#c-prof'), operator: qs('#c-op'), value: qs('#c-val'),
        sign: qs('#c-sign'), points: qs('#c-num'), issues: qs('#c-issues'), add: qs('#c-add')
      };
    }

    get kb() { return this.editor.kb; }

    init() {
      this.el.profession.innerHTML = this.kb.professions.map((p) => option(p.prof_id, p.title)).join('');
      this.el.operator.innerHTML = FACTS.exp_years.operators.map((op) => option(op, OPERATOR_SYMBOLS[op])).join('');
      onAction(this.root, {
        'add-comparison': () => this.add(),
        'delete-comparison': (button) => this.remove(Number(button.dataset.id))
      });
      [this.el.profession, this.el.operator, this.el.sign].forEach((input) => input.addEventListener('change', () => this.refreshDraft()));
      [this.el.value, this.el.points].forEach((input) => input.addEventListener('input', () => this.refreshDraft()));
      this.refresh();
    }

    draft() {
      return {
        rul_id: this.kb.nextComparisonId(),
        prof_id: Number(this.el.profession.value),
        cond_type: 'exp_years',
        operator: this.el.operator.value,
        value: this.el.value.value,
        action: formatScoreAction(Number(this.el.sign.value === '-' ? -1 : 1) * Number(this.el.points.value || 0))
      };
    }

    describe(comparison) {
      return describeAtom({ fact: comparison.cond_type, op: comparison.operator, value: String(comparison.value) });
    }

    refresh() {
      const analyzer = new KnowledgeAnalyzer(this.kb);
      this.el.table.innerHTML = '<tr><th>Код</th><th>Профессия</th><th>Условие</th><th>Действие</th><th>Проверка</th><th></th></tr>'
        + this.kb.comparisons.map((c) => {
          const issues = analyzer.analyzeComparison(c);
          return `<tr><td><b>C${c.rul_id}</b></td><td>${escapeHtml(this.kb.profession(c.prof_id)?.title ?? '?')}</td><td>${escapeHtml(this.describe(c))}</td>`
            + `<td>${escapeHtml(describeScoreAction(c.action))}</td><td>${issues.length ? issues.map((i) => escapeHtml(i.message)).join('<br>') : '<span class="badge b-ok">ок</span>'}</td>`
            + `<td><button type="button" class="small danger" data-action="delete-comparison" data-id="${c.rul_id}" aria-label="Удалить поправку C${c.rul_id}">Удалить</button></td></tr>`;
        }).join('');
      this.refreshDraft();
    }

    refreshDraft() {
      const filled = this.el.value.value !== '' && this.el.points.value !== '';
      const issues = new KnowledgeAnalyzer(this.kb).analyzeComparison(this.draft());
      this.el.issues.innerHTML = filled ? issuesHtml(issues) : '';
      this.el.add.disabled = !filled || hasErrors(issues);
    }

    async add() {
      const comparison = this.draft();
      if (hasErrors(new KnowledgeAnalyzer(this.kb).analyzeComparison(comparison))) return;
      const title = this.kb.profession(comparison.prof_id).title;
      const saved = await this.editor.commit(`Добавлена поправка C${comparison.rul_id} для ${title}: ${this.describe(comparison)}, ${describeScoreAction(comparison.action)}`,
        (kb) => kb.addComparison(comparison));
      if (!saved) return;
      this.el.value.value = '';
      this.el.points.value = '';
      this.refreshDraft();
    }

    async remove(id) {
      if (!window.confirm(`Удалить поправку C${id}?`)) return;
      this.editor.commit(`Удалена поправка C${id}`, (kb) => kb.removeComparison(id));
    }
  }

  // =====================================================================
  // Справочник навыков
  // =====================================================================
  class SkillsPanel {
    constructor(editor) {
      this.editor = editor;
      this.root = qs('#sub-skills');
      this.el = {
        unknown: qs('#s-unknown'), table: qs('#s-table'), names: qs('#s-names'),
        name: qs('#s-name'), aliases: qs('#s-aliases'), issues: qs('#s-issues'), save: qs('#s-save')
      };
    }

    get kb() { return this.editor.kb; }

    init() {
      onAction(this.root, {
        'pick-unknown': (button) => this.fillForm(button.dataset.name, ''),
        'edit-skill': (button) => { const skill = this.kb.skillByName(button.dataset.name); this.fillForm(skill.name, skill.aliases ?? ''); },
        'delete-skill': (button) => this.remove(button.dataset.name),
        'save-skill': () => this.save()
      });
      [this.el.name, this.el.aliases].forEach((input) => input.addEventListener('input', () => this.refreshDraft()));
      this.refresh();
    }

    formValues() {
      // синонимы делятся только запятой: точка с запятой внутри синонима должна попасть в проверку
      return { name: this.el.name.value.trim(), aliases: this.el.aliases.value.split(',').map((a) => a.trim()).filter(Boolean) };
    }

    fillForm(name, aliases) {
      this.el.name.value = name;
      this.el.aliases.value = aliases;
      this.refreshDraft();
      this.el.name.focus();
    }

    /** Навыки из анкет, которых нет в справочнике. */
    unknownTerms() {
      const engine = new CM.InferenceEngine(this.kb);
      return [...new Set(testProfiles(this.editor.context).flatMap((p) => engine.parseSkills(p.skills).unknown))];
    }

    refresh() {
      const unknown = this.unknownTerms();
      this.el.unknown.innerHTML = unknown.length
        ? `<div class="alert warn">В анкетах встречаются навыки, которых нет в справочнике: ${unknown.map((t) => `<button type="button" class="link" data-action="pick-unknown" data-name="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join(', ')}. Нажмите на навык, чтобы добавить его.</div>`
        : '';
      this.el.table.innerHTML = '<tr><th>Навык</th><th>Синонимы</th><th>Используется</th><th></th></tr>' + this.kb.skills.map((skill) => {
        const usage = this.kb.skillUsage(skill.name);
        const name = escapeHtml(skill.name);
        return `<tr><td><b>${name}</b></td><td>${escapeHtml(skill.aliases ?? '')}</td><td class="muted">${escapeHtml(usage.join(', ') || 'нигде')}</td><td class="btns">`
          + `<button type="button" class="small" data-action="edit-skill" data-name="${name}">Изменить</button>`
          + `<button type="button" class="small danger" data-action="delete-skill" data-name="${name}"${usage.length ? ' disabled title="Навык используется: удаление нарушит целостность"' : ''}>Удалить</button></td></tr>`;
      }).join('');
      this.el.names.innerHTML = this.kb.skills.map((s) => `<option value="${escapeHtml(s.name)}">`).join('');
      this.refreshDraft();
    }

    refreshDraft() {
      const { name, aliases } = this.formValues();
      const issues = new KnowledgeAnalyzer(this.kb).analyzeSkill(name, aliases);
      let impact = '';
      if (name && !hasErrors(issues)) {
        const changes = compareOutcomes(this.kb, this.kb.clone().upsertSkill(name, aliases), testProfiles(this.editor.context));
        if (changes.length) issues.push({ level: 'warning', message: 'Изменение справочника меняет результаты подбора, см. ниже.' });
        impact = `<li><span class="badge b-info">влияние</span> ${changes.length ? `Изменятся результаты:${changesHtml(changes)}` : 'Результаты тестовых пользователей не изменятся.'}</li>`;
      }
      this.el.issues.innerHTML = name ? issuesHtml(issues) + impact : '';
      this.el.save.disabled = !name || hasErrors(issues);
      this.el.save.textContent = this.kb.skillByName(name) ? 'Сохранить синонимы' : 'Добавить навык';
    }

    async save() {
      const { name, aliases } = this.formValues();
      if (!name || hasErrors(new KnowledgeAnalyzer(this.kb).analyzeSkill(name, aliases))) return;
      const exists = Boolean(this.kb.skillByName(name));
      if (!await this.editor.commit(exists ? `Изменены синонимы навыка ${name}` : `Добавлен навык ${name}`, (kb) => kb.upsertSkill(name, aliases))) return;
      this.fillForm('', '');
    }

    remove(name) {
      if (this.kb.skillUsage(name).length || !window.confirm(`Удалить навык ${name}?`)) return;
      this.editor.commit(`Удалён навык ${name}`, (kb) => kb.removeSkill(name));
    }
  }

  // =====================================================================
  // Проверка всей базы
  // =====================================================================
  class AuditPanel {
    constructor(editor) {
      this.editor = editor;
      this.el = { output: qs('#a-out'), kpi: qs('#kb-kpi') };
    }

    refresh() {
      const kb = this.editor.kb;
      const analyzer = new KnowledgeAnalyzer(kb);
      const findings = analyzer.audit();
      const count = (level) => findings.filter((f) => f.level === level).length;
      const unused = analyzer.unusedRules(kb.testUsers);
      const coverage = kb.rules.length ? Math.round((100 * (kb.rules.length - unused.length)) / kb.rules.length) : 0;
      const tile = (value, label) => `<div><b>${value}</b>${label}</div>`;

      this.el.kpi.innerHTML = tile(kb.rules.length, 'правил ЕСЛИ → ТО') + tile(kb.comparisons.length, 'поправок к баллу')
        + tile(kb.skills.length, 'навыков в справочнике') + tile(count('error'), 'ошибок') + tile(count('warning'), 'замечаний');

      const table = findings.length
        ? `<div class="scroll"><table><tr><th>Правило</th><th>Уровень</th><th>Замечание</th></tr>${findings.map((f) => `<tr><td><b>${f.ref}</b></td><td>${CM.ui.issueBadge(f.level)}</td><td>${escapeHtml(f.message)}</td></tr>`).join('')}</table></div>`
        : '<div class="alert ok">Ошибок и противоречий в базе знаний не найдено.</div>';
      const unusedNote = unused.length
        ? `<div class="alert info">Не сработали ни для одного тестового пользователя: ${unused.map((r) => `K${r.rul_id}`).join(', ')}. Это не ошибка, но такие правила стоит проверить на дополнительных примерах.</div>`
        : '';
      this.el.output.innerHTML = `<div class="kpi">${tile(count('error'), 'ошибок')}${tile(count('warning'), 'замечаний')}${tile(count('info'), 'справок')}${tile(`${coverage}%`, 'правил срабатывает на тестовых данных')}</div>${table}${unusedNote}`;
    }
  }

  // =====================================================================
  // Экспорт и журнал изменений
  // =====================================================================
  class ExportPanel {
    constructor(editor) {
      this.editor = editor;
      this.root = qs('#sub-export');
      this.el = { sql: qs('#x-sql'), log: qs('#x-log') };
    }

    init() {
      onAction(this.root, {
        'download-sql': () => download('knowledge_base_backup.sql', CM.exporters.knowledgeBaseSql(this.editor.kb), 'text/plain;charset=utf-8')
      });
      this.refresh();
    }

    refresh() {
      const { store } = this.editor.context;
      this.el.sql.textContent = CM.exporters.knowledgeBaseSql(this.editor.kb);
      this.el.log.innerHTML = store.log.length
        ? `<ol>${store.log.map((entry) => `<li>${escapeHtml(entry.time)}: ${escapeHtml(entry.text)}</li>`).join('')}</ol>`
        : '<p class="muted">Изменений пока не было.</p>';
    }
  }

  // =====================================================================
  // Страница редактора
  // =====================================================================
  class EditorPage {
    constructor(root, context) {
      this.root = root;
      this.context = context;
      this.started = false;
      this.el = {
        app: qs('#editor-app', root), login: qs('#login-card', root), loginForm: qs('#login-form', root),
        password: qs('#login-password', root), loginMessage: qs('#login-msg', root),
        load: qs('#editor-load', root), message: qs('#kb-msg', root), undo: qs('#kb-undo', root)
      };
      this.panels = {
        rules: new RulesPanel(this),
        cmp: new ComparisonsPanel(this),
        skills: new SkillsPanel(this),
        audit: new AuditPanel(this),
        export: new ExportPanel(this)
      };
    }

    get kb() {
      return this.context.store.current;
    }

    async init() {
      this.el.loginForm.addEventListener('submit', (event) => { event.preventDefault(); this.login(); });
      try {
        const session = await this.context.api.session();
        if (session.editor) await this.start();
        else this.el.login.hidden = false;
      } catch (error) {
        this.el.load.innerHTML = errorHtml(error);
      }
    }

    async login() {
      this.el.loginMessage.innerHTML = '';
      try {
        await this.context.api.login(this.el.password.value);
        this.el.password.value = '';
        await this.start();
      } catch (error) {
        this.el.loginMessage.innerHTML = errorHtml(error);
      }
    }

    /** Загружает базу знаний и показывает редактор (один раз после входа). */
    async start() {
      await this.context.store.load();
      this.el.login.hidden = true;
      this.el.app.hidden = false;
      if (this.started) { this.refresh(); return; }
      this.started = true;

      onAction(this.root, {
        subtab: (button) => this.showPanel(button.dataset.target),
        undo: () => this.run(() => this.context.store.undo()),
        reset: () => {
          if (window.confirm('Вернуть исходную базу знаний? Отменить можно кнопкой «Отменить последнее изменение».')) this.run(() => this.context.store.reset());
        },
        logout: () => this.logout()
      });
      this.panels.rules.init();
      this.panels.cmp.init();
      this.panels.skills.init();
      this.panels.export.init();
      this.context.store.subscribe(() => this.refresh());
      this.refresh();
    }

    async logout() {
      await this.context.api.logout().catch(() => {});
      this.el.app.hidden = true;
      this.el.login.hidden = false;
    }

    /**
     * Выполняет операцию с сервером и показывает ошибку, если она произошла.
     * @returns {Promise<boolean>} успешно ли выполнена операция
     */
    async run(operation) {
      this.el.message.innerHTML = '';
      try {
        await operation();
        return true;
      } catch (error) {
        if (error.status === 401) await this.logout();
        this.el.message.innerHTML = errorHtml(error);
        this.el.message.scrollIntoView({ block: 'nearest' });
        return false;
      }
    }

    commit(description, mutate) {
      return this.run(() => this.context.store.commit(description, mutate));
    }

    showPanel(name) {
      qsa('[data-action="subtab"]', this.root).forEach((tab) => tab.setAttribute('aria-selected', String(tab.dataset.target === name)));
      qsa('[data-subpane]', this.root).forEach((pane) => { pane.hidden = pane.dataset.subpane !== name; });
    }

    /** Перерисовка после любого изменения базы знаний. */
    refresh() {
      this.panels.rules.refresh();
      this.panels.cmp.refresh();
      this.panels.skills.refresh();
      this.panels.audit.refresh();
      this.panels.export.refresh();
      this.el.undo.disabled = !this.context.store.canUndo;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    new EditorPage(document.getElementById('page'), CM.ui.createContext()).init();
  });
})(globalThis.CareerMatch);

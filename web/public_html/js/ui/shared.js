/**
 * Общие элементы интерфейса: работа с DOM, отрисовка замечаний и статусов,
 * общий контекст приложения (хранилище, база знаний, журнал).
 */
(function (CM) {
  'use strict';

  const { escapeHtml } = CM.utils;

  const qs = (selector, root = document) => root.querySelector(selector);
  const qsa = (selector, root = document) => [...root.querySelectorAll(selector)];

  /**
   * Делегирование событий: один обработчик на контейнер вместо обработчика
   * на каждый перерисованный элемент. Действие задаётся атрибутом data-action.
   */
  function onAction(root, handlers, eventType = 'click') {
    root.addEventListener(eventType, (event) => {
      const target = event.target.closest('[data-action]');
      if (!target || !root.contains(target)) return;
      const handler = handlers[target.dataset.action];
      if (handler) handler(target, event);
    });
  }

  const ISSUE_BADGES = {
    error: ['b-bad', 'ошибка'],
    warning: ['b-warn', 'внимание'],
    info: ['b-info', 'справка']
  };
  const LEVEL_ORDER = { error: 0, warning: 1, info: 2 };

  function issueBadge(level) {
    const [css, label] = ISSUE_BADGES[level];
    return `<span class="badge ${css}">${label}</span>`;
  }

  function issuesHtml(issues) {
    if (!issues.length) return '<li><span class="badge b-ok">ок</span> Ошибок и противоречий не найдено.</li>';
    return [...issues]
      .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])
      .map((i) => `<li>${issueBadge(i.level)} ${escapeHtml(i.message)}</li>`)
      .join('');
  }

  const hasErrors = (issues) => issues.some((i) => i.level === 'error');
  const hasWarnings = (issues) => issues.some((i) => i.level === 'warning');

  /** Список изменений результатов «было -> стало». */
  function changesHtml(changes) {
    const { formatNumber } = CM.utils;
    return `<ul>${changes.map((c) => `<li><b>${escapeHtml(c.who)}</b>, ${escapeHtml(c.title)}: `
      + `${escapeHtml(c.before.status)} (${formatNumber(c.before.score)}) → `
      + `<span class="${c.improved ? 'diff-up' : 'diff-down'}">${escapeHtml(c.after.status)} (${formatNumber(c.after.score)})</span></li>`).join('')}</ul>`;
  }

  const STATUS_STYLE = {
    ranked: { badge: 'b-ok', color: '#15803d' },
    filtered: { badge: 'b-bad', color: '#b91c1c' },
    unmatched: { badge: 'b-no', color: '#64748b' }
  };

  /** Запись правила на естественном языке: «ЕСЛИ … ТО …». */
  function ruleText(kb, rule) {
    const { tryParse, describeAtom, parseConclusion } = CM.conditions;
    const atoms = tryParse(rule.condition);
    const { kind, target } = parseConclusion(rule.conclusion);
    const action = kind === 'exclude' ? 'исключить' : 'рекомендовать';
    if (!atoms) return `ЕСЛИ (условие не разобрано) ТО ${action} ${target}`;
    return `ЕСЛИ ${atoms.map((a) => describeAtom(a, (code) => kb.educationLabel(code))).join(' И ')} ТО ${action} ${target}`;
  }

  /** Общий контекст страниц: клиент сервера, хранилище браузера и база знаний. */
  function createContext() {
    const api = new CM.api.ApiClient('api.php');
    const storage = new CM.storage.SafeStorage('career-match');
    const store = new CM.storage.KnowledgeBaseStore(api, storage);
    store.watchOtherTabs();
    return { api, storage, store };
  }

  /** Сообщение об ошибке сервера, со списком ошибок проверки, если они есть. */
  function errorHtml(error) {
    const details = error.details?.length ? `<ul class="tight">${error.details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>` : '';
    return `<div class="alert err">${escapeHtml(error.message || 'Неизвестная ошибка')}${details}</div>`;
  }

  /** Профили для оценки влияния: тестовые пользователи из базы данных и последняя анкета. */
  function testProfiles(context) {
    const profiles = [...context.store.current.testUsers];
    const last = context.storage.read('lastProfile');
    if (last?.skills) profiles.push({ ...last, usr_id: 0, email: 'анкета со страницы подбора' });
    return profiles;
  }

  function download(fileName, text, mimeType) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: mimeType }));
    link.download = fileName;
    document.body.append(link);
    link.click();
    setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 500);
  }

  CM.ui = Object.freeze({
    qs, qsa, onAction, issueBadge, issuesHtml, hasErrors, hasWarnings, changesHtml,
    STATUS_STYLE, ruleText, createContext, errorHtml, testProfiles, download
  });
})(globalThis.CareerMatch);

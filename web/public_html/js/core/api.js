/**
 * Обмен данными с сервером (api.php). Все запросы и ответы в формате JSON.
 * Ошибка сервера превращается в исключение ApiError с кодом ответа и текстом.
 */
(function (CM) {
  'use strict';

  class ApiError extends Error {
    constructor(status, message, details = []) {
      super(message);
      this.name = 'ApiError';
      this.status = status;   // 401 нужен вход, 409 база изменилась, 422 данные не прошли проверку
      this.details = details; // список ошибок проверки на сервере
    }
  }

  class ApiClient {
    constructor(endpoint = 'api.php') {
      this.endpoint = endpoint;
      this.csrf = null; // токен выдаётся после входа эксперта
    }

    async request(action, { method = 'GET', body } = {}) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (this.csrf) headers['X-CSRF-Token'] = this.csrf;

      let response;
      try {
        response = await fetch(`${this.endpoint}?action=${encodeURIComponent(action)}`, {
          method,
          headers,
          credentials: 'same-origin',
          body: body === undefined ? undefined : JSON.stringify(body)
        });
      } catch {
        throw new ApiError(0, 'Нет связи с сервером. Проверьте интернет и обновите страницу.');
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new ApiError(response.status, data.error || `Ошибка сервера (${response.status})`, data.details || []);
      return data;
    }

    // ---------- база знаний ----------
    knowledge() {
      return this.request('knowledge');
    }

    saveKnowledge(baseRevision, snapshot) {
      return this.request('knowledge', { method: 'POST', body: { baseRevision, snapshot } });
    }

    resetKnowledge(baseRevision) {
      return this.request('reset', { method: 'POST', body: { baseRevision } });
    }

    // ---------- вход эксперта ----------
    async session() {
      return this.remember(await this.request('session'));
    }

    async login(password) {
      return this.remember(await this.request('login', { method: 'POST', body: { password } }));
    }

    async logout() {
      return this.remember(await this.request('logout', { method: 'POST', body: {} }));
    }

    remember(session) {
      this.csrf = session.csrf;
      return session;
    }

    // ---------- журнал подборов ----------
    saveRecommendations(userId, rows) {
      return this.request('recommendations', {
        method: 'POST',
        body: {
          usr_id: userId,
          rows: rows.map((row) => ({ prof_id: row.profId, score: row.score, matched: row.matched, filtered: row.filtered, rank_pos: row.rank }))
        }
      });
    }

    journal() {
      return this.request('journal');
    }
  }

  CM.api = Object.freeze({ ApiClient, ApiError });
})(globalThis.CareerMatch);

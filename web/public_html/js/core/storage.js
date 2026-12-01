/**
 * Состояние приложения.
 *   KnowledgeBaseStore - текущая база знаний из MySQL, сохранение изменений
 *                        эксперта на сервер, отмена и журнал изменений;
 *   SafeStorage        - хранилище браузера для мелочей: стек отмены,
 *                        журнал изменений, последняя анкета.
 */
(function (CM) {
  'use strict';

  const { nowLabel } = CM.utils;
  const MAX_UNDO = 40;
  const MAX_LOG = 200;

  /** Хранилище браузера, которое не ломает приложение, если оно недоступно. */
  class SafeStorage {
    constructor(namespace) {
      this.prefix = `${namespace}:`;
      this.memory = new Map();
    }

    read(key, fallback = null) {
      try {
        const raw = globalThis.localStorage?.getItem(this.prefix + key);
        return raw ? JSON.parse(raw) : (this.memory.get(key) ?? fallback);
      } catch {
        return this.memory.get(key) ?? fallback;
      }
    }

    write(key, value) {
      this.memory.set(key, value);
      try {
        globalThis.localStorage?.setItem(this.prefix + key, JSON.stringify(value));
      } catch {
        /* хранилище недоступно: остаётся копия в памяти */
      }
    }

    keyOf(storageKey) {
      return storageKey?.startsWith(this.prefix) ? storageKey.slice(this.prefix.length) : null;
    }
  }

  /**
   * База знаний из MySQL и её изменение экспертом.
   * Изменение готовится на копии базы, отправляется на сервер и становится
   * текущим только после того, как сервер его проверил и записал.
   */
  class KnowledgeBaseStore {
    constructor(api, storage) {
      this.api = api;
      this.storage = storage;
      this.kb = null;
      this.revision = null;
      this.listeners = new Set();
      this.undoStack = storage.read('undo', []);
      this.log = storage.read('log', []);
    }

    get current() {
      return this.kb;
    }

    get canUndo() {
      return this.undoStack.length > 0;
    }

    async load() {
      this.accept(await this.api.knowledge());
      return this.kb;
    }

    /** Ответ сервера становится текущей базой знаний. */
    accept(payload) {
      this.kb = CM.KnowledgeBase.fromServer(payload);
      this.revision = payload.revision;
    }

    notify() {
      this.listeners.forEach((listener) => listener(this.kb));
    }

    /**
     * Применяет изменение и сохраняет его в базе данных.
     * При ошибке (409, 422, нет связи) текущая база не меняется,
     * исключение передаётся странице, чтобы показать сообщение.
     */
    async commit(description, mutate) {
      const before = this.kb.toSnapshot();
      const draft = this.kb.clone();
      mutate(draft);
      await this.save(this.api.saveKnowledge(this.revision, draft.toSnapshot()));
      this.pushUndo(description, before);
    }

    async undo() {
      const last = this.undoStack.at(-1);
      if (!last) return;
      await this.save(this.api.saveKnowledge(this.revision, last.before));
      this.undoStack = this.undoStack.slice(0, -1);
      this.record(`Отменено: ${last.description}`);
    }

    async reset() {
      const before = this.kb.toSnapshot();
      await this.save(this.api.resetKnowledge(this.revision));
      this.pushUndo('Восстановлена исходная база знаний', before);
    }

    async save(request) {
      try {
        this.accept(await request);
      } catch (error) {
        if (error.status === 409) {
          await this.load(); // база изменилась на сервере: показываем актуальную
          this.notify();
        }
        throw error;
      }
      this.storage.write('revision', this.revision); // сигнал другим вкладкам
    }

    pushUndo(description, before) {
      this.undoStack = [...this.undoStack, { description, before }].slice(-MAX_UNDO);
      this.record(description);
    }

    record(text) {
      this.log = [...this.log, { time: nowLabel(), text }].slice(-MAX_LOG);
      this.storage.write('undo', this.undoStack);
      this.storage.write('log', this.log);
      this.notify();
    }

    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    /** Если база изменена в другой вкладке, эта вкладка перечитывает её с сервера. */
    watchOtherTabs() {
      globalThis.addEventListener?.('storage', (event) => {
        if (this.storage.keyOf(event.key) !== 'revision') return;
        this.undoStack = this.storage.read('undo', []);
        this.log = this.storage.read('log', []);
        this.load().then(() => this.notify()).catch(() => { /* покажется при следующем действии */ });
      });
    }
  }

  CM.storage = Object.freeze({ SafeStorage, KnowledgeBaseStore });
})(globalThis.CareerMatch);

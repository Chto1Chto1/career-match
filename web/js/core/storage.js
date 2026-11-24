/**
 * Хранение состояния в браузере: изменённая экспертом база знаний,
 * стек отмены, журнал изменений, журнал подборов и последняя анкета.
 * Хранилище может быть недоступно (приватный режим), поэтому все
 * обращения защищены, а приложение продолжает работать в памяти.
 */
(function (CM) {
  'use strict';

  const { nowLabel } = CM.utils;
  const MAX_UNDO = 40;
  const MAX_LOG = 200;
  const MAX_JOURNAL = 50;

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
   * Сеанс редактирования базы знаний: текущая база, отмена и журнал.
   * Каждое изменение проходит через commit(), поэтому оно всегда
   * сохраняется, попадает в журнал и может быть отменено.
   */
  class KnowledgeBaseStore {
    constructor(storage, data) {
      this.storage = storage;
      this.data = data;
      this.listeners = new Set();
      this.reload();
    }

    reload() {
      this.kb = CM.KnowledgeBase.fromSnapshot(this.data, this.storage.read('kb'));
      this.undoStack = this.storage.read('undo', []);
      this.log = this.storage.read('log', []);
    }

    get current() {
      return this.kb;
    }

    get canUndo() {
      return this.undoStack.length > 0;
    }

    /** Применяет изменение к копии базы и делает её текущей. */
    commit(description, mutate) {
      const before = this.kb.toSnapshot();
      const next = this.kb.clone();
      mutate(next);
      this.kb = next;
      this.undoStack = [...this.undoStack, { description, before }].slice(-MAX_UNDO);
      this.appendLog(description);
      this.persist();
    }

    undo() {
      const last = this.undoStack.at(-1);
      if (!last) return;
      this.undoStack = this.undoStack.slice(0, -1);
      this.kb = CM.KnowledgeBase.fromSnapshot(this.data, last.before);
      this.appendLog(`Отменено: ${last.description}`);
      this.persist();
    }

    reset() {
      this.commit('Восстановлена исходная база знаний', (kb) => {
        const original = CM.KnowledgeBase.fromData(this.data);
        kb.skills = original.skills;
        kb.comparisons = original.comparisons;
        kb.rules = original.rules;
        kb.skillIndex = null;
      });
    }

    appendLog(text) {
      this.log = [...this.log, { time: nowLabel(), text }].slice(-MAX_LOG);
    }

    persist() {
      this.storage.write('kb', this.kb.toSnapshot());
      this.storage.write('undo', this.undoStack);
      this.storage.write('log', this.log);
      this.listeners.forEach((listener) => listener(this.kb));
    }

    subscribe(listener) {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    }

    /** Изменение базы в другой вкладке (например, в редакторе) обновляет эту. */
    watchOtherTabs() {
      globalThis.addEventListener?.('storage', (event) => {
        if (this.storage.keyOf(event.key) !== 'kb') return;
        this.reload();
        this.listeners.forEach((listener) => listener(this.kb));
      });
    }
  }

  /** Журнал подборов: соответствует таблице RECOMMENDATIONS. */
  class RecommendationJournal {
    constructor(storage) {
      this.storage = storage;
    }

    entries() {
      return this.storage.read('journal', []);
    }

    add(entry) {
      this.storage.write('journal', [...this.entries(), { time: nowLabel(), ...entry }].slice(-MAX_JOURNAL));
    }

    clear() {
      this.storage.write('journal', []);
    }
  }

  CM.storage = Object.freeze({ SafeStorage, KnowledgeBaseStore, RecommendationJournal });
})(globalThis.CareerMatch);

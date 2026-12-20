(function (YW) {
  YW.storage = YW.storage || {};

  const { DB_NAME, DB_VERSION, DB_STORE, DB_KEY, STORAGE_KEY, SAVE_FAILURE_MESSAGE } = YW.config;

  let lastRevision = 0;
  let fileUsesIndexedDB = false;
  let writeQueue = Promise.resolve();

  let reportFailure = message => console.error(message);
  function setFailureHandler(handler) {
    reportFailure = handler;
  }

  function isFileProtocol() {
    return window.location.protocol === 'file:';
  }

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(DB_STORE)) {
          request.result.createObjectStore(DB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function writeIndexedDBState(data) {
    try {
      const db = await openDB();
      const tx = db.transaction(DB_STORE, 'readwrite');
      db.close();
      tx.objectStore(DB_STORE).put(data, DB_KEY);
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      return { ok: true, storage: 'indexedDB', error: null };
    } catch (e) {
      return { ok: false, storage: 'indexedDB', error: e };
    }
  }

  function writeLocalStorageState(data) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return { ok: true, storage: 'localStorage', error: null };
    } catch (e) {
      return { ok: false, storage: 'localStorage', error: e };
    }
  }

  async function saveFileProtocolState(data) {
    const localResult = writeLocalStorageState(data);
    const indexedResult = await writeIndexedDBState(data);
    if (!localResult.ok && !indexedResult.ok) return failedWrite(localResult, indexedResult);
    fileUsesIndexedDB = !localResult.ok;
    if (fileUsesIndexedDB) return indexedResult;
    if (!indexedResult.ok) {
      console.warn('file:// IndexedDB 镜像保存失败，已保留 localStorage 数据:', indexedResult.error);
      return localResult;
    }
    return { ok: true, storage: 'localStorage+indexedDB' };
  }

  async function saveDefaultProtocolState(data) {
    const indexedResult = await writeIndexedDBState(data);
    if (indexedResult.ok) return indexedResult;

    console.error('IndexedDB 保存失败，回退到 localStorage:', indexedResult.error);
    const localResult = writeLocalStorageState(data);
    if (localResult.ok) return localResult;

    console.error('localStorage 保存失败:', localResult.error);
    return failedWrite(localResult, indexedResult);
  }

  function failedWrite(local, indexed) {
    return { ok: false, storage: null, errors: [local.error, indexed.error] };
  }

  function saveState(candidate = YW.state.serializeState()) {
    // 复制可变对象，排队期间后续编辑不会改变本次写入内容。
    const data = YW.state.sanitizeStateData(candidate);
    lastRevision = Math.max(Date.now(), lastRevision + 1);
    data._ywRevision = lastRevision;
    const write = () => isFileProtocol() ? saveFileProtocolState(data) : saveDefaultProtocolState(data);
    writeQueue = writeQueue.then(write, write);
    return writeQueue;
  }

  async function saveStateStrict(candidate) {
    const result = await saveState(candidate);
    if (!result || !result.ok) {
      throw new AggregateError(result?.errors || [], SAVE_FAILURE_MESSAGE);
    }
    return result;
  }

  let scheduledSave = null;
  let needsSave = false;
  async function scheduleSave() {
    needsSave = true;
    if (scheduledSave) return scheduledSave;
    scheduledSave = Promise.resolve().then(async () => {
      try {
        while (needsSave) {
          needsSave = false;
          await saveStateStrict();
        }
      } catch (err) {
        needsSave = false;
        console.error(err);
        await reportFailure(SAVE_FAILURE_MESSAGE);
      } finally {
        scheduledSave = null;
      }
    });
    return scheduledSave;
  }

  function getStoredStateWeight(data) {
    return ['people', 'groups', 'categories', 'items'].reduce((total, key) => {
      return total + (Array.isArray(data?.[key]) ? data[key].length : 0);
    }, 0);
  }

  // 已清洗的快照只有普通对象、数组和原始值。直接比较避免同时构造两份含图片的 JSON。
  function sameData(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (Array.isArray(a)) {
      return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameData(v, b[i]));
    }
    if (Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length &&
      keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameData(a[key], b[key]));
  }

  function createStoredStateSnapshot(source, data) {
    const validation = YW.state.validateImportedState(data);
    if (!validation.ok) return { source, ok: false, message: validation.message };
    return {
      source,
      ok: true,
      data: validation.data,
      weight: getStoredStateWeight(validation.data),
      revision: Number.isSafeInteger(data._ywRevision) && data._ywRevision > 0 ? data._ywRevision : 0,
    };
  }

  function chooseLoadSource(indexedDBSnapshot, localStorageSnapshot) {
    const indexed = indexedDBSnapshot?.ok ? indexedDBSnapshot : null;
    const local = localStorageSnapshot?.ok ? localStorageSnapshot : null;
    // 已明确保存的空状态也应优先于旧副本，避免删除后数据复活。
    if (local && local.revision > (indexed?.revision ?? 0)) {
      return { snapshot: local, shouldMigrateLocal: true, shouldRemoveLocal: true, conflict: null };
    }
    if (indexed && (indexed.weight > 0 || indexed.revision > 0)) {
      if (local && !sameData(local.data, indexed.data)) {
        return {
          snapshot: indexed,
          shouldMigrateLocal: false,
          shouldRemoveLocal: false,
          conflict: local.weight > 0 ? 'nonEmptyLocalStorage' : 'emptyLocalStorage',
        };
      }
      return { snapshot: indexed, shouldMigrateLocal: false, shouldRemoveLocal: false, conflict: null };
    }
    if (local && local.weight > 0) {
      return { snapshot: local, shouldMigrateLocal: true, shouldRemoveLocal: true, conflict: null };
    }
    if (indexed) {
      return { snapshot: indexed, shouldMigrateLocal: false, shouldRemoveLocal: false, conflict: null };
    }
    return { snapshot: null, shouldMigrateLocal: false, shouldRemoveLocal: false, conflict: null };
  }

  function chooseFileProtocolLoadSource(indexedDBSnapshot, localStorageSnapshot) {
    const indexed = indexedDBSnapshot?.ok ? indexedDBSnapshot : null;
    const local = localStorageSnapshot?.ok ? localStorageSnapshot : null;
    // 大图库可能只写入了 IndexedDB，旧的 localStorage 记录不能遮住新版（包括主动清空）。
    if (indexed && indexed.revision > (local?.revision ?? 0)) {
      return { snapshot: indexed, shouldMirrorLocal: true, conflict: null };
    }
    if (local && (local.weight > 0 || local.revision > 0)) {
      return {
        snapshot: local,
        shouldMirrorLocal: false,
        conflict: indexed && !sameData(indexed.data, local.data)
          ? (indexed.weight > 0 ? 'nonEmptyIndexedDB' : 'emptyIndexedDB')
          : null,
      };
    }
    if (indexed && indexed.weight > 0) {
      return { snapshot: indexed, shouldMirrorLocal: true, conflict: local ? 'emptyLocalStorage' : null };
    }
    if (local) {
      return { snapshot: local, shouldMirrorLocal: false, conflict: null };
    }
    if (indexed) {
      return { snapshot: indexed, shouldMirrorLocal: true, conflict: null };
    }
    return { snapshot: null, shouldMirrorLocal: false, conflict: null };
  }

  async function readIndexedDBSnapshot() {
    try {
      const db = await openDB();
      const tx = db.transaction(DB_STORE, 'readonly');
      db.close();
      const request = tx.objectStore(DB_STORE).get(DB_KEY);
      const data = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      if (!data) return null;
      const snapshot = createStoredStateSnapshot('indexedDB', data);
      if (!snapshot.ok) {
        console.error('IndexedDB 数据格式错误，跳过加载:', snapshot.message);
        return null;
      }
      return snapshot;
    } catch (e) {
      console.error('IndexedDB 加载失败:', e);
      return null;
    }
  }

  function readLocalStorageSnapshot() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const snapshot = createStoredStateSnapshot('localStorage', JSON.parse(raw));
      if (!snapshot.ok) {
        console.error('localStorage 数据格式错误，跳过迁移:', snapshot.message);
        return null;
      }
      return snapshot;
    } catch (e) {
      console.error('localStorage 迁移失败，保留原数据:', e);
      return null;
    }
  }

  async function loadState() {
    const indexedDBSnapshot = await readIndexedDBSnapshot();
    const localStorageSnapshot = readLocalStorageSnapshot();
    lastRevision = Math.max(lastRevision, indexedDBSnapshot?.revision ?? 0, localStorageSnapshot?.revision ?? 0);
    if (isFileProtocol()) {
      const decision = chooseFileProtocolLoadSource(indexedDBSnapshot, localStorageSnapshot);
      if (!decision.snapshot) return false;

      if (decision.conflict === 'nonEmptyIndexedDB') {
        console.warn('file:// 下 localStorage 与 IndexedDB 都存在不同数据，已优先加载 localStorage，并保留 IndexedDB 镜像。');
      } else if (decision.conflict === 'emptyIndexedDB') {
        console.warn('file:// 下 IndexedDB 存在空数据，已忽略并优先加载 localStorage。');
      } else if (decision.conflict === 'emptyLocalStorage') {
        console.warn('file:// 下 localStorage 为空，已加载 IndexedDB。');
      }

      const changed = YW.state.restoreStateFromData(decision.snapshot.data);
      fileUsesIndexedDB = decision.snapshot.source === 'indexedDB';
      if (decision.shouldMirrorLocal && !changed) {
        // 只补齐镜像，避免每次打开大图库都重写数据库并递增版本。
        const mirror = writeLocalStorageState({ ...decision.snapshot.data, _ywRevision: decision.snapshot.revision });
        fileUsesIndexedDB = !mirror.ok;
      } else if (changed) {
        const saved = await saveState();
        if (!saved.ok) await reportFailure('已载入备份，但本机存储空间不足或不可用。请先导出备份。');
      }
      return true;
    }

    const decision = chooseLoadSource(indexedDBSnapshot, localStorageSnapshot);
    if (!decision.snapshot) return false;

    if (decision.conflict === 'nonEmptyLocalStorage') {
      console.warn('IndexedDB 与 localStorage 都存在不同数据，已优先加载 IndexedDB，并保留 localStorage 以便手动恢复。');
    } else if (decision.conflict === 'emptyLocalStorage') {
      console.warn('localStorage 存在空数据，已忽略并优先加载 IndexedDB。');
    }

    const changed = YW.state.restoreStateFromData(decision.snapshot.data);
    if (decision.shouldMigrateLocal) {
      const result = await saveState();
      if (decision.shouldRemoveLocal && result && result.storage === 'indexedDB') {
        try {
          const latest = readLocalStorageSnapshot();
          if (latest?.revision === decision.snapshot.revision && sameData(latest.data, decision.snapshot.data)) {
            localStorage.removeItem(STORAGE_KEY);
          }
        } catch (error) {
          console.warn('迁移完成，保留本地副本', error);
        }
      }
    } else if (changed) {
      await saveStateStrict();
    }
    return true;
  }

  function estimateGalleryBytes() {
    // Base64 图片为 ASCII，直接累计长度，只编码其余元数据。
    let photoBytes = 0;
    const metadata = JSON.stringify(YW.state.serializeState(), (_, value) => {
      if (typeof value !== 'string' || !value.startsWith('data:image/')) return value;
      photoBytes += value.length;
      return '';
    });
    return photoBytes + new Blob([metadata]).size;
  }

  async function describeStorage() {
    if (isFileProtocol()) {
      try {
        const bytes = fileUsesIndexedDB
          ? estimateGalleryBytes()
          : new Blob([localStorage.getItem(STORAGE_KEY) || '']).size;
        if (!bytes) return '已用 0 KB';
        if (bytes < 1024) return '已用不足 1 KB';
        if (bytes < 1048576) return '已用 ' + Math.round(bytes / 1024) + ' KB';
        const mb = bytes / 1048576;
        return '已用 ' + Number(mb.toFixed(2)) + ' MB' +
          (!fileUsesIndexedDB && mb >= 3 ? ' · 建议备份' : '');
      } catch { return '浏览器本地存储不可用，请导出备份。'; }
    }
    try {
      const estimate = await navigator.storage?.estimate();
      if (estimate?.quota && Number.isFinite(estimate.usage)) {
        const percent = Math.ceil(100 * estimate.usage / estimate.quota);
        return '站点已用约 ' + percent + '%' + (percent >= 80 ? ' · 空间不足，请及时导出备份。' : '');
      }
    } catch { /* 部分浏览器不提供容量估算。 */ }
    return '数据保存在此浏览器中，请定期导出备份。';
  }

  Object.assign(YW.storage, {
    setFailureHandler,
    describeStorage,
    openDB,
    saveState,
    saveStateStrict,
    scheduleSave,
    getStoredStateWeight,
    createStoredStateSnapshot,
    chooseLoadSource,
    chooseFileProtocolLoadSource,
    loadState,
  });
})(window.YW);

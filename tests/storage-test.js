// node tests/storage-test.js — no access to a real browser profile or network.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

async function run() {
  const result = {};
  const context = vm.createContext({
    YW: {}, File, Blob, crypto: webcrypto, AbortController, setTimeout, clearTimeout,
    location: { protocol: 'file:' }, matchMedia: () => ({ matches: false }),
    document: { querySelector: () => result },
  });
  context.window = context;
  function load(file) {
    return vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context, { filename: file });
  }
  const html = fs.readFileSync(path.join(__dirname, 'smoke.html'), 'utf8');
  for (const [, file] of html.matchAll(/script src="([^"]+)"/g)) await load(file);
  console.log(result.textContent);
  load('../js/cloud.js');
  const app = context.YW;
  const previous = JSON.stringify(app.state.serializeState());
  const candidate = { people: [{ id: 'new', name: '测试' }], groups: [], categories: [], items: [] };
  let message;
  app.modals = { showModal: async text => { message = text; return true; } };
  app.render = { renderAll() {} };
  let local;
  context.localStorage = {
    setItem() { throw new DOMException('full', 'QuotaExceededError'); },
    getItem: () => local,
    removeItem() { local = null; },
  };
  assert.equal(await app.backup.restoreBackup(candidate), false);
  assert.equal(JSON.stringify(app.state.serializeState()), previous);
  assert.match(message, /空间不足/);
  context.localStorage.setItem = (_, value) => { local = value; };
  assert.equal(await app.backup.restoreBackup(candidate), true);
  assert.equal(JSON.parse(local).people[0].id, 'new');
  assert(!('_ywRevision' in app.state.serializeState()));
  context.location.protocol = 'http:';
  await app.storage.saveStateStrict();
  let indexed = JSON.parse(previous);
  context.indexedDB = {
    open() {
      const request = { result: { close() {}, transaction() {
        const tx = { objectStore: () => ({
          get() {
            const read = { result: indexed };
            queueMicrotask(() => read.onsuccess());
            return read;
          },
          put(data) { indexed = data; queueMicrotask(() => tx.oncomplete()); },
        }) };
        return tx;
      } } };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  await app.storage.loadState();
  assert.equal(indexed.people[0].id, 'new');
  assert.equal(local, null);
  console.log('PASS 配额不足保留原数据、文件镜像失败、回退迁移和版本隔离');
  context.location.protocol = 'file:';
  local = JSON.stringify(indexed);
  const smallRecord = local;
  const writeLocal = context.localStorage.setItem;
  context.localStorage.setItem = (key, value) => {
    if (value.length > 5 * 1024 * 1024) throw new DOMException('full', 'QuotaExceededError');
    writeLocal(key, value);
  };
  const photo = 'data:image/jpeg;base64,' + 'A'.repeat(6 * 1024 * 1024);
  const large = { ...candidate, people: [{ id: 'large', name: '测试', galleryPhotos: [photo] }] };
  // 让快照差异落在图库末尾，检查完全相同和等长但不同的内容。
  const photos = Array.from({ length: 512 }, (_, i) => photo.slice(0, 32768) + i);
  const snapshot = (source, galleryPhotos) => app.storage.createStoredStateSnapshot(source, {
    ...candidate, people: [{ ...candidate.people[0], galleryPhotos }],
  });
  const before = snapshot('indexedDB', photos);
  const copy = snapshot('localStorage', photos);
  const changed = snapshot('localStorage', [...photos.slice(0, -1), photos[0] + '00']);
  const start = performance.now();
  assert.equal(app.storage.chooseLoadSource(before, copy).conflict, null);
  assert.equal(app.storage.chooseLoadSource(before, changed).conflict, 'nonEmptyLocalStorage');
  assert.equal(app.storage.chooseFileProtocolLoadSource(before, changed).conflict, 'nonEmptyIndexedDB');
  console.log('PASS 512 张图片快照比较，耗时 ' + (performance.now() - start).toFixed(2) + ' ms');
  const file = new File([JSON.stringify(large)], 'large.json', { type: 'application/json' });
  assert.equal(await app.backup.importData(file), true);
  assert.equal(local, smallRecord);
  assert.equal(indexed.people[0].id, 'large');
  const revision = indexed._ywRevision;
  app.state.restoreStateFromData(candidate);
  assert.equal(await app.storage.loadState(), true);
  assert.equal(app.state.state.people[0].galleryPhotos[0].length, photo.length);
  assert.equal(indexed._ywRevision, revision);
  assert.equal(await app.storage.describeStorage(), '已用 6 MB');
  let exported;
  context.URL = {
    createObjectURL(blob) { exported = blob; return 'blob:test'; },
    revokeObjectURL(url) { assert.equal(url, 'blob:test'); },
  };
  context.document.createElement = () => ({ click() { assert.match(this.download, /^yw_backup_.*\.json$/); } });
  context.document.body = { appendChild() {}, removeChild() {} };
  app.backup.exportData();
  assert.equal(await exported.text(), JSON.stringify(app.state.serializeState(), null, 2));
  const db = context.indexedDB;
  context.indexedDB = { open() { throw new DOMException('denied', 'SecurityError'); } };
  context.localStorage.setItem = () => { throw new DOMException('denied', 'SecurityError'); };
  assert.equal(await app.backup.restoreBackup(candidate), false);
  assert.match(message, /限制了本地存储/);
  assert.equal(app.state.state.people[0].id, 'large');
  assert.equal(indexed._ywRevision, revision);
  context.indexedDB = db;
  await app.storage.saveStateStrict(app.state.createEmptyState());
  await app.storage.loadState();
  assert.equal(app.state.state.people.length, 0);
  context.localStorage.setItem = writeLocal;
  assert.equal(await app.backup.restoreBackup(candidate), true);
  assert.equal(JSON.parse(local)._ywRevision, indexed._ywRevision);
  context.location.protocol = 'http:';
  console.log('PASS 6 MB 导入、导出、重载、用量、权限失败保护、清空与恢复双写');
  let saved;
  context.fetch = async (url, options) => {
    const body = options.body && JSON.parse(options.body);
    assert(url.startsWith(app.config.SUPABASE_URL));
    if (!url.includes('/auth/')) assert.equal(options.headers.Authorization, 'Bearer mock');
    if (url.endsWith('yw_save')) {
      assert.equal(body.expected_revision, '');
      saved = body.payload;
      return Response.json('revision');
    }
    if (url.endsWith('yw_load')) return Response.json({ revision: 'revision', data: saved });
    if (url.includes('/config?')) return Response.json([]);
    if (url.endsWith('/auth/v1/logout?scope=local')) return new Response(null, { status: 204 });
    assert.equal(url, app.config.SUPABASE_URL + '/auth/v1/token?grant_type=password');
    assert.deepEqual(body, { email: 'demo@example.invalid', password: 'test' });
    return Response.json({ access_token: 'mock', user: { id: 'demo' } });
  };
  const page = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  assert.doesNotMatch(page, /signup|注册账号/);
  assert.match(page, /type="submit">登录/);
  await app.cloud.login('demo@example.invalid', 'test');
  assert.equal(app.cloud.getEmail(), 'demo@example.invalid');
  await app.cloud.upload();
  assert.equal(saved.people[0].id, 'new');
  app.state.restoreStateFromData(JSON.parse(previous));
  await app.cloud.download();
  assert.equal(app.state.state.people[0].id, 'new');
  await app.cloud.logout();
  await assert.rejects(app.cloud.download(), /先登录/);
  console.log('PASS 模拟登录、上传、恢复和退出');
}
run().catch(error => { console.error(error); process.exitCode = 1; });

// node tests/storage-test.js — no access to a real browser profile or network.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

async function run() {
  const result = {};
  const context = vm.createContext({
    YW: {}, File, crypto: webcrypto, AbortController, setTimeout, clearTimeout,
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
  app.modals = { showModal: async () => true };
  app.render = { renderAll() {} };
  let local;
  context.localStorage = {
    setItem() { throw Error('QuotaExceededError'); },
    getItem: () => local,
    removeItem() { local = null; },
  };
  assert.equal(await app.storage.restoreBackup(candidate), false);
  assert.equal(JSON.stringify(app.state.serializeState()), previous);
  context.localStorage.setItem = (_, value) => { local = value; };
  assert.equal(await app.storage.restoreBackup(candidate), true);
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

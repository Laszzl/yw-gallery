// 直接读取生产入口，避免测试页的脚本顺序掩盖缺失依赖。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const context = vm.createContext({ YW: {}, matchMedia: () => ({ matches: false }) });
context.window = context;

function entries(dir, pattern, source) {
  const files = Array.from(read(source).matchAll(pattern), m => m[1]);
  assert.deepEqual(files.slice().sort(), fs.readdirSync(path.join(root, dir))
    .filter(name => name.endsWith('.' + dir)).map(name => dir + '/' + name).sort(), source);
  return files;
}

const scripts = entries('js', /<script src="\.\/(js\/[^"]+)"/g, 'index.html');
assert.match(read('index.html'), /<script src="\.\/app.js"><\/script>\s*<\/body>/);
for (const file of scripts) vm.runInContext(read(file), context, { filename: file });
for (const [module, names] of Object.entries({
  render: ['renderHomeView', 'renderAthleteView', 'renderSettingsView', 'refreshItemCard'],
  backup: ['importData', 'exportData', 'restoreBackup'],
  events: ['initApp'],
})) {
  for (const name of names) assert.equal(typeof context.YW[module][name], 'function', name);
}
const styles = entries('css', /@import "\.\/(css\/[^"]+)"/g, 'styles.css');
for (const file of styles) assert.ok(read(file).includes('{'), file);
assert.equal(read('AGENTS.md'), read('CLAUDE.md'));
console.log('PASS 生产脚本加载、模块接口、样式入口和规范一致性');

// 里程本 · 本地自测
//
// 用法：在 App 目录里执行 `node tests/check.js`（也可以在后面跟一个 index.html 路径）
// 它用假的 DOM / localStorage 把 index.html 里的脚本跑起来，验证几条容易改坏的路径：
//   1. 脚本能完整加载，没有初始化异常
//   2. 填里程能实时出「当日行驶」预览
//   3. 有未保存输入时改日期会拦一下：取消 → 日期回滚、内容还在；确认 → 切过去并清空
//   4. 保存能真正落库，历史页能看到
//   5. 有未保存输入时切标签页会拦一下
//   6. 存储写满时提示「没存住」，而不是假装保存成功
//
// 不需要装任何依赖，Node 18+ 直接跑。这个目录不参与线上运行，可以不上传。
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const file = process.argv[2] || path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(file, 'utf8');
const matched = html.match(/<script>([\s\S]*?)<\/script>/);
if (!matched) {
  console.error('没找到 <script> 块，确认传的是完整的 index.html');
  process.exit(1);
}

let fails = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ✓ ' : '  ✗ ') + name + (detail !== undefined ? '  ' + detail : ''));
  if (!ok) fails++;
}

/* ---------- 假环境 ---------- */
const els = new Map();
function makeEl(id) {
  const el = {
    id: id || '', value: '', textContent: '', innerHTML: '', checked: false, disabled: false,
    style: {}, dataset: {}, parentNode: null, children: [], _h: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      toggle(c, on) { if (on === undefined) on = !this._s.has(c); on ? this._s.add(c) : this._s.delete(c); },
      contains(c) { return this._s.has(c); }
    },
    addEventListener(t, fn) { (this._h[t] = this._h[t] || []).push(fn); },
    removeEventListener() {},
    fire(t, ev) { (this._h[t] || []).forEach(fn => fn.call(this, ev || { target: this })); },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c) { this.appendChild(c); return c; },
    remove() {}, focus() {}, blur() {}, closest() { return null; },
    setAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; },
    querySelector() { return makeEl('sub'); }, querySelectorAll() { return []; },
    getContext() {
      const ctx = { measureText: s => ({ width: String(s == null ? '' : s).length * 12 }), font: '' };
      ['fillRect', 'fillText', 'drawImage', 'save', 'restore', 'scale', 'translate', 'clearRect',
        'beginPath', 'moveTo', 'lineTo', 'stroke', 'arc', 'fill', 'closePath', 'setTransform'].forEach(k => { ctx[k] = () => {}; });
      return ctx;
    },
    toBlob(cb) { cb(null); }, getBoundingClientRect: () => ({ width: 320, height: 200, top: 0, left: 0 })
  };
  el.parentNode = { clientWidth: 320, classList: { add() {}, remove() {}, toggle() {} } };
  return el;
}
function byId(id) {
  if (!els.has(id)) els.set(id, makeEl(id));
  return els.get(id);
}
const tabs = ['record', 'history', 'monthly'].map(name => {
  const t = makeEl('tab-' + name);
  t.dataset.tab = name;
  if (name === 'record') t.classList.add('on');
  return t;
});
const store = {};
let failWrites = false;
const doc = {
  getElementById: byId,
  querySelector: sel => byId(String(sel).replace(/^#/, '')),
  querySelectorAll: sel => (sel === '.tab' ? tabs : []),
  createElement: () => makeEl('created'),
  addEventListener() {}, removeEventListener() {}, readyState: 'complete',
  body: makeEl('body'), head: makeEl('head'), documentElement: makeEl('html')
};
const win = {
  document: doc,
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => {
      if (failWrites) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      store[k] = String(v);
    },
    removeItem: k => { delete store[k]; }
  },
  location: { protocol: 'https:', href: 'https://0923kk.github.io/LCB/', search: '' },
  navigator: {
    standalone: false, userAgent: 'node',
    serviceWorker: {
      register: () => Promise.resolve({ scope: 'https://0923kk.github.io/LCB/' }),
      addEventListener() {}, controller: null
    }
  },
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  Date, Math, JSON, String, Number, Boolean, Array, Object, RegExp, Promise, Map, Set,
  isNaN, parseFloat, parseInt, encodeURIComponent, decodeURIComponent,
  confirm: () => confirmAnswer,
  alert() {}, prompt: () => null,
  File: class File {}, Blob: class Blob {},
  URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener(t, fn) { (this._wh = this._wh || {})[t] = fn; },
  removeEventListener() {},
  scrollTo() {}, requestAnimationFrame: fn => setTimeout(fn, 0)
};
let confirmAnswer = true;
win.window = win;
win.self = win;
vm.createContext(win);

console.log('\n[1] 加载脚本');
try {
  vm.runInContext(matched[1], win, { filename: 'index.html <script>' });
  check('脚本执行无异常', true);
} catch (e) {
  check('脚本执行无异常', false, e.message);
  process.exit(1);
}

const today = new Date();
const todayStr = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');

/* ---------- 2. 输入预览 ---------- */
console.log('\n[2] 输入预览');
byId('rReading').value = '1000';
byId('rReading').fire('input');
byId('pgRecord').fire('input', { target: byId('rReading') });
check('预览不再是占位文案', String(byId('pvL').textContent).indexOf('填上仪表总里程') < 0, byId('pvL').textContent);

/* ---------- 3. 改日期的未保存提醒 ---------- */
console.log('\n[3] 有未保存内容时改日期');
confirmAnswer = false;
byId('rDate').value = '2026-11-05';
byId('pgRecord').fire('change', { target: byId('rDate') });
byId('rDate').fire('change');
check('取消后日期回滚', byId('rDate').value === todayStr, byId('rDate').value);
check('取消后已填内容还在', byId('rReading').value === '1000', byId('rReading').value);

confirmAnswer = true;
byId('rDate').value = '2026-11-05';
byId('rDate').fire('change');
check('确认后切到新日期', byId('rDate').value === '2026-11-05', byId('rDate').value);
check('确认后表单已清空', byId('rReading').value === '', JSON.stringify(byId('rReading').value));

/* ---------- 4. 保存 ---------- */
console.log('\n[4] 保存记录');
byId('rDate').value = todayStr;
byId('rDate').fire('change');
byId('rReading').value = '1234';
byId('rReading').fire('input');
byId('btnSave').fire('click');
const saved = JSON.parse(store['lichengben.records.v1'] || '[]');
check('记录已落库', saved.length === 1 && saved[0].reading === 1234, '条数=' + saved.length + ' reading=' + (saved[0] && saved[0].reading));
check('给出保存提示', String(byId('toast').textContent).indexOf('已保存') >= 0, byId('toast').textContent);

/* ---------- 5. 历史页 ---------- */
console.log('\n[5] 历史页');
tabs[0].fire('click');
tabs[1].fire('click');
check('历史列表渲染出这条日期', String(byId('hList').innerHTML).indexOf(todayStr) >= 0);
check('统计天数正确', String(byId('hCount').textContent).indexOf('共 1 天') >= 0, byId('hCount').textContent);

/* ---------- 6. 切标签页的未保存提醒 ---------- */
console.log('\n[6] 有未保存内容时切标签页');
tabs[0].fire('click');
byId('rReading').value = '1500';
byId('rReading').fire('input');
byId('pgRecord').fire('input', { target: byId('rReading') });
confirmAnswer = false;
tabs[1].fire('click');
check('取消后仍留在记录页', !byId('pgRecord').classList.contains('hidden'));
confirmAnswer = true;

/* ---------- 7. 存储写满 ---------- */
console.log('\n[7] 存储写满');
failWrites = true;
byId('rReading').value = '1300';
byId('rReading').fire('input');
byId('btnSave').fire('click');
check('提示没存住', String(byId('toast').textContent).indexOf('存储写满了') >= 0, byId('toast').textContent);
failWrites = false;

console.log(fails ? '\n有 ' + fails + ' 项没过\n' : '\n全部通过\n');
process.exit(fails ? 1 : 0);
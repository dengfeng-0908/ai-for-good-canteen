// 页面通用小工具：拼元素、提示条、底部弹层（代替浏览器自带的 confirm / prompt）、照片压缩、手指涂黑、可原位改的识别卡片。
import { logo } from './icons.js';

const UI_ICONS = {
  download: '<g class="dl-arr"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/></g><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
};
export function uiIcon(name, size = 15, cls = '') {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ico btn-ico ico-${name}${cls ? ' ' + cls : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${UI_ICONS[name] || ''}</svg>`;
  return t.content.firstElementChild;
}

export function h(tag, attrs = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = (el.className ? el.className + ' ' : '') + v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const $ = (s, r = document) => r.querySelector(s);
// 换掉一个元素的全部内容：数组拍平，空值跳过
export function mount(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter(c => c != null && c !== false).map(c => (c instanceof Node ? c : document.createTextNode(String(c)))));
}

// ---------- 提示条：同一时间只留一条；可带一个操作（比如「撤销」） ----------
let toastEl = null; let toastTimer = null;
export function clearToast() { if (toastEl) toastEl.remove(); toastEl = null; clearTimeout(toastTimer); }
export function toast(msg, bad, { action, onAction, ms } = {}) {
  clearToast();
  const t = h('div.toast', { class: bad ? 'bad' : null, role: 'status' }, h('span', {}, msg),
    action ? h('button', { type: 'button', onclick: () => { clearToast(); onAction(); } }, action) : null);
  document.body.append(t); toastEl = t;
  toastTimer = setTimeout(() => { if (toastEl === t) clearToast(); }, ms || (bad ? 5000 : 2200));
}
// 等服务器超过 0.2 秒，页面顶上出一条细的加载条，让人知道点上了
let busy = 0;
export async function guard(fn, btn) {
  if (btn) btn.disabled = true;
  busy++;
  const t = setTimeout(() => document.documentElement.classList.add('busy'), 200);
  try { return await fn(); } catch (e) { toast(e.message, true); return undefined; } finally {
    if (btn) btn.disabled = false;
    clearTimeout(t);
    if (--busy === 0) document.documentElement.classList.remove('busy');
  }
}

// 示意标识：页面顶部一条细条
// 末尾带「换个身份看看」去 /try：评委只拿到一个网址，从哪一页都能换到别的身份
export function demoBar(text = '示意页面 · 数据全部是编的演示样例') {
  const link = location.pathname === '/try' ? null : [' · ', h('a', { href: '/try' }, '换个身份看看 ›')];
  document.body.prepend(h('div.demo-bar', {}, text, link));
}

// ---------- 底部半屏弹层 ----------
// sheet({ title, body, actions: [{ text, kind, value }] }) → 点了哪个按钮就返回它的 value；点遮罩或「取消」返回 null
// focus: false 时不自动点进第一个输入框（手机上一打开就弹键盘会挡住选项）
export function sheet({ title, text, body, actions, focus = true }) {
  return new Promise(resolve => {
    const close = v => { mask.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = e => { if (e.key === 'Escape') close(null); };
    const mask = h('div.sheet-mask', { onclick: e => { if (e.target === mask) close(null); } },
      h('div.sheet', { role: 'dialog', 'aria-modal': 'true' },
        title ? h('h2', {}, title) : null,
        text ? h('p.muted', {}, text) : null,
        (typeof body === 'function' ? body(close) : body) || null,
        h('div.acts', {}, actions.map(a => h('button.btn', { type: 'button', class: [a.kind, 'block'].filter(Boolean).join(' '), onclick: () => close(typeof a.value === 'function' ? a.value() : a.value) }, a.text)))));
    document.body.append(mask);
    document.addEventListener('keydown', onKey);
    const first = focus && mask.querySelector('input, textarea'); if (first) first.focus();
  });
}
// 长选项的选择框：框里和弹出的列表里每条都分两行（第一行是什么，第二行补充），选中只打勾不放大。
// 手机系统自带的下拉会截断长字、把选中项放大，电脑上弹出的列表比框宽，所以长选项不用 <select>。
// options: [{ value, title, sub, hot }]（hot：系统推荐的，第二行标绿）。返回的元素和 <select> 一样读写 .value
export function picker({ title, options, value = '' }) {
  let cur = String(value ?? '');
  const btn = h('button.picker', { type: 'button', 'aria-haspopup': 'dialog' });
  const two = o => [h('span.t', {}, o.title), o.sub ? h('span.s', { class: o.hot ? 'hot' : '' }, o.sub) : null];
  const render = () => { const o = options.find(x => String(x.value) === cur) || options[0]; mount(btn, h('span.picker-txt', {}, two(o)), h('span.picker-arr', { 'aria-hidden': 'true' }, '▾')); };
  Object.defineProperty(btn, 'value', { get: () => cur, set: v => { cur = String(v ?? ''); render(); } });
  btn.addEventListener('click', async () => {
    const v = await sheet({ title, body: close => h('div.pick-list', { role: 'listbox' }, options.map(o => {
      const on = String(o.value) === cur;
      return h('button.pick-row', { type: 'button', role: 'option', 'aria-selected': on ? 'true' : 'false', class: on ? 'on' : '', onclick: () => close(String(o.value)) },
        h('span.picker-txt', {}, two(o)), on ? h('span.pick-ok', { 'aria-hidden': 'true' }, '✓') : null);
    })), actions: [{ text: '取消', kind: 'secondary', value: null }] });
    if (v != null && v !== cur) { btn.value = v; btn.dispatchEvent(new Event('change')); }
  });
  render();
  return btn;
}
export const confirmSheet = (title, text, okText, kind) => sheet({ title, text, actions: [{ text: okText, kind, value: true }, { text: '取消', kind: 'secondary', value: false }] }).then(Boolean);

// ---------- 页面骨架 ----------
export function topbar({ title, sub, back, right }) {
  return h('header.topbar', {}, h('div.topbar-inner', {},
    back ? (typeof back === 'string' ? h('a.back-btn', { href: back }, '返回') : h('button.back-btn', { type: 'button', onclick: back }, '返回')) : null,
    logo(26),
    h('div.topbar-title', {}, h('h1', {}, title), sub ? h('div.topbar-sub', {}, sub) : null),
    right || null));
}
export function stickyBar(...kids) { return h('div.sticky-bar', {}, h('div.sticky-bar-inner', {}, kids)); }
export function stepsBar(cur, total, text) {
  return h('div.steps', {}, h('span', {}, `第 ${cur} 步 / 共 ${total} 步：`, h('b', {}, text)), h('div.bar', {}, Array.from({ length: total }, (_, i) => h('i', { class: i < cur ? 'on' : '' }))));
}
export function field(label, input, { help, optional, cls } = {}) {
  return h('label.field', { class: cls }, h('span.label', {}, label, optional ? h('span.opt', {}, '（选填）') : null), input, help ? h('span.help', {}, help) : null);
}

// ---------- 照片：先在手机上压缩，长边不超过 1600px，JPEG ----------
export function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('这张图打不开')); };
    img.src = url;
  });
}
export function toCanvas(img, maxSide = 1600) {
  const w = img.naturalWidth || img.width, hgt = img.naturalHeight || img.height;
  const s = Math.min(1, maxSide / Math.max(w, hgt));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(hgt * s);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
export async function compress(file) {
  const c = toCanvas(await loadImage(file));
  return c.toDataURL('image/jpeg', 0.85);
}
// 选一张图：拍照（capture）或从相册选
export function pickFile(onFile, { capture, multiple } = {}) {
  const f = h('input', { type: 'file', accept: 'image/*', style: 'display:none', multiple: multiple || null, ...(capture ? { capture: 'environment' } : {}) });
  f.addEventListener('change', () => { const files = [...f.files]; f.remove(); if (files.length) onFile(multiple ? files : files[0]); });
  document.body.append(f); f.click();
}

// 截图、面单上传前先遮：用手指在图上涂黑，涂好的图才上传
export async function maskEditor(file) {
  const canvas = toCanvas(await loadImage(file));
  canvas.className = 'mask-canvas';
  const ctx = canvas.getContext('2d');
  const history = [];
  let drawing = false; let last = null;
  const pos = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * canvas.width / r.width, y: (e.clientY - r.top) * canvas.height / r.height }; };
  const lw = () => Math.max(18, canvas.width / 22);
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault(); drawing = true; last = pos(e);
    history.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (history.length > 10) history.shift();
    ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(last.x, last.y, lw() / 2, 0, Math.PI * 2); ctx.fill();
  });
  canvas.addEventListener('pointermove', e => {
    if (!drawing) return; e.preventDefault();
    const p = pos(e);
    ctx.strokeStyle = '#111'; ctx.lineWidth = lw(); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke(); last = p;
  });
  const stop = () => { drawing = false; };
  canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointerleave', stop); canvas.addEventListener('pointercancel', stop);
  const undo = () => { const d = history.pop(); if (d) ctx.putImageData(d, 0, 0); };
  return { canvas, undo, dataUrl: () => canvas.toDataURL('image/jpeg', 0.85) };
}

// 复制：按钮上直接显示「已复制」两秒，恢复时保留原有图标子节点
const copySaved = new WeakMap();
export async function copy(text, btn, doneText = '已复制') {
  let ok = true;
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = h('textarea', {}, text); document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
  }
  if (!ok) return toast('复制不了，请长按文字自己复制', true);
  if (btn) {
    if (!copySaved.has(btn)) copySaved.set(btn, [...btn.childNodes]);
    clearTimeout(btn._copyT);
    btn.textContent = '✓ ' + doneText;
    btn._copyT = setTimeout(() => {
      const saved = copySaved.get(btn);
      if (saved) { btn.replaceChildren(...saved); copySaved.delete(btn); }
    }, 2000);
  } else toast(doneText);
}

// ---------- 状态 ----------
const ST = { 在路上: 'transit', 待取: 'pickup', 已取: 'picked', 已清点: 'counted', 核对过: 'done' };
const ST_NAME = {
  center: { 核对过: '已核对' },
  donor: { 待取: '到驿站了', 已取: '志愿者已取', 已清点: '食堂已清点', 核对过: '已核对入库' },
};
export const statusName = (s, who = 'center') => (ST_NAME[who] && ST_NAME[who][s]) || s;
export function statusTag(s, who = 'center') { return h('span.tag', { class: ST[s] || '' }, statusName(s, who)); }
const FLAG = { 待认领: ['unclaimed', '待认领'], 数量对不上: ['mismatch', '对不上'], 有问题: ['issue', '有问题'] };
export function flagTags(flags) { return (flags || []).map(f => h('span.tag', { class: (FLAG[f] || [])[0] || '' }, (FLAG[f] || [])[1] || f)); }
export const qtyText = i => `${i.qty ?? '?'} ${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`.replace(/\s+（/, '（').trim();
export const itemText = i => `${i.name ?? i.item ?? ''} ${qtyText(i)}`;
// 包裹的称呼：快递 + 尾号；没有运单号就不写「尾号 —」
export const pkgName = p => `${p.courier || '快递'}${p.tail ? ' · 尾号 ' + p.tail : ''}`;

// ---------- 识别卡片 ----------
// 读准的收成摘要；没读准、没读到的字段原位展开成橙框；其余点「修改」在原位展开全部字段。每个字段都能改。
export const PKG_FIELDS = [
  ['courier', '快递公司'], ['waybill', '运单号'], ['pickup_code', '取件码'], ['pickup_place', '取件地点'],
  ['arrival_text', '到站时间'], ['dest', '收货的村和食堂'], ['piece', '件数'],
];
const ITEM_FIELDS = [['name', '品名'], ['qty', '数量'], ['unit', '单位'], ['spec', '规格']];
const ITEM_PH = { name: '如 菜籽油', qty: '如 2', unit: '如 桶、袋', spec: '如 5L、10kg' };

// 收货的村和食堂、件数：订单截图上常常本来就没有，空着也不影响登记；模型读出了值又拿不准时才标橙，没读到就不问，想填的在「修改」里填
const OPTIONAL_PKG = new Set(['dest', 'piece']);
export function cardEditor(card, { pkgFields = PKG_FIELDS, withItems = true, big = false } = {}) {
  const unc = new Set((card.uncertain || []).filter(u => {
    const m = u.match(/^packages\.(\d+)\.(\w+)$/);
    return !(m && OPTIONAL_PKG.has(m[2]) && !(card.packages || [])[+m[1]]?.[m[2]]);
  }));
  const state = { packages: (card.packages || []).map(p => ({ ...p })), items: (card.items || []).map(i => ({ ...i })) };
  if (!state.packages.length) state.packages.push({});
  if (state.packages.length === 1) state.items.forEach((it, i) => { if (it.pkg == null && !unc.has(`items.${i}.pkg`)) it.pkg = 0; });
  const warnInputs = [];
  const open = new Set();
  const root = h('div.stack');
  const lbl = Object.fromEntries(pkgFields);
  const bind = (obj, key, inp, after) => inp.addEventListener('input', () => { obj[key] = inp.value.trim() || null; inp.classList.remove('flash'); if (after) after(); });
  const blank = o => !Object.values(o).some(v => v != null && v !== '');

  const warnBox = (obj, key, label, path, after) => {
    const inp = h('input', { value: obj[key] ?? '', placeholder: key === 'unit' ? '请填单位，如 桶、袋' : obj[key] ? '' : '没读到，请填' });
    bind(obj, key, inp, after);
    warnInputs.push(inp);
    return h('label.warn-box', {}, h('span.label', {}, h('span', {}, label), h('span.warn-badge', {}, obj[key] ? '没读准，请核对' : '没读到，请填')), inp);
  };
  const render = () => {
    warnInputs.length = 0;
    const cards = state.packages.map((p, i) => {
      const summary = h('div'); const itemsView = h('div');
      const mine = () => state.items.map((it, j) => [it, j]).filter(([it]) => it.pkg === i);
      const refresh = () => {
        const shown = pkgFields.filter(([k]) => p[k] && !unc.has(`packages.${i}.${k}`) && k !== 'courier' && !(big && k === 'pickup_code'));
        mount(summary,
          big && p.pickup_code && !unc.has(`packages.${i}.pickup_code`) ? h('div.code-big', {}, p.pickup_code) : null,
          shown.length ? h('dl.kv', {}, shown.map(([k, l]) => [h('dt', {}, l.replace(/（.*）/, '')), h('dd', { class: k === 'waybill' || k === 'pickup_code' ? 'mono' : '' }, p[k])])) : null);
        if (withItems) {
          const list = mine();
          mount(itemsView, list.length ? h('div.item-list', {}, list.map(([it]) => h('div.item-row', {},
            h('div', {}, h('b', {}, it.name || '（品名没填）'), it.spec ? h('span.spec', {}, it.spec) : null),
            h('div.q', {}, `× ${it.qty ?? '?'} ${it.unit || ''}`)))) : h('p.small.faint', {}, '这个包裹里的东西还没填，点「修改」加上。'));
        }
      };
      const title = h('div.title', {}, p.courier || `包裹 ${i + 1}`);
      const after = () => { title.textContent = p.courier || `包裹 ${i + 1}`; refresh(); };
      const pkgWarn = pkgFields.filter(([k]) => unc.has(`packages.${i}.${k}`)).map(([k, l]) => warnBox(p, k, l, `packages.${i}.${k}`, after));
      const itemWarn = withItems ? mine().flatMap(([it, j]) => ITEM_FIELDS.filter(([k]) => unc.has(`items.${j}.${k}`)).map(([k, l]) => warnBox(it, k, `${it.name || '物品'} · ${l}`, `items.${j}.${k}`, refresh))) : [];
      const editFields = pkgFields.filter(([k]) => !unc.has(`packages.${i}.${k}`)).map(([k, l]) => {
        const inp = h('input', { value: p[k] ?? '', class: k === 'waybill' || k === 'pickup_code' ? 'mono' : null }); bind(p, k, inp, after);
        return field(l, inp);
      });
      const itemEdits = withItems ? mine().map(([it, j]) => itemEditor(it, j, refresh)) : [];
      const det = h('details.more', { open: open.has(i) || (blank(p) && !pkgWarn.length) ? true : null, ontoggle: () => (det.open ? open.add(i) : open.delete(i)) },
        h('summary', {}, '修改这个包裹'),
        h('div.body', {},
          h('div.edit-grid', {}, editFields),
          withItems ? [h('h3', {}, '里面的东西'), itemEdits,
            h('button.btn.secondary.sm', { type: 'button', onclick: () => { state.items.push({ pkg: i }); open.add(i); render(); } }, '+ 加一样东西')] : null,
          state.packages.length > 1 ? h('div.row.end', {}, h('button.btn.danger.sm', { type: 'button', onclick: () => { state.packages.splice(i, 1); state.items.forEach(it => { if (it.pkg === i) it.pkg = null; else if (it.pkg > i) it.pkg--; }); open.clear(); render(); } }, '删掉这个包裹')) : null));
      refresh();
      return h('section.card.pkg-card', {},
        h('div.card-head', {}, title, state.packages.length > 1 || !p.courier ? h('span.right', {}, h('span.pkg-no', {}, `包裹 ${i + 1}`)) : null),
        summary, pkgWarn, withItems ? itemsView : null, itemWarn, det);
    });
    // 还不知道在哪个包裹里的东西：选一下
    const loose = withItems ? state.items.map((it, j) => [it, j]).filter(([it]) => it.pkg == null) : [];
    mount(root, cards,
      loose.length ? h('section.card.bar-amber', {}, h('h3', {}, '这几样在哪个包裹里？'),
        loose.map(([it, j]) => {
          const sel = h('select', { class: unc.has(`items.${j}.pkg`) ? 'warn' : null }, h('option', { value: '' }, '选一个包裹'),
            state.packages.map((p, k) => h('option', { value: k }, `包裹 ${k + 1}${p.courier ? '（' + p.courier + '）' : ''}`)));
          sel.addEventListener('change', () => { it.pkg = sel.value === '' ? null : +sel.value; render(); });
          return h('div.stack.tight', {}, h('div.item-row', {}, h('b', {}, it.name || '（品名没填）'), h('span.q', {}, `× ${it.qty ?? '?'} ${it.unit || ''}`)), sel);
        })) : null,
      h('div.row', {}, h('button.btn.secondary.sm', { type: 'button', onclick: () => { state.packages.push({}); open.add(state.packages.length - 1); render(); } }, '+ 还有一个包裹')));
  };
  function itemEditor(it, j, refresh) {
    const inputs = ITEM_FIELDS.filter(([k]) => !unc.has(`items.${j}.${k}`)).map(([k, l]) => {
      const inp = h('input', { value: it[k] ?? '', placeholder: ITEM_PH[k], inputmode: k === 'qty' ? 'decimal' : null }); bind(it, k, inp, refresh);
      return field(l, inp, { cls: k === 'name' ? 'full' : null });
    });
    const moveSel = state.packages.length > 1 ? h('select', {}, state.packages.map((p, k) => h('option', { value: k, selected: it.pkg === k ? true : null }, `在包裹 ${k + 1} 里`))) : null;
    if (moveSel) moveSel.addEventListener('change', () => { it.pkg = +moveSel.value; render(); });
    return h('div.item-edit', {}, inputs, moveSel ? h('div.full', {}, moveSel) : null,
      h('div.full.row.end', {}, h('button.btn.danger.sm', { type: 'button', onclick: () => { state.items.splice(j, 1); render(); } }, '删掉这一样')));
  }
  render();
  return {
    el: root, value: () => state,
    uncertainCount: () => warnInputs.length,
    // 还空着的「没读准」字段：返回第一个，页面滚过去闪一下
    firstEmptyWarn: () => warnInputs.find(i => !i.value.trim()) || null,
  };
}

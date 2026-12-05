// 页面通用小工具：拼元素、提示、照片压缩、手动涂抹遮挡、可原位改的识别卡片。
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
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

export function toast(msg, bad) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), bad ? 5000 : 2500);
}
export async function guard(fn, btn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message, true); return undefined; } finally { if (btn) btn.disabled = false; }
}

export function sampleBadge() {
  document.body.append(h('div', { class: 'sample-badge' }, '示意'));
}

// 照片先在手机上压缩：长边不超过 1600px，JPEG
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

// 截图上传前先遮：页面上给捐赠人看一眼，可以自己用手指涂几笔，涂好的图才上传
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

export async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('已复制'); }
  catch {
    const ta = h('textarea', {}, text); document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制'); } catch { toast('复制不了，请长按文字自己复制', true); }
    ta.remove();
  }
}

// 识别卡片：每个字段都能原位改；拿不准、没读到的标黄
export const PKG_FIELDS = [
  ['courier', '快递公司'], ['waybill', '运单号'], ['pickup_code', '取件码'], ['pickup_place', '取件地点'],
  ['arrival_text', '到站时间（截图上写的）'], ['dest', '收货的村和食堂'], ['piece', '件数'],
];
export const ITEM_FIELDS = [['name', '品名'], ['qty', '数量'], ['unit', '单位'], ['spec', '规格']];

export function cardEditor(card, { pkgFields = PKG_FIELDS, withItems = true, big = false } = {}) {
  const unc = new Set(card.uncertain || []);
  const state = { packages: (card.packages || []).map(p => ({ ...p })), items: (card.items || []).map(i => ({ ...i })) };
  if (!state.packages.length) state.packages.push({});
  const root = h('div', { class: 'card-editor' + (big ? ' big' : '') });
  const field = (obj, key, label, path) => {
    const u = unc.has(path);
    const inp = h('input', { value: obj[key] ?? '', class: u ? 'unsure' : '', placeholder: u ? '没读准，请核对' : '' });
    inp.addEventListener('input', () => { obj[key] = inp.value.trim() || null; inp.classList.remove('unsure'); });
    return h('label', { class: 'field' + (u ? ' unsure' : '') }, h('span', {}, label, u ? h('em', {}, ' 待确认') : null), inp);
  };
  const render = () => {
    root.replaceChildren();
    state.packages.forEach((p, i) => {
      root.append(h('fieldset', { class: 'pkg' },
        h('legend', {}, `包裹 ${i + 1}`),
        pkgFields.map(([k, l]) => field(p, k, l, `packages.${i}.${k}`)),
        state.packages.length > 1 ? h('button', { type: 'button', class: 'link', onclick: () => { state.packages.splice(i, 1); render(); } }, '删掉这个包裹') : null));
    });
    root.append(h('button', { type: 'button', class: 'secondary', onclick: () => { state.packages.push({}); render(); } }, '+ 再加一个包裹'));
    if (!withItems) return;
    root.append(h('h3', {}, '买了什么'));
    state.items.forEach((it, i) => {
      const sel = h('select', { class: unc.has(`items.${i}.pkg`) ? 'unsure' : '' },
        h('option', { value: '' }, '不确定在哪个包裹'),
        state.packages.map((p, j) => h('option', { value: j, selected: it.pkg === j ? true : null }, `包裹 ${j + 1}${p.waybill ? '（尾号 ' + String(p.waybill).slice(-4) + '）' : ''}`)));
      sel.addEventListener('change', () => { it.pkg = sel.value === '' ? null : +sel.value; sel.classList.remove('unsure'); });
      root.append(h('fieldset', { class: 'item' },
        h('legend', {}, `物品 ${i + 1}`),
        ITEM_FIELDS.map(([k, l]) => field(it, k, l, `items.${i}.${k}`)),
        state.packages.length > 1 ? h('label', { class: 'field' + (unc.has(`items.${i}.pkg`) ? ' unsure' : '') }, h('span', {}, '在哪个包裹里'), sel) : null,
        h('button', { type: 'button', class: 'link', onclick: () => { state.items.splice(i, 1); render(); } }, '删掉这一项')));
    });
    root.append(h('button', { type: 'button', class: 'secondary', onclick: () => { state.items.push({ pkg: state.packages.length === 1 ? 0 : null }); render(); } }, '+ 再加一项物品'));
  };
  render();
  return { el: root, value: () => state };
}

export function statusChip(s) { return h('span', { class: 'chip st-' + s }, s); }
export function flagChips(flags) { return (flags || []).map(f => h('span', { class: 'chip flag' }, f)); }

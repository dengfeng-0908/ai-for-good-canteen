// 志愿者：专属链接，不用密码。字大，一屏只做一件事。
import { volunteer as api, photoUrl } from './api.js';
import { h, $, mount, toast, guard, sampleBadge, compress, maskEditor, cardEditor } from './ui.js';

const app = $('#app');
sampleBadge();
const UNITS = ['袋', '桶', '枚', '箱', '瓶', '包', '斤', '件', '盒'];
let me = null;

const back = (fn = home, text = '← 回首页') => h('button', { class: 'secondary', onclick: () => guard(fn) }, text);
const show = (...kids) => { mount(app, ...kids); window.scrollTo(0, 0); };
function pickFile(onFile, capture) {
  const f = h('input', { type: 'file', accept: 'image/*', style: 'display:none', ...(capture ? { capture: 'environment' } : {}) });
  f.addEventListener('change', () => { if (f.files[0]) onFile(f.files[0]); f.value = ''; });
  document.body.append(f); f.click(); setTimeout(() => f.remove(), 60000);
}

// 面单上有收件人姓名电话：先涂黑再上传（只存遮过的图）
async function maskLabel(box, file, onUse) {
  const ed = await maskEditor(file);
  mount(box, h('p', { class: 'small' }, '名字、电话用手指涂黑，运单号别涂。'), ed.canvas,
    h('button', { class: 'secondary', onclick: ed.undo }, '撤销一笔'), ' ',
    h('button', { onclick: e => guard(() => onUse(ed.dataUrl()), e.target) }, '用这张'));
}

async function home() {
  me = await api.me();
  show(
    h('h1', {}, `${me.name}，您好`),
    h('p', { class: 'muted' }, me.canteen),
    h('div', { class: 'sample-note' }, '示意：这里的包裹都是编的样例'),
    h('button', { class: 'bigbtn', onclick: () => guard(pickups) }, `要去取的件（${me.toPick}）`),
    h('button', { class: 'bigbtn', onclick: () => guard(trip) }, `这趟带来的（${me.toCount}）`),
    h('button', { class: 'bigbtn secondary', onclick: () => guard(sms) }, '传取件短信截图'),
  );
}

// ---------- 取件 ----------
async function pickups() {
  const r = await api.pickups();
  const list = [];
  for (const g of r.groups) {
    list.push(h('h2', {}, g.place), h('p', { class: g.oldestDays >= 3 ? 'red' : 'muted' }, `${g.items.length} 件，最早一件到了 ${g.oldestDays} 天`));
    for (const p of g.items) {
      list.push(h('div', { class: 'pk' },
        p.pickup_code ? h('div', { class: 'code' }, p.pickup_code) : h('div', { class: 'code tail' }, `凭运单尾号 ${p.tail || '—'}`),
        h('div', {}, `${p.courier || '快递'} · 尾号 ${p.tail || '—'}`, p.days != null ? ` · 到了 ${p.days} 天` : ''),
        p.flags.includes('有问题') ? h('div', { class: 'red' }, p.problem_note || '有问题') : null,
        h('div', { class: 'row' },
          h('button', { onclick: e => guard(async () => {
            if (!confirm(`确认已经取到 ${p.courier || ''} 尾号 ${p.tail || ''}？点了就不能改。`)) return;
            await api.picked(p.id); toast('已取'); await pickups();
          }, e.target) }, '已取'),
          h('button', { class: 'secondary', onclick: e => guard(async () => {
            const note = prompt('驿站说没有？可以写一句（可以不写）') ?? null;
            if (note === null) return;
            await api.notFound(p.id, note); toast('已交给中心跟进'); await pickups();
          }, e.target) }, '没找到'))));
    }
  }
  show(h('h1', {}, '要去取的件'),
    list.length ? list : h('p', { class: 'muted' }, '现在没有要取的件。'),
    h('button', { class: 'bigbtn secondary', onclick: () => guard(extra) }, '加一个单上没有的包裹'),
    back());
}

// ---------- 传取件短信 ----------
async function sms() {
  show(h('h1', {}, '传取件短信截图'),
    h('p', {}, '截一张取件短信的图传上来，系统读出取件码和取件点。'),
    h('button', { class: 'bigbtn', onclick: () => pickFile(f => guard(() => smsMask(f))) }, '选截图'),
    back());
}
async function smsMask(file) {
  const ed = await maskEditor(file);
  const go = h('button', { class: 'bigbtn', onclick: () => guard(async () => {
    const { photoId } = await api.uploadPhoto('sms', ed.dataUrl());
    let card = { packages: [{}], uncertain: [] }; let msg = null;
    if (me.recognizer) { go.textContent = '正在读，大约要十几秒……'; try { card = (await api.recognize(photoId)).card; } catch (e) { msg = e.message; } }
    else msg = '现在不能自动识别，请手动填写';
    smsCard(photoId, card, msg);
  }, go) }, '下一步');
  show(h('h1', {}, '看一眼'), h('p', { class: 'small' }, '有名字、电话的地方用手指涂黑。'), ed.canvas,
    h('button', { class: 'secondary', onclick: ed.undo }, '撤销一笔'), go, back(sms, '← 重新选'));
}
function smsCard(photoId, card, msg) {
  const ed = cardEditor(card, { pkgFields: [['pickup_code', '取件码'], ['pickup_place', '取件地点'], ['courier', '快递公司'], ['waybill', '运单号或尾号（如「尾号6372」）'], ['arrival_text', '到站时间']], withItems: false, big: true });
  show(h('h1', {}, '对一下'), msg ? h('div', { class: 'sample-note' }, msg) : h('p', { class: 'small muted' }, '黄色的是没读准的，请核对。'),
    ed.el,
    h('button', { class: 'bigbtn', onclick: e => guard(async () => {
      const r = await api.addFromSms(photoId, ed.value().packages);
      toast(`记好了 ${r.length} 个包裹`); await pickups();
    }, e.target) }, '确认'),
    back());
}

// ---------- 驿站里单上没有的件 ----------
async function extra() {
  const box = h('div');
  show(h('h1', {}, '加一个单上没有的包裹'), h('p', {}, '拍一下面单。'),
    h('button', { class: 'bigbtn', onclick: () => pickFile(f => guard(() => maskLabel(box, f, async dataUrl => {
      const { photoId } = await api.uploadPhoto('label', dataUrl);
      let card = { packages: [{}], uncertain: [] }; let msg = null;
      if (me.recognizer) { toast('正在读面单……'); try { card = (await api.recognize(photoId)).card; } catch (e) { msg = e.message; } }
      else msg = '现在不能自动识别，请手动填写';
      const ed = cardEditor(card, { pkgFields: [['courier', '快递公司'], ['waybill', '运单号'], ['pickup_place', '在哪个驿站']], withItems: false, big: true });
      show(h('h1', {}, '对一下'), msg ? h('div', { class: 'sample-note' }, msg) : null, ed.el,
        h('button', { class: 'bigbtn', onclick: e => guard(async () => {
          const p = ed.value().packages[0];
          await api.addExtra({ ...p, photoId }); toast('记好了，已取'); await trip();
        }, e.target) }, '确认，已取到'), back(pickups, '← 返回'));
    })), true) }, '拍面单'),
    box,
    back(pickups, '← 返回'));
}

// ---------- 在食堂清点 ----------
async function trip() {
  const r = await api.trip();
  const done = r.packages.filter(p => p.count);
  show(h('h1', {}, '这趟带来的'),
    h('p', { class: 'muted' }, '在食堂和食堂的人一起，一个一个拆、一个一个数。'),
    r.packages.length ? r.packages.map(p => h('div', { class: 'pk' },
      h('div', {}, h('b', {}, `${p.courier || '快递'} 尾号 ${p.tail || '—'}`), p.pickedDays >= 2 ? h('span', { class: 'red' }, `  已取 ${p.pickedDays} 天`) : null),
      p.items.length ? h('div', { class: 'small muted' }, '登记写的：', p.items.map(i => `${i.name || ''} ${i.qty ?? ''}${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`).join('、')) : h('div', { class: 'small muted' }, '没人登记过这个包裹'),
      p.count ? h('div', {}, '✓ 已清点：', p.count.items.map(i => `${i.name} ${i.qty}${i.unit || ''}`).join('、'), h('button', { class: 'link', onclick: () => guard(() => countLabel(p, r.reasons)) }, '  改')) :
        h('button', { onclick: () => guard(() => countLabel(p, r.reasons)) }, '开始清点这个包裹'))) : h('p', { class: 'muted' }, '还没有取到的包裹。'),
    done.length ? h('button', { class: 'bigbtn', onclick: () => guard(() => handoff(r.packages.filter(p => p.count))) }, `清点完了，请食堂的人确认（${done.length} 个）`) : null,
    back());
}

// 第 1 屏：拍面单，读运单号对包裹
async function countLabel(p, reasons) {
  await api.countStart(p.id);
  const st = { labelPhotoId: null, waybillRead: null, goods: [], items: null };
  const info = h('div');
  show(h('h1', {}, `尾号 ${p.tail || '—'}：拍面单`),
    h('p', {}, '先拍一下面单，系统读运单号，看是不是这个包裹。'),
    h('button', { class: 'bigbtn', onclick: () => pickFile(f => guard(() => maskLabel(info, f, async dataUrl => {
      const r = await api.uploadPhoto('label', dataUrl, p.id);
      st.labelPhotoId = r.photoId;
      let read = null;
      if (me.recognizer) { mount(info, h('p', {}, '正在读面单……')); try { read = (await api.recognize(r.photoId)).card.packages[0]?.waybill || null; } catch (e) { toast(e.message, true); } }
      const inp = h('input', { value: read || '', placeholder: '面单上的运单号' });
      const check = () => {
        const v = inp.value.trim(); st.waybillRead = v || null;
        const ok = v && p.waybill && (v === p.waybill || (p.tailOnly && v.slice(-4) === p.tail));
        mount(res, !v ? '' : ok ? h('p', {}, '✓ 运单号对上了') : h('p', { class: 'red' }, `对不上：这个包裹登记的是 ${p.waybill || '（没有运单号）'}。请看一眼是不是拿错了包裹；确实是这个就继续。`));
      };
      const res = h('div'); inp.addEventListener('input', check);
      mount(info, h('img', { src: photoUrl(`/photo/${r.photoId}`), style: 'max-width:100%;max-height:240px' }),
        h('label', { class: 'field' }, h('span', {}, me.recognizer ? '读出的运单号（可以改）' : '现在不能自动识别，请手动填写运单号'), inp), res);
      check();
    })), true) }, '拍面单'),
    info,
    h('button', { class: 'bigbtn', onclick: () => countGoods(p, reasons, st) }, '下一步：拍物资'),
    back(trip, '← 返回'));
}
// 第 2 屏：拍拆开后的物资，至少一张
function countGoods(p, reasons, st) {
  const thumbs = h('div', { class: 'thumbs' }, st.goods.map(id => h('img', { src: photoUrl(`/photo/${id}`) })));
  show(h('h1', {}, `尾号 ${p.tail || '—'}：拍物资`),
    h('p', { class: 'red' }, '拍物资，别拍人脸。'),
    h('button', { class: 'bigbtn', onclick: () => pickFile(f => guard(async () => {
      const r = await api.uploadPhoto('goods', await compress(f), p.id);
      st.goods.push(r.photoId); thumbs.append(h('img', { src: photoUrl(`/photo/${r.photoId}`) }));
    }), true) }, '拍一张'),
    thumbs,
    h('button', { class: 'bigbtn', onclick: () => { if (!st.goods.length) return toast('至少拍一张拆开后的物资', true); countItems(p, reasons, st); } }, '下一步：填实收'),
    h('button', { class: 'secondary', onclick: () => guard(() => countLabel(p, reasons)) }, '← 上一步'));
}
// 第 3 屏：逐项填实收。品名按登记带出来，数量一律空着自己填
function countItems(p, reasons, st) {
  if (!st.items) {
    const names = p.items.length ? p.items : (p.suggestNames || []).map(n => ({ name: n }));
    st.items = (names.length ? names : [{}]).map(i => ({ name: i.name || '', qty: '', unit: '', spec: '', expected: i.qty ?? null, reason: '', reasonNote: '' }));
  }
  const rows = h('div');
  const render = () => {
    mount(rows, ...st.items.map((it, idx) => {
      const name = h('input', { value: it.name, placeholder: '品名' });
      name.addEventListener('input', () => { it.name = name.value.trim(); });
      const qty = h('input', { class: 'qty', type: 'number', inputmode: 'decimal', min: 0, value: it.qty, placeholder: '数' });
      const reasonBox = h('div');
      const renderReason = () => {
        const need = it.expected != null && it.qty !== '' && Number(it.qty) !== Number(it.expected);
        if (!need && !it.reason) { mount(reasonBox, h('button', { class: 'link', onclick: () => { it.reason = ' '; renderReason(); } }, '有破损、临期等情况')); return; }
        const sel = h('select', {}, h('option', { value: '' }, need ? '和登记的不一样，选一个原因' : '选一个情况'), reasons.map(r => h('option', { value: r, selected: it.reason === r ? true : null }, r)));
        sel.addEventListener('change', () => { it.reason = sel.value; renderReason(); });
        const note = h('input', { value: it.reasonNote, placeholder: it.reason === '其他' ? '请写一句说明（必填）' : '说明（可以不写）' });
        note.addEventListener('input', () => { it.reasonNote = note.value.trim(); });
        mount(reasonBox, sel, note);
      };
      qty.addEventListener('input', () => { it.qty = qty.value; renderReason(); });
      const chips = h('div', { class: 'unitchips' }, UNITS.map(u => h('button', { type: 'button', class: it.unit === u ? 'on' : '', onclick: () => { it.unit = u; render(); } }, u)));
      const spec = h('input', { value: it.spec, placeholder: '规格，如 10kg、5L（可以不写）' });
      spec.addEventListener('input', () => { it.spec = spec.value.trim(); });
      renderReason();
      return h('fieldset', { class: 'hand' }, h('legend', {}, `第 ${idx + 1} 项`),
        name, it.expected != null ? h('div', { class: 'small muted' }, `登记写的数量：${it.expected}`) : null,
        h('div', { class: 'row' }, h('span', {}, '实收'), qty, h('span', {}, it.unit || '（点下面选单位）')), chips, spec, reasonBox,
        st.items.length > 1 ? h('button', { class: 'link', onclick: () => { st.items.splice(idx, 1); render(); } }, '删掉这一项') : null);
    }));
  };
  render();
  show(h('h1', {}, `尾号 ${p.tail || '—'}：填实收`),
    h('p', {}, '照实物数，自己填数。'),
    rows,
    h('button', { class: 'secondary', onclick: () => { st.items.push({ name: '', qty: '', unit: '', spec: '', expected: null, reason: '', reasonNote: '' }); render(); } }, '+ 再加一项'),
    h('button', { class: 'bigbtn', onclick: e => guard(async () => {
      const items = st.items.map(i => ({ name: i.name, qty: i.qty, unit: i.unit, spec: i.spec, reason: i.reason.trim(), reasonNote: i.reasonNote }));
      const r = await api.count(p.id, { labelPhotoId: st.labelPhotoId, waybillRead: st.waybillRead, goodsPhotoIds: st.goods, items });
      toast(r.mismatch ? '记好了（有一项和登记的不一样，中心会看）' : '记好了');
      await trip();
    }, e.target) }, '这个包裹填完了'),
    h('button', { class: 'secondary', onclick: () => countGoods(p, reasons, st) }, '← 上一步'));
}
// 拆完一趟：手机递给食堂的人
function handoff(pk) {
  const dissent = {};
  const name = h('input', { placeholder: '您的称呼，比如「厨房某某」' });
  show(h('h1', {}, '请食堂确认'),
    h('p', {}, `这趟一共 ${pk.length} 个包裹：`),
    pk.map(p => {
      const box = h('div');
      return h('div', { class: 'pk' },
        h('div', {}, h('b', {}, `尾号 ${p.tail || '—'}`)),
        h('div', { style: 'font-size:24px' }, p.count.items.map(i => `${i.name} ${i.qty} ${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`).join('、')),
        box,
        h('button', { class: 'link', onclick: () => {
          const t = h('input', { placeholder: '哪里不对，写一句' });
          t.addEventListener('input', () => { dissent[p.id] = t.value.trim(); });
          mount(box, t); t.focus();
        } }, '这个包裹有不同意见'));
    }),
    h('label', { class: 'field' }, h('span', {}, '食堂确认人称呼'), name),
    h('button', { class: 'bigbtn', onclick: e => guard(async () => {
      if (!name.value.trim()) return toast('请写一下称呼', true);
      await api.confirmTrip(name.value.trim(), dissent);
      show(h('h1', {}, '✓ 食堂已确认收到'), h('p', {}, '谢谢！中心核对后，捐赠人那边会看到。'), back());
    }, e.target) }, '确认收到'),
    back(trip, '← 返回'));
}

guard(home);

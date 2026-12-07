// 志愿者：专属链接，不用密码。大字，一页做完一件事；主操作吸底。
// 先数后对：清点页拿不到登记的数量，填完提交时系统再比；对不上才展开原因。
import { volunteer as api, photoUrl } from './api.js';
import { icon } from './icons.js';
import { h, $, mount, toast, clearToast, guard, demoBar, compress, maskEditor, cardEditor, sheet, topbar, stickyBar, stepsBar, field, pickFile, pkgName } from './ui.js';

const app = $('#app');
demoBar('示意页面 · 这里的包裹都是编的演示样例');
const UNITS = ['袋', '桶', '枚', '箱', '瓶', '盒', '包', '斤', '件'];
let me = null;

const show = (...kids) => { flushPick(); clearToast(); mount(app, ...kids); window.scrollTo(0, 0); };
const page = (...kids) => h('main.page', {}, kids, h('p.foot-note', {}, '示意页面 · 数据全部是编的示意样例'));
const goHome = () => guard(home);

// 面单上有收件人姓名电话：先涂黑再上传（只存遮过的图）
async function maskInline(box, file, onUse, useText = '用这张') {
  const ed = await maskEditor(file);
  const use = h('button.btn.sm', { type: 'button', onclick: () => guard(() => onUse(ed.dataUrl()), use) }, useText);
  mount(box, h('p.note.warn', {}, '名字、电话用手指涂黑，运单号别涂。'), h('div.mask-wrap', {}, ed.canvas),
    h('div.toolbar', {}, h('button.btn.secondary.sm', { type: 'button', onclick: ed.undo }, '撤销一笔'), use));
}

// ---------- 首页（照样张 D2）：食堂名、问好、两个大块（该先做的那块实心绿），最底一行「有问题打中心电话」 ----------
// 传取件短信放到「去驿站取件」页里，首页只留两件事
const entry = (cls, ico, t, n, sub, subAlert, onclick) => h('button.big-entry', { type: 'button', class: cls, onclick },
  h('span.be-top', {}, h('span.be-ico', {}, icon(ico, 32)), h('span.t', {}, t), h('span.be-sep', { 'aria-hidden': 'true' }), h('span.n', {}, n)),
  h('span.s', { class: subAlert ? 'alert' : '' }, sub));
async function home() {
  // 两样一起取，少等一轮
  const [m, pu] = await Promise.all([api.me(), api.pickups()]);
  me = m;
  const late = pu.groups.flatMap(g => g.items).filter(p => (p.days ?? 0) >= 3).length;
  const pickFirst = me.toPick > 0;
  show(h('main.page.vol-home', {},
    h('div.vh-place', {}, me.canteen),
    h('h1', {}, `${me.name}，您好`),
    entry(pickFirst ? 'primary' : 'quiet', 'package', '去驿站取件', me.toPick,
      late ? `有 ${late} 件到了 3 天以上，请先取` : me.toPick ? '到驿站报取件码，取一件点一下' : '没有要取的件；收到取件短信点这里传', late, () => guard(pickups)),
    entry(!pickFirst && me.toCount ? 'primary' : me.toCount ? '' : 'quiet', 'clipboard-check', '在食堂清点', me.toCount,
      me.toCount ? '东西带到食堂了，拆开一起数' : '取到的件会出现在这里', false, () => guard(trip)),
    // 中心电话：现在系统里没有记中心电话，只写一句话，不编号码
    h('p.vh-call', {}, '有问题请联系中心'),
    h('p.foot-note', {}, '示意页面 · 数据全部是编的示意样例')));
}

// ---------- 取件：点「取到了」就记下，4 秒内可以撤销 ----------
let pending = null;
function flushPick() { if (!pending) return; clearTimeout(pending.timer); const c = pending.commit; pending = null; c(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPick(); });

async function pickups() {
  const r = await api.pickups();
  const total = r.groups.reduce((n, g) => n + g.items.length, 0);
  const sections = r.groups.map(g => {
    const items = [...g.items].sort((a, b) => a.flags.includes('有问题') - b.flags.includes('有问题'));
    const sec = h('section.stack', {}, h('div.group-head', { class: g.oldestDays >= 3 ? 'late' : '' }, h('span.place', {}, g.place), h('span.cnt', {}, `${g.items.length} 件${g.oldestDays ? ` · 最早到了 ${g.oldestDays} 天` : ' · 今天到的'}`)));
    sec.append(...items.map(p => pickCard(p, sec)));
    return sec;
  });
  show(topbar({ title: '去驿站取件', sub: total ? `${total} 件，按取件点排好了` : null, back: goHome }),
    page(total ? sections : h('div.empty', {}, h('span.empty-ico', {}, icon('soup', 30)), h('span.t', {}, '今天没有要取的件'), '收到新的取件短信，点下面「传取件短信」记下来。'),
      h('button.btn.outline.block', { type: 'button', onclick: () => guard(sms) }, icon('message-square-text', 24), '传取件短信'),
      h('button.btn.outline.block', { type: 'button', onclick: () => guard(extra) }, '＋ 补录单上没有的件')));
}
function pickCard(p, sec) {
  const problem = p.flags.includes('有问题');
  const label = p.pickup_code ? `取件码 ${p.pickup_code}` : pkgName(p);
  const card = h('div.card.pick-card', { class: problem ? 'parked' : p.days >= 3 ? 'bar-red' : '' },
    p.pickup_code ? h('div.code-big', {}, p.pickup_code)
      : h('div.code-alt', {}, `${(p.courier || '快递').replace(/快递|速递$/, '')}${p.tail ? ' · 尾号 ' + p.tail : ' · 没有取件码'}`),
    h('div.muted', {}, [p.courier, p.pickup_code && p.tail ? `尾号 ${p.tail}` : null].filter(Boolean).join(' · '),
      p.days != null ? h('span', { class: p.days >= 3 ? 't-red' : '' }, `${p.courier ? ' · ' : ''}${p.days ? `到了 ${p.days} 天` : '今天到的'}`) : null),
    problem ? [h('div.note.bad', {}, p.problem_note || '已报没找到'),
      h('div.row', {}, h('button.btn.secondary.sm', { type: 'button', onclick: () => picked(p, card, label) }, '后来找到了，取到了'))]
      : h('div.pick-actions', {},
        h('button.btn.lg', { type: 'button', onclick: () => picked(p, card, label) }, '取到了'),
        h('button.btn.secondary.lg', { type: 'button', onclick: () => notFound(p, label) }, '没找到')));
  card.sec = sec;
  return card;
}
function picked(p, card, label) {
  flushPick();
  card.classList.add('gone');
  const commit = async () => {
    try { await api.picked(p.id); } catch (e) { card.classList.remove('gone'); toast(e.message, true); return; }
    card.remove();
    if (!card.sec.querySelector('.pick-card')) card.sec.remove();
  };
  pending = { commit, timer: setTimeout(flushPick, 4000) };
  toast(`已记为取到：${label}`, false, { action: '撤销', ms: 4000, onAction: () => { clearTimeout(pending.timer); pending = null; card.classList.remove('gone'); } });
}
async function notFound(p, label) {
  const ta = h('textarea', { placeholder: '可以写一句（选填）', style: 'min-height:80px' });
  const chips = ['驿站说没看到', '货架上找不到', '柜子打不开'].map(t => h('button.chip-btn', { type: 'button', onclick: e => {
    chips.forEach(c => c.classList.remove('on')); e.currentTarget.classList.add('on'); ta.value = t;
  } }, t));
  const note = await sheet({ title: '没找到这件？', text: `${label}。报给中心跟进，这件先留在单子上。`,
    body: h('div.stack', {}, h('div.chip-row', {}, chips), ta),
    actions: [{ text: '确认没找到', kind: 'danger', value: () => ta.value.trim() }, { text: '取消', kind: 'secondary', value: null }] });
  if (note === null) return;
  await guard(async () => { await api.notFound(p.id, note); await pickups(); toast('已报给中心，这件沉到这组最下面'); });
}

// ---------- 传取件短信 ----------
async function sms() {
  show(topbar({ title: '传取件短信', back: () => guard(pickups) }),
    page(stepsBar(1, 3, '选截图'),
      h('p.lead', {}, '截一张取件短信的图传上来，系统读出取件码和取件点，加进待取清单。'),
      h('button.drop', { type: 'button', onclick: () => pickFile(f => guard(() => smsMask(f))) }, '＋ 选取件短信截图', h('span.sub', {}, '从相册里选'))));
}
async function smsMask(file) {
  const ed = await maskEditor(file);
  const go = h('button.btn', { type: 'button', onclick: () => guard(async () => {
    const { photoId } = await api.uploadPhoto('sms', ed.dataUrl());
    let card = { packages: [{}], uncertain: [] }; let msg = null;
    if (me.recognizer) { go.textContent = '正在读，大约 10 秒……'; try { card = (await api.recognize(photoId)).card; } catch (e) { msg = e.message; } }
    else msg = '现在不能自动识别，请手动填写';
    smsCard(photoId, card, msg);
  }, go) }, '开始识别');
  show(topbar({ title: '传取件短信', back: () => guard(sms) }),
    page(stepsBar(2, 3, '遮住名字电话'), h('p.note.warn', {}, '有名字、电话的地方用手指涂黑；没有就直接点「开始识别」。'),
      h('div.mask-wrap', {}, ed.canvas),
      h('div.toolbar', {}, h('button.btn.secondary.sm', { type: 'button', onclick: ed.undo }, '撤销一笔'), h('button.btn.ghost.sm', { type: 'button', onclick: () => guard(sms) }, '重新选图'))),
    stickyBar(go));
}
function smsCard(photoId, card, msg) {
  const ed = cardEditor(card, { pkgFields: [['pickup_code', '取件码'], ['pickup_place', '取件地点'], ['courier', '快递公司'], ['waybill', '运单号或尾号（可不填）'], ['arrival_text', '到站时间']], withItems: false, big: true });
  const n = ed.uncertainCount();
  show(topbar({ title: '核对取件短信', back: () => guard(sms) }),
    page(stepsBar(3, 3, '核对'),
      msg ? h('div.note.warn', {}, msg) : h('p.lead', {}, n ? `标橙的 ${n} 处没读准，请改一下。` : '看一眼取件码和取件点对不对。'),
      ed.el),
    stickyBar(h('button.btn', { type: 'button', onclick: e => guard(async () => {
      const r = await api.addFromSms(photoId, ed.value().packages);
      await pickups(); toast(`记好了 ${r.length} 个包裹`);
    }, e.currentTarget) }, '确认，加入待取清单')));
}

// ---------- 驿站里单上没有的件 ----------
async function extra() {
  const box = h('div.stack');
  show(topbar({ title: '补录单上没有的件', back: () => guard(pickups) }),
    page(h('p.lead', {}, '驿站里多出一个单上没有的件：拍一下面单，记下来就算取到了。'),
      h('button.drop', { type: 'button', onclick: () => pickFile(f => guard(() => maskInline(box, f, async dataUrl => {
        const { photoId } = await api.uploadPhoto('label', dataUrl);
        let card = { packages: [{}], uncertain: [] }; let msg = null;
        if (me.recognizer) { mount(box, h('p.note.info', {}, '正在读面单，大约 10 秒……')); try { card = (await api.recognize(photoId)).card; } catch (e) { msg = e.message; } }
        else msg = '现在不能自动识别，请手动填写';
        const ed = cardEditor(card, { pkgFields: [['courier', '快递公司'], ['waybill', '运单号'], ['pickup_place', '在哪个驿站']], withItems: false, big: true });
        show(topbar({ title: '核对面单', back: () => guard(extra) }),
          page(msg ? h('div.note.warn', {}, msg) : h('p.lead', {}, '看一眼快递和运单号对不对。'), ed.el),
          stickyBar(h('button.btn', { type: 'button', onclick: e => guard(async () => {
            await api.addExtra({ ...ed.value().packages[0], photoId }); await trip(); toast('记好了，已取到');
          }, e.currentTarget) }, '确认，已取到')));
      })), { capture: true }) }, '📷 拍面单'),
      box));
}

// ---------- 在食堂清点 ----------
const namesOf = p => (p.items.length ? p.items.map(i => i.name) : p.suggestNames || []).filter(Boolean);
const whereFrom = p => `${pkgName(p)}${p.pickup_place ? ` · ${p.pickup_place}` : ''}`;
async function trip() {
  me = me || await api.me();
  const r = await api.trip();
  const all = r.packages; const done = all.filter(p => p.count);
  show(topbar({ title: '在食堂清点', sub: `共 ${all.length} 件 · 挑一个箱子拆开数`, back: goHome }),
    page(all.length ? [
      h('div.stack.tight', {}, h('div.row', {}, h('b', {}, `已清 ${done.length} / 共 ${all.length} 件`)),
        h('div.meter', {}, h('i', { style: `width:${all.length ? done.length / all.length * 100 : 0}%` }))),
      all.map(p => {
        const names = namesOf(p);
        return h('section.card', { class: p.count ? '' : p.pickedDays >= 2 ? 'bar-red' : 'bar-blue' },
          h('div.card-head', {}, h('div.grow', {}, h('div.title', {}, names.join('、') || '没人登记的包裹'), h('div.muted', {}, whereFrom(p))),
            h('span.right', {}, p.count ? h('span.tag.done', {}, '已清点') : h('span.tag.picked', {}, '没清点'))),
          !p.count && p.pickedDays >= 2 ? h('div.t-red', {}, `已取 ${p.pickedDays} 天了，请尽快清点`) : null,
          p.count ? h('div.row', {}, h('div.grow', {}, '实收：', h('b', {}, p.count.items.map(i => `${i.name} ${i.qty} ${i.unit || ''}`).join('、'))),
            h('button.btn.secondary.sm', { type: 'button', onclick: () => guard(() => count(p, r.reasons)) }, '修改'))
            : h('button.btn.block', { type: 'button', onclick: () => guard(() => count(p, r.reasons)) }, '清点这件'));
      })]
      : h('div.empty', {}, h('span.empty-ico', {}, icon('package-open', 30)), h('span.t', {}, '还没有取到的包裹'), '在驿站点了「取到了」的件，会出现在这里。', h('button.btn.secondary', { type: 'button', onclick: () => guard(pickups) }, '去驿站取件'))),
    done.length ? stickyBar(h('button.btn', { type: 'button', onclick: () => handoff(done) },
      done.length === all.length ? `都清点完了，请食堂确认（${done.length} 件）` : `先请食堂确认清完的 ${done.length} 件`)) : null);
}

// 清点一个包裹：拍面单、拍物资、填实收，一页做完
async function count(p, reasons) {
  await api.countStart(p.id);
  const names = namesOf(p);
  const reg = p.items.length ? p.items : names.map(n => ({ name: n }));
  const st = { labelPhotoId: null, waybillRead: null, goods: [],
    items: (reg.length ? reg : [{}]).map(i => ({ name: i.name || '', regUnit: i.unit || '', regSpec: i.spec || '', qty: '', unit: '', spec: '', reason: '', reasonNote: '', need: false, open: false })) };

  // 第 1 步：拍面单，读运单号看是不是这个包裹
  const labelBody = h('div.stack'); const labelNum = h('span.step-num', {}, '1');
  const labelStart = () => mount(labelBody, h('button.drop.sm', { type: 'button', onclick: () => pickFile(f => guard(() => maskInline(labelBody, f, useLabel)), { capture: true }) }, '📷 拍面单'),
    h('p.small.muted', {}, '系统读运单号，看是不是这个包裹。'));
  async function useLabel(dataUrl) {
    const r = await api.uploadPhoto('label', dataUrl, p.id);
    st.labelPhotoId = r.photoId; labelNum.className = 'step-num done'; labelNum.textContent = '✓';
    let read = null;
    if (me.recognizer) { mount(labelBody, h('p.note.info', {}, '正在读面单……')); try { read = (await api.recognize(r.photoId)).card.packages[0]?.waybill || null; } catch (e) { toast(e.message, true); } }
    const inp = h('input.mono', { value: read || '', placeholder: '面单上的运单号' });
    const res = h('div');
    const check = () => {
      const v = inp.value.trim(); st.waybillRead = v || null;
      const ok = v && p.waybill && (v === p.waybill || (p.tailOnly && v.slice(-4) === p.tail));
      mount(res, !v ? null : !p.waybill ? h('p.note.info', {}, '这件原来没记运单号，面单上的记下了，中心核对时会看。')
        : ok ? h('p.note.ok', {}, '✓ 运单号对上了') : h('p.note.bad', {}, `运单号对不上（这件登记的是尾号 ${p.tail}），请看看有没有拿错箱子；确实是这个就接着清点。`));
    };
    inp.addEventListener('input', check);
    mount(labelBody, h('div.row', {}, h('img.thumb', { src: photoUrl(`/photo/${r.photoId}`), alt: '面单' }),
      h('div.grow', {}, field(me.recognizer ? '读出的运单号（可以改）' : '运单号（现在不能自动识别，请照面单填）', inp))),
      res, h('div.row', {}, h('button.btn.secondary.sm', { type: 'button', onclick: labelStart }, '重拍面单')));
    check();
  }
  labelStart();

  // 第 2 步：拍拆开后的物资，至少一张
  const goodsNum = h('span.step-num', {}, '2');
  const thumbs = h('div.thumbs');
  const goodsCard = h('section.card.step-card', {},
    h('div.step-head', {}, goodsNum, h('h2', {}, '拍拆开后的东西'), h('span.tip', {}, '至少 1 张')),
    thumbs,
    h('button.drop.sm', { type: 'button', onclick: () => pickFile(f => guard(async () => {
      const r = await api.uploadPhoto('goods', await compress(f), p.id);
      st.goods.push(r.photoId); thumbs.append(h('img', { src: photoUrl(`/photo/${r.photoId}`), alt: '物资照片' }));
      goodsNum.className = 'step-num done'; goodsNum.textContent = '✓';
    }), { capture: true }) }, '📷 拍物资照片'),
    h('p.small.muted', {}, '只拍拆出来的米、油、鸡蛋，别拍到人脸。'));

  // 第 3 步：照实物逐样填实收。数量一律空着；登记写过的单位、规格只做提示，不替人选
  const rows = h('div.stack');
  const renderItems = () => mount(rows, st.items.map((it, idx) => {
    const name = h('input.name-input', { value: it.name, placeholder: '这是什么，如 菜籽油' });
    name.addEventListener('input', () => { it.name = name.value.trim(); });
    const qty = h('input.qty-input', { type: 'number', inputmode: 'decimal', min: 0, value: it.qty, placeholder: '点这里填数字' });
    qty.addEventListener('input', () => { it.qty = qty.value; });
    const units = [...new Set([it.regUnit, ...UNITS].filter(Boolean))];
    const spec = h('input', { value: it.spec, placeholder: '如 5L、10kg（可不填）' });
    spec.addEventListener('input', () => { it.spec = spec.value.trim(); });
    let reasonEl;
    if (it.need || it.open) {
      const note = h('input', { value: it.reasonNote, placeholder: it.reason === '其他' ? '请写一句说明（必填）' : '说明（可不填）' });
      note.addEventListener('input', () => { it.reasonNote = note.value.trim(); });
      reasonEl = h('div.reason-box', {},
        h('div.t', {}, it.need ? '和登记的不一样，请再数一遍；确实是这个数，就选一个原因' : '有什么情况？选一个'),
        h('div.chip-row', {}, reasons.map(r => h('button.chip-btn', { type: 'button', class: it.reason === r ? 'on' : '', onclick: () => { it.reason = it.reason === r ? '' : r; renderItems(); } }, r))),
        note,
        !it.need ? h('button.btn.ghost.sm', { type: 'button', onclick: () => { it.open = false; it.reason = ''; it.reasonNote = ''; renderItems(); } }, '没有情况，收起') : null);
    } else reasonEl = h('button.btn.warn.sm', { type: 'button', onclick: () => { it.open = true; renderItems(); } }, '有破损、少件或发错？选原因');
    return h('div.count-item', { class: it.need ? 'need' : '', 'data-idx': idx },
      h('div.row', {}, h('b', {}, st.items.length > 1 ? `第 ${idx + 1} 样` : '这是什么'),
        st.items.length > 1 ? h('button.btn.ghost.sm', { type: 'button', style: 'margin-left:auto', onclick: () => { st.items.splice(idx, 1); renderItems(); } }, '删掉这一样') : null),
      name,
      h('div.field', {}, h('span.label', {}, '实际收到多少（自己数完再填）'),
        h('div.qty-row', {}, qty, h('div.qty-unit', { class: it.unit ? 'set' : '' }, it.unit || '点下面选单位'))),
      h('div.unit-grid', { role: 'group', 'aria-label': '选单位' }, units.map(u => h('button.unit-btn', { type: 'button', class: [it.unit === u ? 'on' : '', u === it.regUnit ? 'reg' : ''].join(' '), onclick: () => { it.unit = u; renderItems(); } }, u))),
      h('div.field', {}, h('span.label', {}, '规格', h('span.opt', {}, '（可不填）')), spec,
        it.regSpec && it.spec !== it.regSpec ? h('button.hint-chip', { type: 'button', onclick: () => { it.spec = it.regSpec; renderItems(); } }, '登记写的规格 ', h('b', {}, it.regSpec), '　点一下填入') : null),
      reasonEl);
  }));
  renderItems();

  const left = async () => (await api.trip()).packages.filter(x => !x.count && x.id !== p.id).length;
  const submit = h('button.btn', { type: 'button', onclick: () => guard(async () => {
    if (!st.goods.length) { goodsCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); goodsCard.classList.add('flash'); toast('请先拍一张拆开后的东西', true); return; }
    const items = st.items.map(i => ({ name: i.name, qty: i.qty, unit: i.unit, spec: i.spec, reason: i.reason, reasonNote: i.reasonNote }));
    let r;
    try { r = await api.count(p.id, { labelPhotoId: st.labelPhotoId, waybillRead: st.waybillRead, goodsPhotoIds: st.goods, items }); }
    catch (e) {
      if (!e.data || !e.data.needReason) throw e;
      e.data.needReason.forEach(i => { if (st.items[i]) st.items[i].need = true; });
      renderItems();
      const first = rows.querySelector('.count-item.need'); if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      toast('和登记的不一样，请再数一遍', true);
      return;
    }
    const rest = await left();
    if (rest) await trip(); else await handoff((await api.trip()).packages.filter(x => x.count));
    toast(r.mismatch ? '记好了。有一样和登记的不一样，中心会看' : '记好了');
  }, submit) }, '记好了');

  show(topbar({ title: `清点：${names.join('、') || pkgName(p)}`, sub: whereFrom(p), back: () => guard(trip) }),
    page(
      h('section.card.step-card', {}, h('div.step-head', {}, labelNum, h('h2', {}, '拍面单')), labelBody),
      goodsCard,
      h('section.card.step-card', {}, h('div.step-head', {}, h('span.step-num', {}, '3'), h('h2', {}, '数实物，填实收')),
        h('p.muted', {}, '拆开数清楚，照实物填。填完点「记好了」，系统会帮您对。'),
        rows,
        h('button.btn.secondary.block', { type: 'button', onclick: () => { st.items.push({ name: '', regUnit: '', regSpec: '', qty: '', unit: '', spec: '', reason: '', reasonNote: '', need: false, open: false }); renderItems(); } }, '＋ 这个箱子里还有别的东西'))),
    stickyBar(submit));
}

// 拆完一趟：手机递给食堂的人
function handoff(pk) {
  const dissent = {};
  const name = h('input', { placeholder: '比如：厨房李姐' });
  show(topbar({ title: '请食堂确认收到', back: () => guard(trip) }),
    page(h('div.note.handover', {}, '请把手机递给食堂负责人看一眼'),
      h('h2', {}, `这趟一共带来 ${pk.length} 个包裹`),
      pk.map(p => {
        const box = h('div');
        const btn = h('button.btn.secondary.sm', { type: 'button', onclick: () => {
          const t = h('textarea', { placeholder: '哪里不对，写一句', style: 'min-height:72px' });
          t.addEventListener('input', () => { dissent[p.id] = t.value.trim(); });
          mount(box, t); btn.remove(); t.focus();
        } }, '这件数量不对 / 有意见');
        return h('section.card', {},
          p.count.items.map(i => h('div.item-row', {}, h('div', { style: 'font-size:22px;font-weight:700' }, i.name, i.spec ? h('span.spec', {}, i.spec) : null),
            h('div', { style: 'font-size:30px;font-weight:800' }, h('span.mono', {}, i.qty), ` ${i.unit || ''}`))),
          h('div.muted', {}, pkgName(p)), box, h('div.row.end', {}, btn));
      }),
      h('section.card', {}, field('请写您的称呼', name))),
    stickyBar(h('button.btn', { type: 'button', onclick: e => guard(async () => {
      if (!name.value.trim()) { name.focus(); name.classList.add('flash'); return toast('请写一下称呼', true); }
      await api.confirmTrip(name.value.trim(), dissent);
      show(topbar({ title: '食堂已确认收到' }),
        page(h('div.note.ok.done-note.big', { 'data-celebrate': '' }, icon('circle-check', 30), h('span', {}, '食堂已确认收到')),
          h('p.lead', {}, '谢谢！中心核对后，捐赠人那边就能看到。'),
          h('button.btn.block.lg', { type: 'button', onclick: goHome }, '回首页')));
    }, e.currentTarget) }, '食堂确认收到')));
}

guard(home);

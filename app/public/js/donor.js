// 捐赠人：根网址是募捐广场（各食堂还缺什么，挑一样直接认捐）；批次链接 = 公开进度页 + 认捐 + 登记入口。不登录，可匿名。
import { donor as api } from './api.js';
import { icon, logo, tile, itemIconName, successMark } from './icons.js';
import { h, $, mount, toast, clearToast, guard, demoBar, maskEditor, cardEditor, statusTag, statusName, topbar, stickyBar, stepsBar, field, pickFile, copy, uiIcon, sheet } from './ui.js';

// 食堂已收到：同单位的加总；单位不同的（比如需求按枚、收到 1 盒）原样列出
const recvText = l => [l.arrived || !l.arrivedOther.length ? `${l.arrived} ${l.unit}` : null,
  ...l.arrivedOther.map(o => `${o.qty ?? '?'} ${o.unit || ''}${o.spec ? `（${o.spec}）` : ''}`)].filter(Boolean).join(' + ');

const slug = location.pathname.split('/')[2];
const TOK = `canteen.tokens.${slug}`;
const PROFILE = 'canteen.profile';
const app = $('#app');
// 这部手机的标记：第一次认捐或登记时生成，认捐和登记都带上，「我的捐赠」凭它列回来。不登录、不收别的信息。
// 以前按批次存的标记（canteen.tokens.<批次>）照样读
const DEVICE = 'canteen.donor';
const store = {
  device: () => { let t = localStorage.getItem(DEVICE); if (!t) { t = Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join(''); localStorage.setItem(DEVICE, t); } return t; },
  allTokens: () => [...new Set([localStorage.getItem(DEVICE),
    ...Object.keys(localStorage).filter(k => k.startsWith('canteen.tokens.')).flatMap(k => JSON.parse(localStorage.getItem(k) || '[]'))].filter(Boolean))],
  tokens: () => JSON.parse(localStorage.getItem(TOK) || '[]'),
  addToken: t => { const a = store.tokens(); if (!a.includes(t)) a.push(t); localStorage.setItem(TOK, JSON.stringify(a)); },
  profile: () => JSON.parse(localStorage.getItem(PROFILE) || '{}'),
  saveProfile: p => localStorage.setItem(PROFILE, JSON.stringify(p)),
};
demoBar('示意页面 · 请勿上传真实截图');
const show = (...kids) => { clearToast(); mount(app, ...kids); window.scrollTo(0, 0); };
const page = (...kids) => h('main.page', {}, kids);

const STEPS = ['在路上', '待取', '已取', '已清点', '核对过'];
// 一个包裹一行：只显示现在走到哪、最新日期；点开看完整轨迹
function pkgItem(p, mine) {
  const last = STEPS.filter(s => p.steps[s]).pop();
  const name = `${p.courier || '快递'}${p.tail ? ' · 尾号 ' + p.tail : '（无运单号）'}`;
  const now = STEPS.indexOf(p.status);
  return h('div.pkg-item', {},
    h('details.timeline', {},
      h('summary', {}, h('div.pkg-line', {},
        h('div.main', {}, h('div.t', {}, name), h('div.s', {}, [p.who, last ? p.steps[last].replace(/\s/g, '') : null].filter(Boolean).join(' · '))),
        p.unclaimed ? h('span.tag.unclaimed', {}, '找寄件人') : statusTag(p.status, 'donor'))),
      h('ul.trail', {}, STEPS.map((s, i) => h('li', { class: i > now ? 'todo' : '' }, `${statusName(s, 'donor')}${p.steps[s] ? '　' + p.steps[s] : ''}`)))),
    p.counted ? h('div.small', { style: 'margin-top:6px' }, '食堂实收：', h('b', {}, p.counted.map(i => `${i.name} ${i.qty} ${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`).join('、'))) : null,
    p.photos && p.photos.length ? h('div.thumbs', { style: 'margin-top:8px' }, p.photos.map(u => h('a', { href: u, target: '_blank' }, h('img', { src: u, alt: '物资照片' })))) : null,
    mine ? receiptBox(p) : null);
}
function receiptBox(p) {
  if (!p.receipt) return h('p.small.faint', { style: 'margin-top:6px' }, p.status === '已清点' ? '食堂已清点，中心核对后这里会出回执。' : '食堂清点、中心核对后，这里会出回执。');
  // 回执里的网址是这一批的页面，在页面上不再把整串网址露出来（复制回执时照样带着）
  const text = p.receipt.replace(/https?:\/\/\S+?\/b\/[\w-]+/, '').replace(/照片见：\s*。?/, '');
  return h('div.stack.tight', { style: 'margin-top:8px' },
    h('div.receipt', {}, h('b', {}, '收到回执'), '\n', text.trim()),
    h('div.row', {}, h('button.btn.secondary.sm', { type: 'button', onclick: e => copy(p.receipt, e.currentTarget) }, uiIcon('copy', 15), '复制回执')));
}

// 寄到这里 / 请寄到（照样张 B2）：浅绿块，右上角「复制」；收件人、电话（点了直接打）、地址各一行
const plainDate = s => { const m = /^\d{4}-(\d{1,2})-(\d{1,2})$/.exec(String(s || '').trim()); return m ? `${+m[1]}月${+m[2]}日` : s; };
function shipBox(r, title, { tag = 'h2', hint, cls = '' } = {}) {
  const line = [r.name, r.phone, r.address].filter(Boolean).join(' ');
  const ci = uiIcon('copy', 15); ci.classList.remove('btn-ico');
  return h(`section.ship-box${cls}`, {},
    h('div.sb-head', {}, h(tag, {}, title),
      h('button.btn.secondary.sm', { type: 'button', onclick: () => copy(line, null, '已复制，粘到购物软件的收货地址里') }, ci, '复制')),
    h('div.ship-rows', {},
      r.name ? h('div', {}, icon('user', 18), h('span', {}, r.name)) : null,
      r.phone ? h('div', {}, icon('phone', 18), h('a.mono', { href: `tel:${r.phone.replace(/[^\d+]/g, '')}` }, r.phone)) : null,
      h('div', {}, icon('map-pin', 18), h('span.addr', {}, r.address))),
    hint ? h('p.small.muted', {}, hint) : null);
}
const shipTo = r => (r ? shipBox(r, '寄到这里', { hint: '包裹寄到这个服务点，志愿者取回后送到食堂。' }) : null);

// ---------- 募捐广场（照样张 A2） ----------
// 首屏只有标志、一句大字、特殊任务卡、日常筹物卡；截止日期近的在前；每张卡一个「我来捐」。筹满、截止的收在最底下
const shorts = demand => demand.filter(d => d.short > 0);
const pctOf = d => Math.min(100, d.qty ? Math.round(d.pledged / d.qty * 100) : 0);
const linkCard = (cls, b, ...kids) => {
  const go = () => { location.href = `/b/${b.slug}`; };
  return h(`section.card.${cls}`, { role: 'link', tabindex: '0', 'aria-label': `${b.canteen}，点开看这一批`,
    onclick: e => { if (!e.target.closest('a,button')) go(); }, onkeydown: e => { if (e.target === e.currentTarget && e.key === 'Enter') go(); } }, kids);
};
// 特殊任务卡里每样一行：图标、名字、进度条、右边「还差 N」
const needRow = d => h('div.need-row', {}, tile(itemIconName(d.name), 'sm'), h('span.nm', {}, d.name),
  h('div.meter', { role: 'img', 'aria-label': `已认捐 ${d.pledged} / 需要 ${d.qty} ${d.unit}` }, h('i', { style: `width:${pctOf(d)}%` })),
  h('span.rt', { class: d.short > 0 ? '' : 'full' }, d.short > 0 ? `还差 ${d.short} ${d.unit}` : '已经够了'));
// 首屏要同时看得到特殊任务和日常：卡上只列三样（还差的排前面），缘由只留一行，全的在批次页
function specialCard(b, refresh) {
  const shown = [...b.demand].sort((x, y) => (y.short > 0) - (x.short > 0)).slice(0, 3);
  return linkCard('task-card', b,
    h('span.pill.amber.task-kicker', {}, '特殊任务'),
    h('div', {}, h('div.task-title', {}, b.title), h('div.task-sub', {}, b.canteen)),
    b.story ? h('p.task-story', {}, b.story) : null,
    h('div.need-rows', {}, shown.map(needRow), b.demand.length > shown.length ? h('div.need-more', {}, `另有 ${b.demand.length - shown.length} 样，点进去看`) : null),
    h('div.task-dl', {}, b.deadline ? [icon('calendar', 18), `截止：${b.deadline}`] : null, h('span.see-more', {}, '看详情 ›')),
    h('button.btn.lg.block', { type: 'button', onclick: () => pledgeSheet(b.slug, b, refresh) }, '我来捐'));
}
function dailyCard(b, refresh) {
  const s = shorts(b.demand);
  return linkCard('daily-card', b, tile('canteen', 'lg', 30),
    h('div', { style: 'min-width:0' }, h('div.dc-name', {}, b.canteen),
      h('div.need-pills', {}, s.slice(0, 3).map(d => h('span.pill.green', {}, `${d.name} 还差 ${d.short} ${d.unit}`)), s.length > 3 ? h('span.pill', {}, `等 ${s.length} 样`) : null),
      h('div.task-dl', {}, b.deadline ? [icon('calendar', 16), `截止：${b.deadline}`] : null, h('span.see-more', {}, '看详情 ›'))),
    h('button.btn', { type: 'button', onclick: () => pledgeSheet(b.slug, b, refresh) }, '我来捐'));
}
async function plaza() {
  const d = await api.plaza();
  document.title = '长辈食堂募捐（示意）';
  const special = d.open.filter(b => b.kind === '特殊'), daily = d.open.filter(b => b.kind !== '特殊');
  const refresh = () => guard(plaza);
  // 这部手机认捐或登记过的，才在标题下面出一行「我的捐赠」；没有就什么都不出，首屏不变
  const mineRow = h('div');
  const prof = store.profile();
  if (store.allTokens().length || prof.tail) {
    api.mineAll(store.allTokens(), prof.tail || null).then(r => {
      const n = mineCount(r);
      if (n) mount(mineRow, h('a.mine-entry', { href: '/mine' }, icon('heart-handshake', 20), h('span', {}, '我的捐赠'), h('span.mine-n', {}, `${n} 笔`), h('span.go-cta', {}, '看看 ›')));
    }).catch(() => {});
  }
  show(page(
    h('div.plaza-brand', {}, logo(48), '长辈食堂'),
    h('header.plaza-head', {}, h('h1', {}, '村里的长辈食堂正缺这些，', h('br'), '挑一样帮一把')),
    mineRow,
    special.map(b => specialCard(b, refresh)),
    daily.length ? h('h2.plaza-sec', {}, '日常筹物') : null,
    daily.map(b => dailyCard(b, refresh)),
    !d.open.length ? h('div.empty', {}, h('span.empty-ico', {}, icon('circle-check', 28)), h('span.t', {}, '现在各家都不缺东西'), '有新的需要会放在这里。') : null,
    h('div.plaza-foot', {},
      d.done.length ? h('details.more.plaza-done', {}, h('summary', {}, `已经筹满或截止的 ${d.done.length} 批`),
        h('div.body.list', {}, d.done.map(b => h('a.done-row', { href: `/b/${b.slug}` },
          h('span', {}, h('b', {}, b.kind === '特殊' ? b.title : b.canteen), h('span.small.muted', {}, ` ${b.code}`)),
          h('span.small.muted', {}, b.state))))) : h('span'),
      h('a.center-link', { href: '/c/' }, '中心工作人员入口')),
    h('p.foot-note', {}, '示意页面 · 数据全部是编的示意样例')));
}

// ---------- 我来捐（照样张 B2）：底部弹层，选一样、填数量、留称呼（选填）；认好了给收件信息 ----------
// b：有 canteen、demand（每样 name、unit、short 或 qty + pledged）。done 在弹层关掉时调（刷新进度）
function pledgeSheet(slug, b, done) {
  const lines = b.demand.map((d, i) => ({ i, name: d.name, unit: d.unit, short: d.short ?? Math.max(0, d.qty - d.pledged) }));
  let cur = lines.find(l => l.short > 0);
  if (!cur) return toast('这一批已经够了，谢谢！', true);
  const box = h('div.stack');
  // 数量是一整个「－ 2 桶 ＋」：中间的数字能点进去改，单位跟着需求走、不能改
  const qty = h('input', { inputmode: 'numeric', value: '1', 'aria-label': '捐多少' });
  const unit = h('span.st-unit');
  const over = h('p.small.t-orange.over-tip.hidden');
  const minus = h('button.st-btn', { type: 'button', 'aria-label': '少一个', onclick: () => setQ(val() - 1) }, icon('minus', 22));
  const plus = h('button.st-btn', { type: 'button', 'aria-label': '多一个', onclick: () => setQ(val() + 1) }, icon('plus', 22));
  const name = h('input', { value: store.profile().name || '', maxlength: 20, placeholder: '怎么称呼您（可不填）', 'aria-label': '称呼，可不填' });
  const ok = h('button.btn.lg.block', { type: 'button' }, '确认认捐，看寄到哪');
  const val = () => Number(qty.value.trim());
  const setQ = n => { qty.value = String(Math.max(1, Math.min(cur.short, n || 1))); sync(); };
  const sync = () => {
    const n = val(); const bad = !(n > 0) || n > cur.short;
    unit.textContent = cur.unit;
    qty.style.width = `${Math.max(1, qty.value.length) * 0.62 + 0.4}em`;
    over.textContent = n > cur.short ? `这一样只差 ${cur.short} ${cur.unit}了` : '请填数量';
    over.classList.toggle('hidden', !bad || qty.value.trim() === '');
    minus.disabled = !(n > 1); plus.disabled = !(n < cur.short); ok.disabled = bad;
  };
  qty.addEventListener('input', sync);
  const items = h('div.opt-list', { role: 'radiogroup', 'aria-label': '捐哪一样' });
  const drawItems = () => mount(items, lines.map(l => h('button.need-opt', { type: 'button', role: 'radio', disabled: l.short > 0 ? null : true,
    'aria-checked': l === cur ? 'true' : 'false', class: l === cur ? 'on' : '', onclick: () => { cur = l; drawItems(); setQ(val()); } },
  tile(itemIconName(l.name), l.short > 0 ? 'lg' : 'lg gray'),
  h('span', {}, h('span.o-name', {}, l.name), h('span.o-sub', {}, l.short > 0 ? `还差 ${l.short} ${l.unit}` : '已经够了')),
  h('span.radio', { 'aria-hidden': 'true' }, l === cur ? icon('check', 16) : null))));
  let toRegister = false;
  return sheet({ title: `给${b.canteen}捐点什么`, actions: [], focus: false, body: close => {
    ok.onclick = () => guard(async () => {
      try {
        const r = await api.pledge(slug, cur.i, val(), name.value.trim(), store.device());
        try { sessionStorage.setItem(`pledged:${slug}`, '1'); } catch { /* 无痕模式存不了，登记时自己选 */ }
        store.saveProfile({ ...store.profile(), name: name.value.trim() });
        const t = box.closest('.sheet').querySelector(':scope > h2'); if (t) t.remove();
        mount(box, thanks(slug, r, () => { toRegister = true; close(); }, () => close()));
      } catch (e) {
        if (e.status !== 409) throw e;
        const ew = (e.data && e.data.elsewhere) || [];
        if (e.data && e.data.short != null) { cur.short = e.data.short; drawItems(); setQ(val()); }
        mount(over, e.message, ew.length ? [h('br'), '这几家还缺：'] : null); over.classList.remove('hidden');
        if (ew.length) over.append(...ew.map(o => h('a.redirect-link', { href: `/b/${o.slug}` }, h('span', {}, h('b', {}, o.canteen), ` 还差 ${o.short} ${o.unit}${o.name}`), h('span.go-cta', {}, '去看看 ›'))));
      }
    }, ok);
    drawItems(); setQ(1);
    mount(box, items,
      h('div.stepper', { role: 'group', 'aria-label': '捐多少' }, minus, h('label.st-val', {}, qty, unit), plus), over,
      h('div.stack.tight', {}, name, h('p.small.faint', {}, '不填就显示「一位爱心人士」')), ok);
    return box;
  } }).then(() => (toRegister ? guard(register) : done && done()));
}
// 认好了：大对勾、收件信息、复制、去登记。在这一批的页面上就关掉弹层直接进登记；在广场上就去这一批的登记
function thanks(slug, r, goRegister, closeSheet) {
  const rc = r.recipient;
  return [h('div.thanks', { 'data-celebrate': '' }, successMark(), h('h2', {}, '谢谢您！'), h('p.got', {}, `记下了：${r.item} ${r.qty} ${r.unit}`)),
    rc ? shipBox(rc, '请寄到', { tag: 'h3' }) : h('p.muted', {}, '收件地址中心还没填，请留意群里的筹物通知。'),
    h('p.thanks-hint', {}, '复制上面的地址去下单或寄件；寄出以后回来传一下快递截图，大家就知道到哪了。认过的、登记过的，在广场顶上「我的捐赠」里都能看到'),
    h('button.btn.lg.block', { type: 'button', onclick: closeSheet }, '知道了，去寄'),
    h('a.btn.secondary.block', { href: `/b/${slug}#register`, onclick: e => { if (location.pathname === `/b/${slug}`) { e.preventDefault(); goRegister(); } } }, '已经寄出了？去登记')];
}

// 已经够了的那样：原位说一句；别的食堂还缺的话列出来
function enough(name, ew) {
  const it = ew.items.find(x => x.name === name);
  return h('div.need-redirect', {}, h('p', {}, '这一样已经够了，暂时不需要再寄。已经寄出的照常登记。'),
    it ? it.batches.map(o => h('a.redirect-link', { href: `/b/${o.slug}` },
      h('span', {}, h('b', {}, o.canteen), ` 还差 ${o.short} ${o.unit}${o.name}`),
      h('span.go-cta', { 'aria-hidden': 'true' }, '去看看 ', h('span.arr', {}, '›')))) : null);
}

// ---------- 批次页：上半部分照样张 B2（顶栏、食堂卡、本期需要的物资），下面是寄到这里、登记、包裹进度 ----------
async function home() {
  const [b, ew] = await Promise.all([api.batch(slug), api.elsewhere(slug).catch(() => ({ items: [] }))]);
  document.title = `${b.canteen} · ${b.code}（示意）`;
  const mine = store.allTokens().length ? (await api.mine(slug, store.allTokens())).packages : [];
  const mineIds = new Set(mine.map(p => p.id));
  const others = b.packages.filter(p => !mineIds.has(p.id));
  const tailInput = h('input', { inputmode: 'numeric', maxlength: 4, placeholder: '登记时留的 4 位尾号' });
  const found = h('div.stack');
  const recover = h('details.more', {}, h('summary', {}, '换了手机？凭手机尾号找回我的包裹'),
    h('div.body', {}, h('div.row', {}, h('div.grow', {}, tailInput),
      h('button.btn.secondary', { type: 'button', onclick: e => guard(async () => {
        const r = await api.recover(slug, tailInput.value.trim());
        mount(found, r.packages.length ? h('div.list', {}, r.packages.map(p => pkgItem(p, true))) : h('p.small.muted', {}, '没找到。没留尾号的，可以在下面的包裹里按快递和尾号认出自己的。'));
      }, e.currentTarget) }, '找回')), found));

  const special = b.kind === '特殊' && b.title;
  const allFull = b.demand.every(d => d.pledged >= d.qty);
  const canPledge = !b.pledgeClosed && !allFull;
  const state = b.pledgeClosed ? ['', '已截止'] : allFull ? ['green', '已筹满'] : ['green', '进行中'];
  const when = [b.arriveWindow ? ['建议寄达 ', b.arriveWindow] : null, b.deadline ? ['截止 ', plainDate(b.deadline)] : null].filter(Boolean);
  show(
    h('header.dtop', {}, h('div.dtop-inner', {}, h('a.dtop-back', { href: '/', 'aria-label': '回募捐广场' }, icon('chevron-left', 26)), h('h1', {}, b.canteen), h('span'))),
    page(
      h('section.card.canteen-extra', {},
        h('div.canteen-card', {}, tile('canteen', 'lg', 26),
          h('div', { style: 'min-width:0' }, h('div.cc-t', {}, special ? b.title : `第 ${b.round} 批日常筹物`),
            h('div.cc-s', {}, [special ? '特殊任务' : null, b.code, b.beneficiaries ? `受益长辈 ${b.beneficiaries} 位` : null].filter(Boolean).join(' · '))),
          h('span.pill.lg', { class: state[0] }, state[1])),
        special && b.story ? h('p.task-story', {}, b.story) : null,
        when.length ? h('div.meta', {}, when.map(([k, v]) => h('span', {}, k, h('b', {}, v)))) : null),
      h('section.card.needs-card', {},
        h('h2', {}, '本期需要的物资'),
        b.pledgeClosed ? h('p.note', {}, `${b.pledgeClosed}，不再认捐。已经寄出的照常登记。`) : null,
        h('div', {}, b.demand.map(d => {
          const full = d.pledged >= d.qty; const p = pctOf(d);
          const tip = `已认捐 ${d.pledged} / 需要 ${d.qty} ${d.unit}，食堂已收到 ${recvText(d)}`;
          return h('div.need-line', {}, tile(itemIconName(d.name), 'sm'),
            h('div.need-top', {}, h('span.name', {}, d.name), h('span.pill', { class: full ? 'green' : 'amber' }, full ? '已经够了' : `还差 ${d.qty - d.pledged} ${d.unit}`)),
            h('div.need-bar', {}, h('div.meter', { role: 'img', tabindex: '0', 'data-tip': tip, 'aria-label': tip }, h('i', { style: `width:${p}%` })), h('span.pct', {}, `${p}%`)),
            h('div.need-nums', {}, h('span', {}, '已认捐 ', h('b', {}, `${d.pledged} / ${d.qty}`), ` ${d.unit}`), h('span', {}, '食堂已收到 ', h('b', {}, recvText(d))),
              d.otherUnits.length ? h('span.other', {}, '另有 ', d.otherUnits.map(o => `${o.qty ?? '?'} ${o.unit || ''}`).join('、'), `（待折算成${d.unit}）`) : null),
            full ? enough(d.name, ew) : null);
        })),
        h('p.small.faint', {}, '进度条按大家认捐的数算，没认捐、直接买了寄来的，登记后也算进去；「食堂已收到」是食堂清点、中心核对过的数。'),
        canPledge ? h('button.btn.lg.block', { type: 'button', onclick: () => pledgeSheet(slug, b, () => guard(home)) }, '我来捐') : null),
      shipTo(b.recipient),
      h('div.stack.tight', {},
        h('button.btn.lg.block', { type: 'button', class: canPledge ? 'outline' : '', onclick: () => guard(register) }, '我寄了，登记一下'),
        h('p.small.muted', { style: 'text-align:center' }, '登记后可看包裹进度和收到照片；不登记东西也照样收。')),
      mine.length ? [h('div.section-head', {}, h('h2', {}, `我登记的包裹（${mine.length}）`)), h('div.list', {}, mine.map(p => pkgItem(p, true)))] : null,
      recover,
      h('div.section-head', {}, h('h2', {}, `这一批的包裹（${others.length}）`), h('span.sub', {}, '点一行看走到哪一步')),
      others.length ? h('div.list', {}, others.map(p => pkgItem(p))) : h('div.empty', {}, h('span.empty-ico', {}, icon('package-open', 28)), h('span.t', {}, '还没有包裹'), '寄出以后点上面的按钮登记一下，这里就能看到。'),
      b.unclaimed.length ? [h('div.section-head', {}, h('h2', {}, `无主包裹（${b.unclaimed.length}）`), h('span.sub', {}, '还没找到寄件人，看到像您寄的，可联系群主认领')),
        h('div.list', {}, b.unclaimed.map(p => pkgItem(p)))] : null,
      h('p.foot-note', {}, h('a', { href: '/' }, '看看别的食堂还缺什么'), ' · 示意页面 · 数据全部是编的示意样例')));
}

// ---------- 登记第 1 步：传截图、涂黑 ----------
async function register() {
  const b = await api.batch(slug);
  const shots = [];
  const shotsBox = h('div.stack');
  const note = h('input', { placeholder: '想补充可以写一句，比如「两桶油，5 升的」' });
  const addFiles = async files => {
    for (const f of files) {
      try {
        const ed = await maskEditor(f);
        shots.push(ed);
        const box = h('div.card.tight', {}, h('div.mask-wrap', {}, ed.canvas),
          h('div.toolbar', {}, h('button.btn.secondary.sm', { type: 'button', onclick: ed.undo }, '撤销一笔'),
            h('button.btn.secondary.sm', { type: 'button', onclick: () => { shots.splice(shots.indexOf(ed), 1); box.remove(); sync(); } }, '不要这张')));
        shotsBox.append(box);
      } catch (e) { toast(e.message, true); }
    }
    sync();
  };
  const pickBtn = h('button.drop', { type: 'button', onclick: () => pickFile(addFiles, { multiple: true }) }, '＋ 选择下单或物流截图', h('span.sub', {}, '可以一次选几张'));
  const tip = h('p.note.warn', {}, '用手指在图上涂黑姓名、电话和地址；已经遮好了就直接点「开始识别」。');
  const sync = () => {
    tip.classList.toggle('hidden', !shots.length);
    pickBtn.className = shots.length ? 'drop sm' : 'drop';
    pickBtn.firstChild.textContent = shots.length ? '＋ 再选一张' : '＋ 选择下单或物流截图';
  };
  const next = h('button.btn', { type: 'button', onclick: () => guard(async () => {
    if (!shots.length) { toast('先选一张下单或物流截图', true); return; }
    const photoIds = [];
    let card = { packages: [{}], items: [{ pkg: 0 }], uncertain: [] }; let msg = null;
    // 照片传不上（太多、存储满了）也不卡住：直接手动填
    try { for (const s of shots) photoIds.push((await api.uploadShot(slug, s.dataUrl())).photoId); }
    catch (e) { if (![413, 429, 507].includes(e.status)) throw e; return confirmCard([], card, note.value.trim(), `${e.message}。请手动填写。`, false); }
    if (b.recognizer) {
      next.textContent = '正在看图读取快递和物品，大约 10 秒……';
      try { card = (await api.recognize(slug, photoIds, note.value.trim())).card; } catch (e) { msg = e.message; }
    } else msg = '现在不能自动识别，请手动填写';
    confirmCard(photoIds, card, note.value.trim(), msg, !msg);
  }, next) }, '开始识别');
  show(topbar({ title: '登记我寄的包裹', sub: `${b.canteen} · ${b.code}`, back: () => guard(home) }),
    page(stepsBar(1, 2, '传截图'),
      h('p.lead', {}, '传下单截图或物流截图，系统读出快递和物品，您核对一下就好。'),
      tip, shotsBox, pickBtn,
      field('补充一句', note, { optional: true }),
      h('p.foot-note', {}, '示意页面 · 请勿上传真实订单截图')),
    stickyBar(next));
  sync();
}

// ---------- 登记第 2 步：核对识别结果，留称呼 ----------
function confirmCard(photoIds, card, noteText, msg, fromModel) {
  const prof = store.profile();
  const ed = cardEditor(card);
  const name = h('input', { value: prof.name || '', placeholder: '如：小鹿' });
  const anon = h('input', { type: 'checkbox', checked: prof.anonymous ? true : null });
  const tail = h('input', { value: prof.tail || '', inputmode: 'numeric', maxlength: 4, placeholder: '换手机找回用' });
  // 之前认捐过没有：没认捐过的，登记的东西算进认捐进度，别人就知道这一样够了；认捐过的不再算一遍。
  // 刚在这个浏览器里点过「我来捐」的，默认选「认捐过」
  let pledged = null;
  try { if (sessionStorage.getItem(`pledged:${slug}`)) pledged = true; } catch { /* 无痕模式 */ }
  const pledgeOpts = h('div.opt-list', { role: 'radiogroup', 'aria-label': '之前认捐过吗' });
  const drawPledge = () => mount(pledgeOpts, [[true, '认捐过', '在这里点过「我来捐」，或者在群里接龙过'], [false, '没有，直接买的', '登记的东西会算进上面的进度']].map(([v, t, sub]) =>
    h('button.need-opt.plain', { type: 'button', role: 'radio', 'aria-checked': pledged === v ? 'true' : 'false', class: pledged === v ? 'on' : '', onclick: () => { pledged = v; drawPledge(); } },
      h('span', {}, h('span.o-name', {}, t), h('span.o-sub', {}, sub)), h('span.radio', { 'aria-hidden': 'true' }, pledged === v ? icon('check', 16) : null))));
  drawPledge();
  const pledgeCard = h('section.card', {}, h('h2', {}, '这次寄的，之前认捐过吗？'), pledgeOpts);
  let warned = false;
  const n = () => ed.value().packages.length;
  const ok = h('button.btn', { type: 'button', onclick: () => guard(async () => {
    const empty = ed.firstEmptyWarn();
    if (empty && !warned) {
      warned = true;
      empty.scrollIntoView({ behavior: 'smooth', block: 'center' }); empty.classList.add('flash');
      toast('还有标橙的没填。不知道可以空着，再点一次「确认登记」');
      return;
    }
    if (pledged == null) {
      pledgeCard.scrollIntoView({ behavior: 'smooth', block: 'center' }); pledgeCard.classList.add('flash');
      toast('请选一下：之前认捐过没有', true);
      return;
    }
    const v = ed.value();
    const profile = { name: name.value.trim(), anonymous: anon.checked, tail: tail.value.trim() };
    const r = await api.register(slug, { photoIds, note: noteText, card: v, rawCard: fromModel ? card : null, ...profile, pledgedBefore: pledged, donorToken: store.device() });
    store.addToken(r.donorToken); store.saveProfile(profile);
    show(topbar({ title: '登记好了' }),
      page(h('div.note.ok.done-note', { 'data-celebrate': '' }, icon('circle-check', 22), h('span', {}, `登记了 ${r.packages.length} 个包裹。到站、取件、清点、核对，进度页都会更新。`)),
        r.counted.length ? h('div.note', {}, `已算进进度：${r.counted.join('、')}。`) : null,
        r.toConvert.length ? h('div.note', {}, `${r.toConvert.join('、')} 记下了，单位和这一批要的不一样，中心折算以后算进进度。`) : null,
        r.notCounted.length ? h('div.note.warn', {}, `${r.notCounted.join('、')} 没算进进度：没写数量，或者这一批没要这一样。`) : null,
        r.again ? h('div.note', {}, `有 ${r.again} 个包裹之前已经登记过，这次不重复算进进度。`) : null,
        r.warnings.map(w => h('div.note.warn', {}, w)),
        h('div.list', {}, r.packages.map(p => pkgItem(p, true))),
        h('a.btn.block', { href: location.pathname }, '回到进度页')));
  }, ok) }, `确认登记（共 ${n()} 个包裹）`);
  // 包裹数会变：按钮上的数跟着变
  ed.el.addEventListener('click', () => setTimeout(() => { ok.textContent = `确认登记（共 ${n()} 个包裹）`; }));
  const unc = ed.uncertainCount();
  show(topbar({ title: '核对包裹信息', back: () => guard(register) }),
    page(stepsBar(2, 2, '核对确认'),
      msg ? h('div.note.warn', {}, msg) : h('p.lead', {}, unc ? `标橙的 ${unc} 处没读准，请改一下；其余不对点「修改这个包裹」。` : '都读出来了，看一眼没问题就点「确认登记」；不对点「修改这个包裹」。'),
      ed.el,
      pledgeCard,
      h('section.card', {}, h('h2', {}, '留个称呼（方便给您发回执）'),
        field('称呼（进度页上显示）', name),
        h('label.check', {}, anon, h('span', {}, '匿名（进度页上显示「一位爱心人士」）')),
        field('手机尾号 4 位', tail, { optional: true }),
        h('p.small.muted', {}, '尾号用来换手机时找回回执，不会公开显示。')),
      h('p.foot-note', {}, '示意页面 · 数据全部是编的示意样例')),
    stickyBar(ok));
}

// ---------- 我的捐赠（/mine）：这部手机认捐过、登记过的，按批次列出来；换手机凭登记时留的尾号找回 ----------
const mineCount = r => r.batches.reduce((n, b) => n + b.pledges.length + b.packages.length, 0);
async function minePage() {
  document.title = '我的捐赠（示意）';
  const prof = store.profile();
  const d = await api.mineAll(store.allTokens(), prof.tail || null);
  const tailInput = h('input', { inputmode: 'numeric', maxlength: 4, placeholder: '登记时留的 4 位尾号' });
  const found = h('div');
  const recover = h('details.more', { open: d.batches.length ? null : true }, h('summary', {}, '换了手机？输入登记时留的手机尾号找回'),
    h('div.body', {}, h('div.row', {}, h('div.grow', {}, tailInput),
      h('button.btn.secondary', { type: 'button', onclick: e => guard(async () => {
        const t = tailInput.value.trim();
        if (!/^\d{4}$/.test(t)) return toast('请输入 4 位手机尾号', true);
        const r = await api.mineAll([], t);
        if (!r.batches.length) return mount(found, h('p.small.muted', {}, '没找到。登记时留了这个尾号的包裹才找得回来。'));
        store.saveProfile({ ...store.profile(), tail: t });
        await minePage(); toast('找回来了，以后在这部手机上直接显示');
      }, e.currentTarget) }, '找回')), found,
      h('p.small.faint', {}, '网上认捐不留尾号，换了手机找不回来，东西照样会送到食堂。')));
  show(topbar({ title: '我的捐赠', back: '/' }),
    page(
      h('p.lead', {}, '这部手机认捐过、登记过的都在这里，不用登录。'),
      d.batches.length ? d.batches.map(b => h('section.card.mine-batch', {},
        h('a.mine-head', { href: `/b/${b.slug}` }, tile('canteen', 'sm'),
          h('span.grow', {}, h('b.mine-cn', {}, b.canteen), h('span.small.muted', {}, `${b.title || `第 ${b.round} 批日常筹物`} · ${b.code}`)), h('span.go-cta', {}, '看这一批 ›')),
        b.pledges.length ? h('div.mine-pledges', {}, h('span.muted', {}, '认捐了：'), b.pledges.map(p => `${p.item} ${p.qty} ${p.unit}（${p.date}）`).join('、')) : null,
        b.packages.length ? h('div.list', {}, b.packages.map(p => pkgItem(p, true)))
          : h('p.small.muted', {}, '寄出以后，在这一批点「我寄了，登记一下」，就能看到包裹走到哪了。')))
        : h('div.empty', {}, h('span.empty-ico', {}, icon('package-open', 28)), h('span.t', {}, '这部手机还没有认捐或登记过'), h('a', { href: '/' }, '去看看哪家食堂还缺东西')),
      recover,
      h('p.foot-note', {}, '示意页面 · 数据全部是编的示意样例')));
}

// 演示用：选个身份看看（/try）。评委只拿到一个网址，从这里进三种人的页面；正式使用时各走各的入口
async function tryPage() {
  const d = await api.tryEntry();
  document.title = '选个身份看看（示意）';
  const role = (ico, cls, name, desc, attrs) => h('a.card.try-card', attrs, tile(ico, `lg ${cls}`, 30),
    h('div', { style: 'min-width:0' }, h('div.dc-name', {}, name), h('p.try-desc', {}, desc)), icon('chevron-right', 22));
  const enterCenter = e => { e.preventDefault(); guard(async () => { await api.tryCenter(); location.href = '/c/'; }, e.currentTarget); };
  // 演示版在同一个窗口里换身份：当捐赠人前先退出中心，不然登记的包裹会记成「中心转入」
  const enterDonor = e => { e.preventDefault(); guard(async () => { await api.tryLeaveCenter(); location.href = '/'; }, e.currentTarget); };
  show(page(
    h('div.plaza-brand', {}, logo(48), '长辈食堂'),
    h('header.plaza-head', {}, h('h1', {}, '选个身份看看'), h('p.try-sub', {}, '三种人看到的页面不一样。正式使用时各走各的入口，这一页只在演示版里有。')),
    role('heart-handshake', '', '我是捐赠人', '看各家食堂缺什么、认捐；寄出以后登记包裹、看进度', { href: '/', onclick: d.on ? enterDonor : null }),
    d.on && d.volunteer ? role('truck', 'amber', '我是志愿者', `${d.volunteer.canteen}：去驿站取件，带到食堂拆开清点。正式使用时是中心私下发给志愿者的链接`, { href: d.volunteer.path }) : null,
    role('clipboard-check', 'slate', '我是中心工作人员', d.on ? '发布批次、导入接龙、核对包裹。正式使用要输密码，演示版点了直接进' : '发布批次、导入接龙、核对包裹（要输中心密码）',
      { href: '/c/', onclick: d.on ? enterCenter : null }),
    h('p.foot-note', {}, '示意页面 · 数据全部是编的示意样例')));
}

// 根网址（/、/b、/b/）是广场；/b/<批次> 是这一批；/try 是演示用的选身份页。认捐成功页的「去登记」带 #register 过来
if (location.pathname === '/try') guard(tryPage);
else if (location.pathname === '/mine') guard(minePage);
else if (!slug) guard(plaza);
else guard(async () => { if (location.hash === '#register') { history.replaceState(null, '', location.pathname); await register(); } else await home(); });

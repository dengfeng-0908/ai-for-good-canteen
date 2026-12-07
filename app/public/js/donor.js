// 捐赠人：批次链接 = 公开进度页 + 登记入口。不登录，可匿名。
import { donor as api } from './api.js';
import { icon, heroArt } from './icons.js';
import { h, $, mount, toast, clearToast, guard, demoBar, maskEditor, cardEditor, statusTag, statusName, topbar, stickyBar, stepsBar, field, pickFile, copy, uiIcon } from './ui.js';

// 食堂已收到：同单位的加总；单位不同的（比如需求按枚、收到 1 盒）原样列出
const recvText = l => [l.arrived || !l.arrivedOther.length ? `${l.arrived} ${l.unit}` : null,
  ...l.arrivedOther.map(o => `${o.qty ?? '?'} ${o.unit || ''}${o.spec ? `（${o.spec}）` : ''}`)].filter(Boolean).join(' + ');

const slug = location.pathname.split('/')[2];
const TOK = `canteen.tokens.${slug}`;
const PROFILE = 'canteen.profile';
const app = $('#app');
const store = {
  tokens: () => JSON.parse(localStorage.getItem(TOK) || '[]'),
  addToken: t => { const a = store.tokens(); if (!a.includes(t)) a.push(t); localStorage.setItem(TOK, JSON.stringify(a)); },
  profile: () => JSON.parse(localStorage.getItem(PROFILE) || '{}'),
  saveProfile: p => localStorage.setItem(PROFILE, JSON.stringify(p)),
};
demoBar('示意页面 · 需求和包裹都是编的演示样例，请勿上传真实截图');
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
  // 回执里的网址就是这一页，不再把整串网址露出来
  const text = p.receipt.replace(location.origin + location.pathname, '').replace(/照片见：\s*。?/, '');
  return h('div.stack.tight', { style: 'margin-top:8px' },
    h('div.receipt', {}, h('b', {}, '收到回执'), '\n', text.trim()),
    h('div.row', {}, h('button.btn.secondary.sm', { type: 'button', onclick: e => copy(p.receipt, e.currentTarget) }, uiIcon('copy', 15), '复制回执')));
}

// 寄到这里：地址单独一行，电话点了直接打，一键复制成一行
function shipTo(r) {
  if (!r) return null;
  const line = [r.name, r.phone, r.address].filter(Boolean).join(' ');
  return h('section.card.ship-card', {},
    h('div.card-head', {}, h('span.ship-badge', {}, icon('map-pin', 16), '寄到这里'),
      r.phone ? h('span.right', {}, h('a.btn.secondary.sm', { href: `tel:${r.phone.replace(/[^\d+]/g, '')}` }, icon('phone', 16), '打电话 ', h('span.mono', {}, r.phone))) : null),
    h('div.ship-addr', {}, r.address),
    r.name ? h('div.meta', {}, h('span', {}, '收件人 ', h('b', {}, r.name))) : null,
    h('button.btn.outline.block', { type: 'button', onclick: e => copy(line, e.currentTarget, '已复制，粘到购物软件的收货地址里') }, uiIcon('copy', 16), '复制收件信息'),
    h('p.small.muted', {}, '包裹寄到这个服务点，志愿者取回后送到食堂。'));
}
// 已经够了的那样：原位说一句；别的食堂还缺的话列出来
function enough(name, ew) {
  const it = ew.items.find(x => x.name === name);
  return h('div.need-redirect', {}, h('p', {}, '这一样已经够了，暂时不需要再寄。已经寄出的照常登记。'),
    it ? it.batches.map(o => h('a.redirect-link', { href: `/b/${o.slug}` },
      h('span', {}, h('b', {}, o.canteen), ` 还差 ${o.short} ${o.unit}${o.name}`),
      h('span.go-cta', { 'aria-hidden': 'true' }, '去看看 ', h('span.arr', {}, '›')))) : null);
}

async function home() {
  const [b, ew] = await Promise.all([api.batch(slug), api.elsewhere(slug).catch(() => ({ items: [] }))]);
  document.title = `${b.canteen} · ${b.code}（示意）`;
  const mine = store.tokens().length ? (await api.mine(slug, store.tokens())).packages : [];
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

  show(page(
    h('section.card.batch-hero', {}, heroArt(),
      h('div.card-head', {}, h('div', {}, h('h1', {}, b.canteen), h('div.muted', {}, `第 ${b.round} 批 · ${b.code}`)),
        h('span.right', {}, h('span.tag', { class: b.pledgeStatus === '进行中' ? 'pickup' : 'ok' }, b.pledgeStatus === '进行中' ? '正在筹集' : b.pledgeStatus))),
      h('div.meta', {}, b.beneficiaries ? h('span', {}, '受益长辈 ', h('b', {}, b.beneficiaries), ' 位') : null,
        b.arriveWindow ? h('span', {}, '建议寄达 ', h('b', {}, b.arriveWindow)) : null, b.deadline ? h('span', {}, '截止 ', h('b', {}, b.deadline)) : null)),
    shipTo(b.recipient),
    h('section.card', {},
      h('div', {}, h('h2.ico-title', {}, icon('heart-handshake', 22), '还差多少'), h('p.small.muted', { style: 'margin-top:4px' }, '按认捐算；「食堂已收到」是清点、核对过的数')),
      h('div', {}, b.demand.map(d => {
        const full = d.pledged >= d.qty; const pct = q => `${Math.min(100, d.qty ? q / d.qty * 100 : 0)}%`;
        const tip = `已认捐 ${d.pledged} / 需要 ${d.qty} ${d.unit}，食堂已收到 ${recvText(d)}`;
        return h('div.need-line', {},
          h('div.need-top', {}, h('span.name', {}, d.name), h('span.state', { class: full ? 'full' : 'short' }, full ? [icon('circle-check', 16), '已经够了'] : `还差 ${d.qty - d.pledged} ${d.unit}`)),
          h('div.meter', { role: 'img', tabindex: '0', 'data-tip': tip, 'aria-label': tip }, h('i', { style: `width:${pct(d.pledged)}` })),
          h('div.need-nums', {}, h('span', {}, '已认捐 ', h('b', {}, `${d.pledged} / ${d.qty}`), ` ${d.unit}`), h('span', {}, '食堂已收到 ', h('b', {}, recvText(d))),
            d.otherUnits.length ? h('span.other', {}, '另有 ', d.otherUnits.map(o => `${o.qty ?? '?'} ${o.unit || ''}`).join('、'), `（待折算成${d.unit}）`) : null),
          full ? enough(d.name, ew) : null);
      }))),
    h('div.stack.tight', {},
      h('button.btn.lg.block', { type: 'button', onclick: () => guard(register) }, '我寄了，登记一下'),
      h('p.small.muted', { style: 'text-align:center' }, '登记后可看包裹进度和收到照片；不登记东西也照样收。')),
    mine.length ? [h('div.section-head', {}, h('h2', {}, `我登记的包裹（${mine.length}）`)), h('div.list', {}, mine.map(p => pkgItem(p, true)))] : null,
    recover,
    h('div.section-head', {}, h('h2', {}, `这一批的包裹（${others.length}）`), h('span.sub', {}, '点一行看走到哪一步')),
    others.length ? h('div.list', {}, others.map(p => pkgItem(p))) : h('div.empty', {}, h('span.empty-ico', {}, icon('package-open', 28)), h('span.t', {}, '还没有包裹'), '寄出以后点上面的按钮登记一下，这里就能看到。'),
    b.unclaimed.length ? [h('div.section-head', {}, h('h2', {}, `无主包裹（${b.unclaimed.length}）`), h('span.sub', {}, '还没找到寄件人，看到像您寄的，可联系群主认领')),
      h('div.list', {}, b.unclaimed.map(p => pkgItem(p)))] : null,
    h('p.foot-note', {}, '示意 demo · 数据全部是编的示意样例')));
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
  const tip = h('p.note.warn', {}, '用手指在图上涂黑姓名、电话和门牌；已经遮住了就直接点下面的按钮。');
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
      h('p.foot-note', {}, '示意 demo · 请勿上传真实订单截图')),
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
    const v = ed.value();
    const profile = { name: name.value.trim(), anonymous: anon.checked, tail: tail.value.trim() };
    const r = await api.register(slug, { photoIds, note: noteText, card: v, rawCard: fromModel ? card : null, ...profile, donorToken: store.tokens()[0] });
    store.addToken(r.donorToken); store.saveProfile(profile);
    show(topbar({ title: '登记好了' }),
      page(h('div.note.ok.done-note', { 'data-celebrate': '' }, icon('circle-check', 22), h('span', {}, `登记了 ${r.packages.length} 个包裹。到站、取件、清点、核对，进度页都会更新。`)),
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
      h('section.card', {}, h('h2', {}, '留个称呼（方便给您发回执）'),
        field('称呼（进度页上显示）', name),
        h('label.check', {}, anon, h('span', {}, '匿名（进度页上显示「一位爱心人士」）')),
        field('手机尾号 4 位', tail, { optional: true }),
        h('p.small.muted', {}, '尾号用来换手机时找回回执，不会公开显示。')),
      h('p.foot-note', {}, '示意 demo · 数据全部是编的示意样例')),
    stickyBar(ok));
}

guard(home);

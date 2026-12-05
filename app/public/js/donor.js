// 捐赠人：批次链接 = 公开进度页 + 登记入口。不登录，可匿名。
import { donor as api } from './api.js';
import { h, $, mount, toast, guard, sampleBadge, maskEditor, cardEditor, statusChip } from './ui.js';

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
sampleBadge();

const STEPS = ['在路上', '待取', '已取', '已清点', '核对过'];
function pkgRow(p, mine) {
  return h('div', { class: 'box' },
    h('div', { class: 'row' },
      h('b', {}, `${p.courier || '快递'} 尾号 ${p.tail || '—'}`),
      statusChip(p.status), p.unclaimed ? h('span', { class: 'chip flag' }, '待认领') : null,
      h('span', { class: 'right muted small' }, p.who || '')),
    h('div', { class: 'small muted' }, STEPS.filter(s => p.steps[s]).map(s => `${s} ${p.steps[s]}`).join(' → '),
      p.canteenConfirmed ? ' · 食堂已确认' : ''),
    p.counted ? h('div', {}, '清点结果：', p.counted.map(i => `${i.name} ${i.qty}${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`).join('、')) : null,
    p.photos && p.photos.length ? h('div', { class: 'thumbs' }, p.photos.map(u => h('a', { href: u, target: '_blank' }, h('img', { src: u, alt: '物资照片' })))) : null,
    mine && p.receipt ? h('div', { class: 'draft' }, p.receipt) : null,
    mine && !p.receipt ? h('div', { class: 'small muted' }, '中心核对后，这里会出回执。') : null,
  );
}

async function home() {
  const b = await api.batch(slug);
  document.title = `${b.code} · ${b.canteen}（示意）`;
  const mine = store.tokens().length ? (await api.mine(slug, store.tokens())).packages : [];
  const mineIds = new Set(mine.map(p => p.id));
  const recoverBox = h('div', { class: 'box' });
  const tailInput = h('input', { inputmode: 'numeric', maxlength: 4, placeholder: '登记时留的手机尾号（4 位）' });
  recoverBox.append(h('h3', {}, '换了手机？找回自己的包裹'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }, tailInput),
      h('button', { onclick: e => guard(async () => {
        const r = await api.recover(slug, tailInput.value.trim());
        const out = recoverBox.querySelector('.found') || recoverBox.appendChild(h('div', { class: 'found' }));
        mount(out, ...(r.packages.length ? r.packages.map(p => pkgRow(p, true)) : [h('p', { class: 'muted' }, '没找到。没留尾号的，可以在下面列表里按运单尾号认出自己那一行。')]));
      }, e.target) }, '找回')));

  mount(app,
    h('h1', {}, `${b.code} · ${b.canteen}`),
    h('div', { class: 'sample-note' }, '示意：这一批的需求、包裹全部是编的样例。取件点分在几个村，demo 都当成这一批。'),
    h('div', { class: 'box' },
      h('div', { class: 'small muted' }, [b.beneficiaries ? `受益长辈 ${b.beneficiaries} 位` : null, b.arriveWindow ? `建议寄达 ${b.arriveWindow}` : null, b.deadline ? `接龙截止 ${b.deadline}` : null, `接龙${b.pledgeStatus}`].filter(Boolean).join(' · ')),
      h('div', { class: 'scroll' }, h('table', {},
        h('tr', {}, h('th', {}, '物资'), h('th', {}, '需要'), h('th', {}, '已认捐'), h('th', {}, '到了（中心核对过的）')),
        b.demand.map(d => h('tr', {},
          h('td', {}, d.name), h('td', {}, `${d.qty} ${d.unit}`),
          h('td', { class: d.pledged > d.qty ? 'over' : '' }, `${d.pledged} ${d.unit}`, d.otherUnits.length ? h('div', { class: 'small muted' }, '另有 ', d.otherUnits.map(o => `${o.qty ?? '?'} ${o.unit || ''}`).join('、'), '（单位不同，待中心定）') : null),
          h('td', {}, `${d.arrived} ${d.unit}`)))))),
    h('button', { class: 'bigbtn', style: 'width:100%;font-size:20px;padding:14px', onclick: register }, '我寄了，登记一下'),
    h('p', { class: 'small muted' }, '不登记也能捐，包裹照样收。登记了能看到自己包裹走到哪一步，核对后有回执。'),
    mine.length ? [h('h2', {}, '我登记的包裹'), mine.map(p => pkgRow(p, true))] : null,
    recoverBox,
    h('h2', {}, `这一批的包裹（${b.packages.length}）`),
    b.packages.length ? b.packages.filter(p => !mineIds.has(p.id)).map(p => pkgRow(p)) : h('p', { class: 'muted' }, '还没有包裹。'),
    b.unclaimed.length ? [h('h2', {}, '到了但还不知道是谁寄的'), h('p', { class: 'small muted' }, '是您寄的，可以联系中心认领。'), b.unclaimed.map(p => pkgRow(p))] : null,
  );
}

async function register() {
  const b = await api.batch(slug);
  const shots = []; // { editor }
  const shotsBox = h('div');
  const note = h('textarea', { placeholder: '想补充可以写一句，比如「两桶油，5 升的」（可以不写）' });
  const file = h('input', { type: 'file', accept: 'image/*', multiple: true, style: 'display:none' });
  file.addEventListener('change', async () => {
    for (const f of file.files) {
      try {
        const ed = await maskEditor(f);
        shots.push(ed);
        shotsBox.append(h('div', { class: 'box' },
          h('div', { class: 'small' }, '请看一眼姓名、电话、门牌有没有遮住。没遮住的用手指在图上涂黑。'),
          ed.canvas, h('button', { type: 'button', class: 'secondary', onclick: ed.undo }, '撤销一笔')));
      } catch (e) { toast(e.message, true); }
    }
    file.value = '';
  });
  const next = h('button', { class: 'bigbtn', style: 'width:100%;padding:14px', onclick: () => guard(async () => {
    if (!shots.length) { toast('先选一张下单或物流截图', true); return; }
    const photoIds = [];
    let card = { packages: [{}], items: [{ pkg: 0 }], uncertain: [] }; let msg = null;
    // 照片传不上（太多、存储满了）也不卡住：直接手动填
    try { for (const s of shots) photoIds.push((await api.uploadShot(slug, s.dataUrl())).photoId); }
    catch (e) { if (![413, 429, 507].includes(e.status)) throw e; return confirmCard([], card, note.value.trim(), `${e.message}。请手动填写。`, false); }
    if (b.recognizer) {
      next.textContent = '正在读截图，大约要十几秒……';
      try { card = (await api.recognize(slug, photoIds, note.value.trim())).card; } catch (e) { msg = e.message; }
    } else msg = '现在不能自动识别，请手动填写';
    confirmCard(photoIds, card, note.value.trim(), msg, !msg);
  }, next) }, '下一步');
  mount(app,
    h('h1', {}, `登记包裹 · ${b.code}`),
    h('div', { class: 'sample-note' }, '示意：demo 只用编好的示意截图（samples/ 里的 s05 等），请不要传真实截图。'),
    h('p', {}, '传下单截图或物流截图，可以一次传几张。'),
    h('button', { class: 'secondary', onclick: () => file.click() }, '选截图'), file, shotsBox, note, next,
    h('p', {}, h('a', { href: location.pathname }, '← 回到进度页')));
}

function confirmCard(photoIds, card, noteText, msg, fromModel) {
  const prof = store.profile();
  const ed = cardEditor(card);
  const name = h('input', { value: prof.name || '', placeholder: '称呼，比如「小鹿」' });
  const anon = h('input', { type: 'checkbox', style: 'width:auto', checked: prof.anonymous ? true : null });
  const tail = h('input', { value: prof.tail || '', inputmode: 'numeric', maxlength: 4, placeholder: '手机尾号 4 位（可以不留）' });
  const ok = h('button', { class: 'bigbtn', style: 'width:100%;padding:14px', onclick: () => guard(async () => {
    const v = ed.value();
    const profile = { name: name.value.trim(), anonymous: anon.checked, tail: tail.value.trim() };
    const r = await api.register(slug, { photoIds, note: noteText, card: v, rawCard: fromModel ? card : null, ...profile, donorToken: store.tokens()[0] });
    store.addToken(r.donorToken); store.saveProfile(profile);
    mount(app, h('h1', {}, '登记好了'),
      r.warnings.map(w => h('div', { class: 'sample-note' }, w)),
      r.packages.map(p => pkgRow(p, true)),
      h('p', {}, '包裹到站、取件、清点、核对，这个页面都会更新。'),
      h('a', { class: 'btn', href: location.pathname }, '回到进度页'));
  }, ok) }, '确认');
  mount(app,
    h('h1', {}, '看一眼对不对'),
    msg ? h('div', { class: 'sample-note' }, msg) : h('p', { class: 'small muted' }, '黄色的是没读准的，请核对。哪里不对点开改。'),
    ed.el,
    h('h3', {}, '怎么称呼您'),
    h('label', { class: 'field' }, h('span', {}, '称呼（公开页上显示）'), name),
    h('label', { class: 'row' }, anon, h('span', {}, '匿名，公开页上显示「一位爱心人士」')),
    h('label', { class: 'field' }, h('span', {}, '手机尾号（可以不留）'), tail),
    h('p', { class: 'small muted' }, '留了尾号，换了手机也能在进度页找回自己的包裹和回执。尾号只有中心看得到，公开页上不显示。称呼和尾号这部手机下次自动带上。'),
    ok);
}

guard(home);

// 中心：密码登录。总览（待办优先）、待处理清单、核对、批次、待发消息、志愿者链接、发布新批次。
// 电脑上铺开；手机上宽表变卡片，不横向截断。
import { center as api } from './api.js';
import { icon, logo, tile } from './icons.js';
import { h, $, mount, toast, clearToast, guard, demoBar, copy, uiIcon, statusTag, flagTags, confirmSheet, sheet, picker, field, qtyText, itemText, pkgName } from './ui.js';

// 食堂已收到：同单位的加总；单位不同的（比如需求按枚、收到 1 盒）原样列出
const recvText = l => [l.arrived || !l.arrivedOther.length ? `${l.arrived} ${l.unit}` : null,
  ...l.arrivedOther.map(o => `${o.qty ?? '?'} ${o.unit || ''}${o.spec ? `（${o.spec}）` : ''}`)].filter(Boolean).join(' + ');

const app = $('#app');
demoBar('示意页面 · 所有食堂与包裹数据均为演示样例');
let ME = null;

// ---------- 骨架：左侧白色浮层侧栏（照样张 C1）；手机上收成顶部一行，点菜单展开 ----------
const logout = () => guard(async () => { await api.logout(); location.hash = '#/'; location.reload(); });
function side(cur) {
  const b = (ME && ME.badges) || {};
  const link = (href, ico, text, badge, soft, ext) => h('a.nav-link', { href, class: cur === href ? 'on' : '', target: ext ? '_blank' : null, rel: ext ? 'noopener' : null },
    icon(ico, 20), text, badge ? h('span.nav-badge', { class: soft ? 'soft' : '' }, badge) : null);
  const menu = h('button.btn.ghost.side-menu', { type: 'button', 'aria-label': '菜单', 'aria-expanded': 'false', onclick: () => menu.setAttribute('aria-expanded', String(el.classList.toggle('open'))) },
    icon('menu', 24), b.todo ? h('span.dot', { 'aria-hidden': 'true' }) : null);
  const el = h('aside.side', {},
    h('div.side-top', {}, h('a.brand-name', { href: '#/' }, logo(38), '长辈食堂 · 中心'), menu),
    h('div.side-body', { onclick: e => { if (e.target.closest('a')) el.classList.remove('open'); } },
      h('a.btn.side-new', { href: '#/new' }, icon('plus', 18), '发布新批次'),
      h('nav.side-nav', {}, link('#/', 'house', '总览'), link('#/lists', 'clipboard-list', '待处理', b.todo), link('#/lists/handled', 'square-check', '处理过的'), link('#/search', 'package-search', '查找包裹'),
        link('#/drafts', 'message-circle', '待发消息', b.drafts, true), link('#/people', 'users', '志愿者'), link('/', 'gift', '募捐广场', null, false, true)),
      h('div.side-foot', {}, h('button.nav-link', { type: 'button', onclick: logout }, icon('log-out', 20), '退出'))));
  return el;
}
let lastCur = '#/';
const show = (cur, ...kids) => layout(cur, null, kids);
// rail：总览的「最近处理」。宽屏时和侧栏一样是 .shell 的一列，滚到底也和侧栏上下对齐
const layout = (cur, rail, kids) => {
  lastCur = cur;
  clearToast();
  mount(app, h('div.shell', { class: rail ? 'has-rail' : null }, side(cur), h('main.page', {}, ME && ME.recognizerNote ? h('div.note.warn', {}, ME.recognizerNote) : null, kids), rail));
};
const head = (title, sub, right) => h('div.section-head', {}, h('h1', {}, title), sub ? h('span.sub', {}, sub) : null, right ? h('span.right', {}, right) : null);
const backBtn = fallback => h('button.back-btn', { type: 'button', onclick: () => (history.length > 1 ? history.back() : (location.hash = fallback)) }, '返回');
const td = (label, ...kids) => h('td', { 'data-label': label }, kids);
const empty = (t, sub, btn, ico = 'soup') => h('div.empty', {}, h('span.empty-ico', {}, icon(ico, 28)), h('span.t', {}, t), sub || null, btn || null);
const cnt = (n, hot) => h('span.cnt', { class: hot && n ? 'hot' : '' }, n);
const pkgTitle = p => `${p.courier || '快递'} ${p.waybill || '（无运单号）'}`;
const deskArr = () => h('span.arr.desk-arr', { 'aria-hidden': 'true' }, '›');
const clickRow = (href, ...cells) => h('tr.click', {
  tabindex: '0',
  onclick: e => { if (!e.target.closest('a,button')) location.hash = href; },
  onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); location.hash = href; } },
}, cells);
// 待处理清单的卡片：左上角柔色图标底托分类（red 没人取、amber 对不上、slate 待认领）
const listCard = (tone, ico, href, ...kids) => h('section.card.list-card.has-tile', {
  tabindex: '0',
  onclick: e => { if (e.target.closest('a,button,.draft-text') || (window.getSelection && String(window.getSelection()))) return; location.hash = href; },
  onkeydown: e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); location.hash = href; } },
}, tile(ico, `sm ${tone}`), h('div.list-body', {}, kids));

async function login() {
  const pw = h('input', { type: 'password', placeholder: '中心密码', autocomplete: 'current-password' });
  const go = e => guard(async () => { await api.login(pw.value); await route(); }, e && e.currentTarget);
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  mount(app, h('main.page', {}, h('section.card.login-card', {},
    h('div.brand-name', {}, logo(40), '长辈食堂 · 中心'),
    field('中心密码', pw), h('button.btn.block', { type: 'button', onclick: go }, '登录'),
    h('p.small.faint', {}, '示意页面 · 数据全部是编的示意样例'))));
  pw.focus();
}

// ---------- 总览（照样张 C1）：待办四卡、进行中的批次；右栏「最近处理」（窄屏放到最下面） ----------
async function overview() {
  const [o, L, H] = await Promise.all([api.overview(), api.lists(), api.handled()]);
  const toVerify = o.batches.reduce((n, b) => n + b.counted - b.verified, 0);
  const verifyBatches = o.batches.filter(b => b.counted > b.verified), verifyBatch = verifyBatches[0];
  const nMis = L.mismatch.filter(p => p.flags.includes('数量对不上')).length, nProb = L.mismatch.filter(p => p.flags.includes('有问题')).length;
  const oldest = L.noPickup[0];
  // 每张卡：柔色图标底托 + 大数字 + 名字 + 一行说明，点了去处理
  const todo = (tone, ico, lbl, n, desc, href) => h('a.todo-card', { href, class: n ? tone : 'zero' },
    h('div.todo-top', {}, tile(ico, n ? `lg ${tone === 'green' ? '' : tone}` : 'lg gray'), h('div.n', {}, n)),
    h('div.lbl', {}, lbl), h('div.d', {}, n ? desc : '暂时没有'));
  const canteens = new Set(o.batches.map(b => b.canteen)).size;
  layout('#/', recentCard(H.items, true), [
    h('div.ov', {},
      h('div.ov-main', {},
        h('section.card.todo-wrap', {}, h('h2', {}, '现在要处理'), h('div.todo-grid', {},
          todo('red', 'truck', '到站满 3 天没人取', L.noPickup.length, oldest ? `${oldest.pickup_place || '取件点'}最早一件已放 ${oldest.days} 天` : '已到站 3 天以上，还没人取', '#/lists/nopickup'),
          todo('amber', 'triangle-alert', '对不上 / 有问题', L.mismatch.length, [nMis ? `${nMis} 件数量对不上` : null, nProb ? `${nProb} 件驿站没找到或有问题` : null].filter(Boolean).join('，'), '#/lists/mismatch'),
          todo('slate', 'package-search', '无主包裹待认领', L.unclaimed.length, '没人登记的包裹，定一下归哪一批', '#/lists/unclaimed'),
          todo('green', 'clipboard-check', '已清点待核对', toVerify, verifyBatches.length > 1 ? `分在 ${verifyBatches.length} 批里，点了先看 ${verifyBatch.code}` : '食堂已确认收到，核对后出回执', verifyBatch ? `#/batch/${verifyBatch.id}/packages/verify` : '#/'))),
        o.unassignedPackages ? h('div.note.warn', {}, `还有 ${o.unassignedPackages} 个包裹没定是哪一批，核对时会让您选。`) : null,
        o.batches.length ? h('section.card.flush', {},
          h('div.card-title', {}, h('h2', {}, '进行中的筹物批次'), h('span.sub', {}, `${o.batches.length} 批 · ${canteens} 家食堂`)),
          h('table.table.cards', {},
            h('thead', {}, h('tr', {}, ['食堂 / 批次号', '物资（已认捐 / 需要）', '包裹进度（每步现在几件）', ''].map((t, i) => h('th', { class: i === 3 ? 'r' : '' }, t)))),
            h('tbody', {}, o.batches.map(b => {
              const issues = b.lists.noPickup + b.lists.mismatch + b.lists.unclaimed + b.pickedNotCounted;
              return clickRow(`#/batch/${b.id}`,
                td('', h('div.batch-row-name', {}, tile('canteen', 'sm'), h('div', { style: 'min-width:0' }, h('div.strong', {}, b.canteen),
                  h('div.sub', {}, `批次：${b.code} · 第 ${b.round} 轮${b.pledgeStatus === '进行中' ? '' : ` · 接龙${b.pledgeStatus}`}`),
                  issues ? h('div.tags', { style: 'margin-top:6px' },
                    b.lists.noPickup ? h('span.tag.issue', {}, `没人取 ${b.lists.noPickup}`) : null,
                    b.lists.mismatch ? h('span.tag.mismatch', {}, `对不上 ${b.lists.mismatch}`) : null,
                    b.lists.unclaimed ? h('span.tag.unclaimed', {}, `待认领 ${b.lists.unclaimed}`) : null,
                    b.pickedNotCounted ? h('span.tag.issue', { 'data-tip': '已取超过 2 天还没清点', tabindex: '0' }, `超时未清点 ${b.pickedNotCounted}`) : null) : null))),
                td('物资', h('div.need-pills', {}, b.lines.map(l => {
                  const tip = `已认捐 ${l.pledged} / 需要 ${l.qty} ${l.unit}，食堂已收到 ${l.arrived ?? 0} ${l.unit}${l.otherUnits ? `；另有 ${l.otherUnits} 条认捐单位不同，没算进来，进批次页可以算进去` : ''}`;
                  return h('span.need-pill', { class: l.pledged >= l.qty ? 'full' : 'short', tabindex: '0', 'data-tip': tip, 'aria-label': tip },
                    `${l.name} ${l.pledged}/${l.qty} ${l.unit}`, l.pledged >= l.qty ? ' · 已满' : '', l.otherUnits ? `（${l.otherUnits} 条单位不同）` : '');
                }))),
                td('', dots(b)),
                h('td.r.act', {}, h('a.btn.sm', { href: `#/batch/${b.id}` }, '进入', deskArr())));
            })))) : empty('还没有批次', '发布一批以后，捐赠人链接和筹物通知会自动写好。', h('a.btn', { href: '#/new' }, '＋ 发布新批次')),
        canteenTotals(o.canteenTotals, o.batches)),
      recentCard(H.items)),
    usageFooter(o.usage)]);
}
// 右栏「最近处理」（条目样式借样张 C2）：取「处理过的」最近 6 条，时间 + 一句话 + 右上角小胶囊，点了看这个包裹
const RECENT_KIND = [[/^认领/, '认领', 'green'], [/^核对/, '核对', 'green'], [/^清除/, '解决', 'amber'], [/^(代标|取走)/, '取走', '']];
function recentCard(items, rail = false) {
  const n = new Date(); const bj = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' }).formatToParts(n);
  const today = `${+bj.find(x => x.type === 'month').value}-${+bj.find(x => x.type === 'day').value}`;
  return h('aside.card.recent', { class: rail ? 'rail' : 'inline' }, h('h2', {}, '最近处理'),
    items.length ? h('div.recent-list', {}, items.slice(0, 6).map(x => {
      const k = RECENT_KIND.find(([re]) => re.test(x.what[0])) || [null, '处理', ''];
      const [day, time] = x.at.split(' ');
      return h('a.recent-item', { href: `#/pkg/${x.pkg.id}` },
        h('div.ri-top', {}, h('span', {}, day === today ? time : x.at), h('span.pill', { class: k[2] }, k[1])),
        h('div.ri-t', {}, `${x.who} ${x.what.join('；')}`),
        h('div.ri-s', {}, [x.pkg.canteen, pkgTitle(x.pkg)].filter(Boolean).join(' · ')));
    })) : h('p.small.muted', {}, '最近 30 天还没有处理过的。'),
    h('a.recent-all', { href: '#/lists/handled' }, '全部 ', h('span.arr', { 'aria-hidden': 'true' }, '›')));
}
// 各食堂累计：只算核对过的实收；单位不同的分开列，不换算
function canteenTotals(rows, batches = []) {
  if (!rows || !rows.length) return null;
  return h('section.card.flush', {}, h('div.card-title', {}, h('h2', {}, '各食堂累计'), h('span.sub', {}, '实收只算中心核对过的包裹；单位不同的分开列，不换算')),
    h('table.table.cards', {},
      h('thead', {}, h('tr', {}, ['食堂', '批次数', '核对过的包裹', '实收合计', '最近一批'].map((t, i) => h('th', { class: i && i !== 3 ? 'r' : '' }, t)))),
      h('tbody', {}, rows.map(c => {
        const latest = batches.find(b => b.canteen === c.canteen);
        const cells = [
          td('食堂', h('b', {}, c.canteen)), h('td.r.num', { 'data-label': '批次数' }, c.batches), h('td.r.num', { 'data-label': '已核对包裹' }, c.verified),
          td('实收合计', c.items.length ? h('div.need-pills', {}, c.items.map(i => h('span.need-pill', {}, itemText(i)))) : h('span.faint', {}, '还没有')),
          h('td.r.num', { 'data-label': '最近一批' }, c.lastDate || '—', latest ? deskArr() : null),
        ];
        return latest ? clickRow(`#/batch/${latest.id}`, ...cells) : h('tr', {}, cells);
      }))));
}
// 包裹进度：五步每步一个圆点，点下面写这一步现在有几件（0 件是空心）。
// 一批里的包裹各在不同的步，所以不画成「整批走到了哪一步」，点之间的线也不填色
function dots(b) {
  const parts = [['在路上', b.packages - b.waiting - b.picked], ['待取', b.waiting], ['已取', b.picked - b.counted], ['已清点', b.counted - b.verified], ['已核对', b.verified]];
  return h('div.dots-wrap', {}, h('div.dots-total', {}, `共 ${b.packages} 件`),
    h('div.dots', { role: 'img', 'aria-label': parts.map(([t, n]) => `${t} ${n} 件`).join('，') },
      parts.map(([t, n]) => h('span.dot-step', { class: n ? 'has' : '' }, h('i'), t, h('b', {}, n)))));
}
function usageFooter(u) {
  const t = u.today;
  const hot = u.configured && (t.count >= u.perDay * 0.9 || t.public >= u.publicPerDay * 0.9);
  return h('footer.sys-footer', {}, h('span', {}, '示意页面 · 数据全部是编的示意样例'),
    h('span', {}, u.configured ? h('span', { class: hot ? 'hot' : '', title: `WorkBuddy ${u.model}；到了上限就关掉识别、改成手动填写，第二天恢复` },
      `今日看图识别 ${t.count} / ${u.perDay} 次（捐赠人 ${t.public} / ${u.publicPerDay}，没读成 ${t.count - t.ok}）· 积分 ${t.credits}`) : '看图识别没配置，截图都要手动填写',
    ' · ', h('span', { class: u.diskMb >= u.diskMaxMb * 0.9 ? 'hot' : '' }, `存储 ${u.diskMb} / ${u.diskMaxMb} MB`)));
}

// ---------- 发布新批次 ----------
async function newBatch() {
  const cs = await api.canteens();
  const sel = h('select', {}, cs.map(c => h('option', { value: c.id }, c.name)));
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const date = h('input', { type: 'date', value: today });
  const ben = h('input', { inputmode: 'numeric', placeholder: '比如 36' });
  const win = h('input', { placeholder: '比如 12月3日–12月8日' });
  const dl = h('input', { type: 'date' });
  // 特殊任务（新食堂开业、重阳节这类）：打开后填标题，截止日期变成必填；广场上排在日常筹物前面
  const sp = h('input', { type: 'checkbox' });
  const title = h('input', { maxlength: 30, placeholder: '比如 新食堂开业：先备齐调料和大米' });
  const story = h('input', { maxlength: 80, placeholder: '一句话说为什么，比如 22 位长辈下周起在村里吃上热饭' });
  const spBox = h('div.stack.tight.hidden', {}, field('任务标题（30 字内）', title), field('一句话缘由（80 字内）', story, { optional: true }));
  const dlField = field('接龙截止日期', dl, { optional: true });
  sp.addEventListener('change', () => {
    spBox.classList.toggle('hidden', !sp.checked);
    mount(dlField.querySelector('.label'), '接龙截止日期', sp.checked ? null : h('span.opt', {}, '（选填）'));
  });
  const info = h('p.small.muted');
  const rName = h('input', { placeholder: '比如 王老师' }), rPhone = h('input', { inputmode: 'tel', placeholder: '手机或座机' }), rAddr = h('input', { placeholder: '服务点的收件地址' });
  let lastCanteen = null;
  const syncInfo = () => {
    const c = cs.find(x => x.id === +sel.value); if (!c) return;
    const v = c.volunteers[0];
    // 换了食堂才重填收件信息（默认用这家食堂上一批的；第一批用食堂地址和志愿者）
    if (lastCanteen !== c.id) { lastCanteen = c.id; const r = c.recvDefault || {}; rName.value = r.name || ''; rPhone.value = r.phone || ''; rAddr.value = r.address || ''; }
    mount(info, `志愿者：${v ? v.name : '还没有（去「志愿者」页生成）'}`,
      date.value ? h('span', { style: 'margin-left:12px' }, '批次编号：', h('b', {}, `${c.short}${date.value.slice(5, 7)}${date.value.slice(8, 10)}`)) : null);
  };
  sel.addEventListener('change', syncInfo); date.addEventListener('input', syncInfo);
  const rows = h('div.stack.tight');
  const addRow = (n = '', q = '', u = '') => {
    const r = h('div.row.demand.edit-row', {}, h('input.grow', { value: n, placeholder: '品名，如 米' }), h('input', { value: q, placeholder: '数量', inputmode: 'decimal', style: 'width:96px' }),
      h('input', { value: u, placeholder: '单位', style: 'width:84px' }), h('button.btn.ghost.sm', { type: 'button', onclick: () => r.remove() }, '删'));
    rows.append(r);
  };
  addRow(); addRow(); addRow();
  show('#/new', head('发布新批次'),
    h('section.card.narrow', {},
      h('h2', {}, '基本信息'),
      h('div.grid-3', {}, field('选择食堂', sel), field('筹集日期', date), field('受益长辈人数', ben)), info,
      h('label.check', {}, sp, h('span', {}, h('b', {}, '这是特殊任务'), h('span.small.muted', {}, '　新食堂开业、重阳节这类，在募捐广场上排在前面'))),
      spBox,
      h('hr.divider'),
      h('div.row', {}, h('h2', {}, '寄到哪'), h('span.small.muted', {}, '会公开在捐赠人页面上，也写进筹物通知。默认带上这家食堂上一批的。')),
      h('div.grid-2', {}, field('收件人', rName), field('收件电话', rPhone)), field('收件地址', rAddr),
      h('hr.divider'),
      h('div.row', {}, h('h2', {}, '需要的物资'), h('button.btn.ghost.sm', { type: 'button', style: 'margin-left:auto', onclick: () => { mount(rows); addRow('油', 5, '桶'); addRow('米', 200, '斤'); addRow('鸡蛋', 300, '枚'); ben.value = '36'; date.value = `${d.getFullYear()}-12-01`; syncInfo(); } }, '演示用：填入示例需求')),
      rows, h('div', {}, h('button.btn.secondary.sm', { type: 'button', onclick: () => addRow() }, '＋ 加一行')),
      h('hr.divider'),
      h('h2', {}, '时间安排'),
      h('div.grid-2', {}, field('建议寄达时段', win), dlField),
      h('div.row', { style: 'margin-top:8px' }, h('button.btn', { type: 'button', onclick: e => guard(async () => {
        const demand = [...rows.querySelectorAll('.demand')].map(r => { const [n, q, u] = r.querySelectorAll('input'); return { name: n.value.trim(), qty: q.value.trim(), unit: u.value.trim() }; }).filter(x => x.name);
        if (sp.checked && !title.value.trim()) { title.focus(); toast('特殊任务要写一个标题', true); return; }
        if (sp.checked && !dl.value) { dl.focus(); toast('特殊任务要选接龙截止日期', true); return; }
        const r = await api.createBatch({ canteenId: +sel.value, collectDate: date.value, beneficiaries: ben.value.trim(), demand, arriveWindow: win.value.trim(), deadline: dl.value,
          kind: sp.checked ? '特殊' : '日常', title: title.value.trim(), story: story.value.trim(),
          recv: { name: rName.value.trim(), phone: rPhone.value.trim(), address: rAddr.value.trim() } });
        history.pushState(null, '', `#/batch/${r.id}`); await route(); toast(`已发布 ${r.code}`);
      }, e.currentTarget) }, '发布这一批'), h('span.small.muted', {}, '发布后自动生成捐赠人链接和筹物通知'))));
  syncInfo();
}

// ---------- 批次 ----------
async function batch(id, tab = 'progress', filter = 'all') {
  const d = await api.batch(id);
  const b = d.batch;
  const unsent = d.drafts.filter(x => !x.sent_at).length;
  const tabs = [['progress', '物资进度', null], ['packages', '全部包裹', d.packages.length], ['pledges', '认捐明细', d.pledges.length], ['drafts', '本批待发消息', unsent]];
  const linkBtn = h('button.btn', { type: 'button', onclick: e => copy(b.link, e.currentTarget, '已复制，发到群里吧') }, uiIcon('copy', 16), '复制捐赠人链接');
  let body;
  if (tab === 'packages') body = pkgTab(id, d.packages, filter);
  else if (tab === 'pledges') body = pledgeTab(d);
  else if (tab === 'drafts') body = d.drafts.length ? h('div.stack', {}, d.drafts.map(draftCard)) : empty('这一批还没有消息', '核对过的包裹会写好回执，发布时会写好筹物通知。');
  else body = progressTab(id, d);
  const sumBtn = h('button.btn.secondary', { type: 'button', onclick: e => guard(async () => {
    const r = await api.summaryDraft(id);
    location.hash = `#/batch/${id}/drafts`; toast(r.updated ? '累计公示更新了，在「本批待发消息」里' : '累计公示写好了，在「本批待发消息」里');
  }, e.currentTarget) }, '出累计公示');
  show('',
    h('section.card', {}, h('div.card-head', {},
      h('div.batch-row-name', {}, tile('canteen', 'lg'), h('div', {}, h('h1', {}, b.canteen), h('div.muted', {}, `${b.code} · 第 ${b.round} 轮 · 接龙${b.pledge_status}`))),
      h('div.right', {}, linkBtn, h('a.btn.secondary', { href: b.link, target: '_blank' }, '打开进度页'), sumBtn)),
      kindRow(id, b), recvRow(id, b)),
    h('nav.tabs', {}, tabs.map(([k, t, n]) => h('a', { href: `#/batch/${id}/${k}`, class: tab === k ? 'on' : '' }, t, n != null ? cnt(n, k === 'drafts') : null))),
    body);
}
// 日常 / 特殊任务、标题、缘由、截止日期：公开在募捐广场和批次页上；改了没发的筹物通知跟着改
function kindRow(id, b) {
  const edit = () => guard(async () => {
    const sp = h('input', { type: 'checkbox', checked: b.kind === '特殊' ? true : null });
    const t = h('input', { value: b.title || '', maxlength: 30 }), st = h('input', { value: b.story || '', maxlength: 80 });
    const dl = h('input', { value: b.deadline || '', placeholder: '比如 2026-12-20' });
    const box = h('div.stack.tight', { class: b.kind === '特殊' ? '' : 'hidden' }, field('任务标题（30 字内）', t), field('一句话缘由（80 字内）', st, { optional: true }));
    sp.addEventListener('change', () => box.classList.toggle('hidden', !sp.checked));
    const ok = await sheet({ title: '改任务信息', text: '会公开在募捐广场和捐赠人页面上。还没发的筹物通知会跟着改。',
      body: h('div.stack.tight', {}, h('label.check', {}, sp, h('span', {}, '这是特殊任务')), box, field('接龙截止日期', dl, { help: '特殊任务必填。过了这天就不能在网上认捐，登记照常' })),
      actions: [{ text: '保存', value: true }, { text: '取消', kind: 'secondary', value: false }] });
    if (!ok) return;
    const r = await api.setMeta(id, { kind: sp.checked ? '特殊' : '日常', title: t.value.trim(), story: st.value.trim(), deadline: dl.value.trim() });
    await route(); toast(r.changed ? '改好了' : '没有改动');
  });
  return h('div.row.recv-row', {}, h('span.muted', {}, '任务：'),
    h('span.grow', {}, b.kind === '特殊' ? [h('span.tag.pickup', {}, '特殊任务'), ' ', h('b', {}, b.title || ''), b.story ? h('span.muted', {}, `　${b.story}`) : null] : '日常筹物',
      h('span.muted', {}, b.deadline ? `　截止 ${b.deadline}` : '　没写截止日期')),
    h('button.btn.ghost.sm', { type: 'button', onclick: edit }, '修改'));
}
// 寄到哪：公开在捐赠人页面上；中心随时能改，没发的筹物通知跟着改
function recvRow(id, b) {
  const edit = () => guard(async () => {
    const n = h('input', { value: b.recv_name || '' }), p = h('input', { value: b.recv_phone || '', inputmode: 'tel' }), a = h('input', { value: b.recv_address || '' });
    const ok = await sheet({ title: '改收件信息', text: '会公开在捐赠人页面上。还没发的筹物通知会跟着改。', body: h('div.stack.tight', {}, field('收件人', n), field('收件电话', p), field('收件地址', a)),
      actions: [{ text: '保存', value: true }, { text: '取消', kind: 'secondary', value: false }] });
    if (!ok) return;
    const r = await api.setRecv(id, { name: n.value.trim(), phone: p.value.trim(), address: a.value.trim() });
    await route(); toast(r.changed ? '改好了' : '没有改动');
  });
  return h('div.row.recv-row', {}, h('span.muted', {}, '寄到：'),
    b.recv_address ? h('span.grow', {}, [b.recv_name, b.recv_phone, b.recv_address].filter(Boolean).join('　')) : h('span.grow.t-orange', {}, '还没填收件信息，捐赠人页面上不显示寄到哪'),
    h('button.btn.ghost.sm', { type: 'button', onclick: edit }, b.recv_address ? '修改' : '填写'));
}
function progressTab(id, d) {
  const importBox = h('div.stack');
  return h('div.stack', {},
    h('section.card.flush', {}, h('table.table.cards', {},
      h('thead', {}, h('tr', {}, ['物资', '需要', '已认捐', '还差', '食堂已收到'].map((t, i) => h('th', { class: i ? 'r' : '' }, t)))),
      h('tbody', {}, d.summary.lines.map(l => {
        const tip = `已认捐 ${l.pledged} / 需要 ${l.qty} ${l.unit}，食堂已收到 ${recvText(l)}`;
        const pct = `${Math.min(100, l.qty ? l.pledged / l.qty * 100 : 0)}%`;
        return [h('tr', {},
          td('物资', h('div.stack.tight', { style: 'gap:6px' }, h('b', {}, l.name),
            h('div.meter.desk-meter', { style: 'max-width:180px', role: 'img', tabindex: '0', 'data-tip': tip, 'aria-label': tip }, h('i', { style: `width:${pct}` })))),
          h('td.r.num', { 'data-label': '需要' }, `${l.qty} ${l.unit}`),
          h('td.r.num', { 'data-label': '已认捐' }, `${l.pledged} ${l.unit}`),
          h('td.r.num', { 'data-label': '还差' }, l.over ? h('span.t-green', {}, `已满（多 ${l.over} ${l.unit}）`) : l.short ? h('span.t-red', {}, `${l.short} ${l.unit}`) : h('span.t-green', {}, '已满')),
          h('td.r.num', { 'data-label': '已收到' }, recvText(l))),
        l.otherUnits.map(o => otherUnitRow(o, l))];
      }),
      d.summary.unmatched.length ? h('tr.warn-row', {}, h('td', { colspan: 5 }, '没对上需求的认捐：', d.summary.unmatched.map(itemText).join('、'))) : null))),
    h('section.card', {},
      h('div.card-head', {}, h('h2', {}, '导入接龙'), h('span.right.small.muted', {}, '在线表里选中几行（带表头）复制粘贴，或者粘群里的接龙文字')),
      importForm(id, importBox), importBox));
}
// 认捐的单位和需求不一样（需求按斤，有人认捐 2 袋）：先不算进进度，中心知道每袋多少就填上算进去，不知道可以不管
function otherUnitRow(o, l) {
  const what = `${o.qty ?? ''} ${o.unit || ''}${o.item}${o.spec ? `（${o.spec}）` : ''}`.trim();
  const save = async (n, btn) => guard(async () => { await api.convert(o.id, n); await route(); toast(`已算进进度。以后这家食堂再有人按${o.unit}认捐，会提示这个数`); }, btn);
  const n = h('input', { style: 'width:72px', inputmode: 'decimal', 'aria-label': `1 ${o.unit} 是多少${l.unit}` });
  return h('tr', {}, h('td', { colspan: 5 }, h('div.note.stack.tight', {},
    o.qty == null || !o.unit
      ? h('div', {}, `还有一条「${what}」没写清数量，没算进上面的数，可以问一下捐赠人。`)
      : [h('div', {}, `还有 ${what}没算进上面的数：这里按${l.unit}算，这条写的是${o.unit}。`),
        h('div.row', {}, o.suggest ? h('button.btn.outline.sm', { type: 'button', onclick: e => save(o.suggest.n, e.currentTarget) }, o.suggest.text) : null,
          h('span.row', { style: 'gap:8px' }, `1 ${o.unit} 是`, n, l.unit, h('button.btn.sm', { type: 'button', onclick: e => save(n.value, e.currentTarget) }, '算进去'))),
        h('div.small.muted', {}, `不知道每${o.unit}多少${l.unit}可以先不填，不影响收货；到了以后食堂清点按实收记。`)])));
}
function importForm(id, out) {
  const ta = h('textarea', { placeholder: '粘到这里', style: 'min-height:120px' });
  return h('div.stack.tight', {}, ta,
    h('div.row', {},
      h('button.btn', { type: 'button', onclick: e => guard(async () => { const r = await api.importPreview(id, ta.value); importPreview(id, r, out); }, e.currentTarget) }, '识别内容'),
      h('span.grow'),
      h('button.btn.ghost.sm', { type: 'button', onclick: () => guard(async () => { ta.value = await (await fetch('/static/demo/s13_sheet.tsv')).text(); }) }, '演示用：粘贴示意在线表'),
      h('button.btn.ghost.sm', { type: 'button', onclick: () => guard(async () => { ta.value = await (await fetch('/static/demo/s14_chat.txt')).text(); }) }, '演示用：粘贴示意群聊')));
}
function importPreview(id, r, out) {
  if (r.kind === 'chat') {
    const rows = r.rows.length ? r.rows : [];
    const tbody = h('tbody');
    const add = (x = { donor: '', item: '', qty_raw: '', qty: '', unit: '', spec: '', uncertain: [], change: '新增' }) => {
      // 可能和网上认捐重复的：标橙，默认不导入，中心勾上才导
      if (x.dupWeb) x.skip = true;
      const tr = h('tr', { class: x.dupWeb ? 'warn-row' : '' }, [['donor', '捐赠人'], ['item', '物品'], ['qty', '数量'], ['unit', '单位'], ['spec', '规格']].map(([k, l]) => {
        const inp = h('input', { value: x[k] ?? '', class: x.uncertain.includes(k) ? 'warn' : null });
        inp.addEventListener('input', () => { x[k] = inp.value.trim(); inp.classList.remove('warn'); x.uncertain = x.uncertain.filter(u => u !== k); });
        return td(l, inp);
      }), h('td.act', {}, x.dupWeb ? dupCheck(x) : null, h('button.btn.ghost.sm', { type: 'button', onclick: () => { rows.splice(rows.indexOf(x), 1); tr.remove(); } }, '删')));
      tbody.append(tr); if (!rows.includes(x)) rows.push(x);
    };
    rows.slice().forEach(add);
    if (!rows.length) add();
    mount(out, h('div.stack', {},
      r.error ? h('div.note.warn', {}, r.error) : h('p.small.muted', {}, `读成下面几条认捐（${Math.round(r.ms / 1000)} 秒${r.credits != null ? `，${r.credits} 积分` : ''}）。标橙的没读准，请原位改，点「确认导入」才算数。`),
      h('div.card.flush', {}, h('table.table.cards', {}, h('thead', {}, h('tr', {}, ['捐赠人', '物品', '数量', '单位', '规格', ''].map(t => h('th', {}, t)))), tbody)),
      h('div.row', {}, h('button.btn.secondary.sm', { type: 'button', onclick: () => add() }, '＋ 加一行'),
        h('button.btn', { type: 'button', onclick: e => guard(async () => {
          const clean = rows.filter(x => (x.donor || x.item) && !x.skip).map(x => ({ ...x, qty_raw: x.qty_raw || `${x.qty}${x.unit || ''}${x.spec ? '（' + x.spec + '）' : ''}`, raw_line: '群里文字' }));
          const c = await api.importCommit(id, { source: 'chat', rows: clean });
          await route(); toast(`导入 ${c.added} 条`);
        }, e.currentTarget) }, '确认导入'))));
    return;
  }
  const picks = r.groups.map(g => ({ g, on: g.matchesBatch }));
  mount(out, h('div.stack', {},
    h('p', {}, `这张表里有 ${r.groups.length} 组：`, r.groups.map(g => `${g.canteen} ${g.date}`).join('、'), '。「寄送地址和收件人」那一列不导入。'),
    h('p.small.muted', {}, '标橙的格子没读准，可以直接改；改的是导入的记录，在线表本身不变。以后表里这一行没动过，再粘一次会标「已导入」，不会盖掉你改的。'),
    picks.map(pk => {
      const g = pk.g;
      const cb = h('input', { type: 'checkbox', checked: pk.on ? true : null });
      cb.addEventListener('change', () => { pk.on = cb.checked; });
      const news = g.rows.filter(x => x.change !== '已导入');
      return h('div.card', {}, h('label.check', {}, cb, h('b', {}, `${g.canteen} ${g.date}`), h('span.muted', {}, g.matchesBatch ? '（就是这一批）' : '（不是这家食堂，demo 不导入）')),
        g.totalWarning ? h('div.note.warn', {}, g.totalWarning) : h('div.small.muted', {}, `合计 ${g.computedTotal}，和表格里的「已填数量合计」一致`),
        g.newDemand.length ? h('div.small', {}, '这批的需求里还没有：', g.newDemand.map(x => `${x.name} ${x.raw}`).join('、'), '，导入时一起加进需求。') : null,
        h('div.card.flush', {}, h('table.table.cards', {}, h('thead', {}, h('tr', {}, ['', '捐赠人', '物品', '表里写的', '数量', '单位', '规格'].map(t => h('th', {}, t)))),
          h('tbody', {}, g.rows.map(sheetRow)))),
        g.removed.length ? h('div.note.bad', {}, '表格里删掉了：', g.removed.map(x => `${x.donor} ${x.item} ${x.qty_raw}`).join('、'), '，确认后从认捐里去掉。') : null,
        h('div.small.muted', {}, `新增或改动 ${news.length} 行，已导入过 ${g.rows.length - news.length} 行（不会重复记）。`));
    }),
    h('div', {}, h('button.btn', { type: 'button', onclick: e => guard(async () => {
      const on = picks.filter(p => p.on).map(p => p.g);
      if (on.some(g => !g.matchesBatch)) { toast('不是这家食堂的组，demo 还不能当场新建批次，请取消勾选', true); return; }
      const c = await api.importCommit(id, { source: 'table', rows: on.flatMap(g => g.rows.filter(x => !x.skip)), removeIds: on.flatMap(g => g.removed.map(x => x.id)), newDemand: on.flatMap(g => g.newDemand) });
      await route(); toast(`新增 ${c.added}，改动 ${c.changed}，去掉 ${c.removed}`);
    }, e.currentTarget) }, '确认导入'))));
}
// 在线表预览的一行：没导入过的行，捐赠人、物品、数量、单位、规格都能原位改（表里写的原文留着对照）。
// 再粘同一张表时按原文判断改没改，所以表里没动过的行标「已导入」，不会盖掉这里改的
function sheetRow(x) {
  if (x.dupWeb) x.skip = true;
  const tag = h('td', {}, h('span.tag', { class: x.change === '已导入' ? 'ok' : 'pickup' }, x.change), x.dupWeb ? dupCheck(x) : null);
  const raw = td('表里写的', x.qty_raw, x.oldQty ? h('span.muted', {}, `（原来 ${x.oldQty}）`) : null);
  const cls = x.uncertain.length || x.dupWeb ? 'warn-row' : '';
  if (x.change === '已导入') return h('tr', { class: cls }, tag, td('捐赠人', x.donor), td('物品', x.item), raw, td('数量', x.qty ?? '?'), td('单位', x.unit || ''), td('规格', x.spec || ''));
  const cell = (k, l, w) => {
    const inp = h('input', { value: x[k] ?? '', class: x.uncertain.includes(k) ? 'warn' : null, style: w ? `width:${w}` : null, 'aria-label': l, inputmode: k === 'qty' ? 'decimal' : null });
    inp.addEventListener('input', () => {
      x[k] = inp.value.trim(); inp.classList.remove('warn'); x.uncertain = x.uncertain.filter(u => u !== k);
      if (k === 'item') x.demand_idx = null; // 物品改了，导入时按新名字重新对需求
    });
    return td(l, inp);
  };
  return h('tr', { class: cls }, tag, cell('donor', '捐赠人'), cell('item', '物品'), raw, cell('qty', '数量', '72px'), cell('unit', '单位', '64px'), cell('spec', '规格'));
}
// 导入预览里「可能和网上认捐重复」的那一行：默认不勾，勾上才导入
function dupCheck(x) {
  const cb = h('input', { type: 'checkbox' });
  cb.addEventListener('change', () => { x.skip = !cb.checked; });
  return h('label.check.small.t-orange', { style: 'margin-top:4px' }, cb, h('span', {}, '可能和网上认捐重复，勾上才导入'));
}
function pkgTab(id, list, filter) {
  const F = [['all', '全部', () => true], ['verify', '待核对', p => p.status === '已清点'], ['waiting', '待取', p => p.status === '待取'],
    ['transit', '在路上', p => p.status === '在路上'], ['flag', '异常', p => p.flags.length > 0]];
  const cur = F.find(f => f[0] === filter) || F[0];
  const shown = list.filter(cur[2]);
  const normal = list.filter(p => p.normal);
  return h('div.stack', {},
    h('div.row', {}, h('div.filters.grow', {}, F.map(([k, t, fn]) => h('a.filter', { href: `#/batch/${id}/packages/${k}`, class: k === cur[0] ? 'on' : '', style: 'text-decoration:none' }, `${t} ${list.filter(fn).length}`))),
      dlBtn(api.exportUrl('packages', id))),
    cur[0] === 'verify' && normal.length ? bulkBox(id, normal) : null,
    shown.length ? h('section.card.flush', {}, h('table.table.cards', {},
      h('thead', {}, h('tr', {}, ['快递与运单', '取件点与取件码', '捐赠人', '状态', '标记', '来源', ''].map(t => h('th', {}, t)))),
      h('tbody', {}, shown.map(p => clickRow(`#/pkg/${p.id}`,
        td('快递', h('div', {}, h('div.strong', {}, p.courier || '—'), h('div.sub.mono', {}, p.waybill || '无运单号'))),
        td('取件点', h('div', {}, h('div', {}, p.pickup_place || '—'),
          h('div.sub', {}, p.pickup_code ? h('span.mono', {}, `取件码 ${p.pickup_code}`) : p.status === '在路上' ? '未到站' : p.status === '待取' ? '没有取件码' : '已取，取件码不再显示'))),
        td('捐赠人', p.who || h('span.faint', {}, '未登记')),
        td('状态', h('div', {}, statusTag(p.status), p.days != null ? h('div.sub', { class: p.days >= 3 ? 't-red' : '' }, `到了 ${p.days} 天`) : null)),
        td('标记', h('div.tags', {}, flagTags(p.flags), p.batch_candidate ? h('span.tag.pickup', {}, '待确认批次') : null)),
        td('来源', h('span.sub', {}, p.source)),
        h('td.r.act', {}, h('a.btn.sm', { href: `#/pkg/${p.id}`, class: p.status === '已清点' ? '' : 'secondary' }, p.status === '已清点' ? '去核对' : '查看', deskArr()))))))) : empty('这一类没有包裹', null, null, 'package-open'));
}
// 正常件一次核对：列出是哪几件、登记和实收各是多少，让人扫一眼再点；照片没逐张看过，先不公开
function bulkBox(id, normal) {
  const go = e => guard(async () => {
    if (!(await confirmSheet(`一次核对这 ${normal.length} 件？`, '核对后实收数出现在公开进度页，回执草稿放进「待发消息」。照片先不公开，要公开的核对后点进包裹勾选。', '确认核对'))) return;
    const r = await api.verifyNormal(id, normal.map(p => p.id));
    await route();
    toast([`已核对 ${r.verified} 件，回执写好了 ${r.receipts} 份`, r.arrival.length ? '到货清单也写好了' : null, r.skipped ? `${r.skipped} 件有了新情况，没一起核对` : null].filter(Boolean).join('；'));
  }, e.currentTarget);
  return h('section.card.bulk', {},
    h('div.ico-title', {}, tile('clipboard-check', 'sm'), h('h2', {}, `对得上的正常件 ${normal.length} 件`)),
    h('p.small.muted', {}, '有人登记，食堂清点的数和登记的一样，没有任何标记。每件列了登记和实收，扫一眼再一次核对完。'),
    h('ul.bulk-list', {}, normal.map(p => h('li', {}, h('b', {}, pkgName(p)), h('span', {}, p.who || '—'), h('span', {}, `登记 ${(p.items || []).map(itemText).join('、')} → 实收 ${(p.counted || []).map(itemText).join('、')}`)))),
    h('div.bulk-go', {}, h('button.btn', { type: 'button', onclick: go }, `一次核对这 ${normal.length} 件`),
      h('span.small.muted', {}, '照片先不公开；数量不一样、登记没写数量、有标记、没人登记的件不在这里，还是一件一件看。')));
}
const SOURCE = { table: '在线表', chat: '群里文字' };
// 网上认捐、登记时直接算进来的，乱填的：中心作废，进度跟着回落，记操作记录
async function voidPledge(p, btn) {
  if (!(await confirmSheet(`作废这条${p.source}？`, `${p.donor_name || ''} ${p.item || ''} ${p.qty_raw || ''}。作废后不再算进进度，操作记录里留一条。`, '作废', 'danger'))) return;
  await guard(async () => { await api.voidPledge(p.id); await route(); toast('已作废'); }, btn);
}
function pledgeTab(d) {
  const b = d.batch;
  return d.pledges.length ? h('section.card.flush', {}, h('table.table.cards', {},
    h('thead', {}, h('tr', {}, ['捐赠人', '物品', '数量（原文）', '读成', '对应需求', '来源', '原文', ''].map(t => h('th', {}, t)))),
    h('tbody', {}, d.pledges.map(p => {
      const web = ['网上认捐', '直接登记'].includes(p.source);
      return h('tr', { class: p.uncertain.length ? 'warn-row' : '' },
        td('捐赠人', h('b', {}, p.donor_name)), td('物品', p.item), td('数量', p.qty_raw),
        td('读成', `${p.qty ?? '?'} ${p.unit || ''}${p.spec ? '（' + p.spec + '）' : ''}${p.conv_qty != null ? ` → ${p.conv_qty}` : ''}`),
        td('对应需求', p.demand_idx != null ? b.demand[p.demand_idx]?.name : '—'),
        td('来源', web ? h('span.tag.picked', {}, p.source === '直接登记' ? '登记时直接买的' : '网上认捐') : SOURCE[p.source] || p.source),
        td('原文', h('span.sub', {}, web ? '' : p.raw_line || '')),
        h('td.r.act', {}, web ? h('button.btn.danger.sm', { type: 'button', onclick: e => voidPledge(p, e.currentTarget) }, '作废') : null));
    })))) : empty('还没有认捐', '捐赠人可以在网上直接认捐，也可以到「物资进度」里导入接龙。');
}
const DRAFT_TAG = { 到货清单: 'counted', 累计公示: 'picked', 回执: 'done' };
function draftCard(d) {
  return h('section.card.draft-card', {},
    h('div.card-head', {}, h('div', {}, h('span.tag', { class: DRAFT_TAG[d.kind] || 'ok' }, d.kind), ' ', h('b', {}, [d.to ? `发给：${d.to}` : null, d.code].filter(Boolean).join(' · ')), h('span.small.faint', {}, `　${d.created || ''}`)),
      h('div.right', {},
        h('button.btn.sm.copy-btn', { type: 'button', onclick: e => copy(d.text, e.currentTarget, '已复制，去微信粘贴') }, uiIcon('copy', 15), '复制文字'),
        d.sent_at ? h('span.tag.ok', {}, `已发 ${d.sent || ''}`) : h('button.btn.secondary.sm', { type: 'button', onclick: e => guard(async () => { await api.draftSent(d.id); await route(); toast('标好了'); }, e.currentTarget) }, '标为已发'))),
    h('div.draft-text', {}, d.text));
}

// ---------- 待处理清单 ----------
async function lists(tab) {
  const [L, H] = await Promise.all([api.lists(), api.handled()]);
  const T = [['nopickup', '没人取', L.noPickup], ['mismatch', '对不上 / 有问题', L.mismatch], ['unclaimed', '待认领', L.unclaimed], ['handled', '处理过的', H.items]];
  // 没指定页签时，打开第一个有待办的；「处理过的」不是待办，不自动打开
  const cur = T.find(t => t[0] === tab) || T.slice(0, 3).find(t => t[2].length) || T[0];
  // 「没人取」页签下载的是所有还在待取的包裹（不只满 3 天的）
  const dl = { nopickup: ['waiting', '下载待领取清单（所有待取的）'], mismatch: ['mismatch', '下载差异表'], unclaimed: ['unclaimed', '下载待认领清单'] }[cur[0]];
  let body;
  if (cur[0] === 'handled') body = H.items.length ? handledList(H.items) : empty('最近 30 天还没有处理过的', '认领、核对、清除「有问题」、标为已取走以后，会记在这里。');
  else body = cur[2].length ? h('div.stack', {}, cur[2].map({ nopickup: noPickupCard, mismatch: mismatchCard, unclaimed: unclaimedCard }[cur[0]])) : empty('这张清单是空的', '没有要处理的包裹。');
  show(cur[0] === 'handled' ? '#/lists/handled' : '#/lists', head(cur[0] === 'handled' ? '处理过的' : '待处理清单', cur[0] === 'handled' ? null : '处理完的会移到「处理过的」里', dl ? dlBtn(api.exportUrl(dl[0]), dl[1]) : null),
    h('nav.tabs', {}, T.map(([k, t, arr]) => h('a', { href: `#/lists/${k}`, class: k === cur[0] ? 'on' : '' }, t, cnt(arr.length, k !== 'handled')))),
    cur[0] === 'handled' ? h('p.small.muted', {}, `最近 ${H.days} 天，新的在前，最多 ${H.max} 条。点一行看这个包裹。`) : null,
    body);
  // 手机上页签一行放不下，横着滑；当前页签滑到看得见的地方
  const on = app.querySelector('.tabs a.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
// 处理过的：什么时候、谁、做了什么、哪个包裹。电脑上是表，手机上每行变一张小卡
function handledList(items) {
  return h('section.card.flush', {}, h('table.table.cards.handled', {},
    h('thead', {}, h('tr', {}, ['时间', '谁', '做了什么', '哪个包裹', ''].map((t, i) => h('th', { class: i === 4 ? 'r' : '', style: ['width:12%', 'width:14%', 'width:42%', 'width:28%', 'width:4%'][i] }, t)))),
    h('tbody', {}, items.map(x => clickRow(`#/pkg/${x.pkg.id}`,
      td('时间', h('span.num', {}, x.at)), td('谁', x.who),
      td('做了什么', h('div', {}, x.what.map(w => h('div', {}, w)))),
      td('哪个包裹', h('div', {}, h('div', {}, pkgTitle(x.pkg)), h('div.sub', {}, [x.pkg.canteen, `现在：${x.pkg.status}`].filter(Boolean).join(' · ')))),
      h('td.r.act', {}, deskArr()))))));
}
// 中心代标已取走：先弹确认；标完回到原来的页面，提示去「处理过的」里找
async function markPicked(id, btn) {
  if (!(await confirmSheet('标为已取走？', '志愿者已经取到、但忘了在手机上点「取到了」，中心可以替志愿者标。标了以后不再显示取件码，这件会出现在志愿者手机上的「在食堂清点」里；清点和实收还是由志愿者在食堂填。', '标为已取走'))) return;
  await guard(async () => {
    await api.markPicked(id);
    if (location.hash.startsWith('#/lists')) history.replaceState(null, '', '#/lists/nopickup'); // 卡片移走后还停在「没人取」
    await route(); toast('已标为取走，可在「处理过的」里找到'); }, btn);
}
// 下载表格：WPS、Excel 直接打开
const dlBtn = (href, text = '下载表格') => h('a.btn.secondary.sm.dl-btn', { href, download: '' }, uiIcon('download', 15), text);
function noPickupCard(p) {
  return listCard('red', 'truck', `#/pkg/${p.id}`,
    h('div.card-head', {}, h('div', {}, h('div.title.t-red', {}, `到了 ${p.days} 天`), h('div.muted', {}, pkgTitle(p))),
      h('div.right', {}, statusTag(p.status), h('a.btn.secondary.sm.desk-only', { href: `#/pkg/${p.id}` }, '查看', deskArr()))),
    h('div.meta', {}, h('span', {}, '取件点 ', h('b', {}, p.pickup_place || '—')), p.pickup_code ? h('span', {}, '取件码 ', h('b.mono', {}, p.pickup_code)) : null),
    p.volunteer ? h('div.row', {}, h('span', {}, '志愿者 ', h('b', {}, p.volunteer.name)),
      p.volunteer.phone ? h('a.btn.secondary.sm', { href: `tel:${p.volunteer.phone}` }, `打电话 ${p.volunteer.phone}`) : h('span.faint', {}, '（没留电话）'))
      : h('div.note.bad', {}, '这家食堂还没有志愿者，', h('a', { href: '#/people' }, '去生成专属链接')),
    p.reminder ? h('div.draft-text', {}, p.reminder) : null,
    h('div.row', {}, p.reminder ? h('button.btn.sm', { type: 'button', onclick: e => copy(p.reminder, e.currentTarget, '已复制，去微信发给志愿者') }, uiIcon('copy', 15), '复制提醒发微信') : null,
      h('button.btn.secondary.sm', { type: 'button', onclick: e => markPicked(p.id, e.currentTarget) }, '标为已取走'),
      h('span.small.muted', {}, '志愿者说已经取了、只是忘了点，就点这个')));
}
function mismatchCard(p) {
  const canVerify = p.status === '已清点';
  return listCard('amber', 'triangle-alert', `#/pkg/${p.id}`,
    h('div.card-head', {}, h('div', {}, h('div.title', {}, pkgName(p)), h('div.tags', { style: 'margin-top:4px' }, statusTag(p.status), flagTags(p.flags))),
      h('div.right', {}, h('a.btn.sm', { href: `#/pkg/${p.id}`, class: canVerify ? '' : 'secondary' }, canVerify ? '去核对' : '查看', deskArr()))),
    p.mismatch_note ? h('div.diff', {}, '差在哪：', p.mismatch_note) : null,
    p.problem_note ? h('div.note.bad', {}, '问题：', p.problem_note) : null,
    p.items.length || p.counted ? h('div.grid-2', {},
      h('div', {}, h('div.small.muted', {}, '登记写的'), h('div', {}, p.items.length ? p.items.map(itemText).join('、') : '没人登记')),
      h('div', {}, h('div.small.muted', {}, '食堂实收'), h('div.strong', {}, p.counted ? p.counted.map(itemText).join('、') : '还没清点'))) : null,
    p.photos.length ? h('div.thumbs', {}, p.photos.map(ph => h('a', { href: ph.url, target: '_blank' }, h('img', { src: ph.url, alt: ph.kind })))) : null);
}
function unclaimedCard(p) {
  return listCard('slate', 'package-search', `#/pkg/${p.id}`,
    h('div.card-head', {}, h('div', {}, h('div.title', {}, pkgTitle(p)), h('div.tags', { style: 'margin-top:4px' }, statusTag(p.status))),
      h('div.right', {}, h('a.btn.sm', { href: `#/pkg/${p.id}` }, '去认领', deskArr()))),
    h('div.meta', {}, h('span', {}, '取件点 ', h('b', {}, p.pickup_place || '—')), h('span', {}, '来源 ', h('b', {}, p.source))),
    p.candidates.length ? h('div.small', {}, '可以归到：', p.candidates.map(c => `${c.code}（${c.why}）`).join('；'))
      : h('div.small.faint', {}, '这家食堂现在没有在筹的批次'));
}

// ---------- 核对一个包裹 ----------
async function pkg(id) {
  const d = await api.pkg(id);
  const p = d.pkg;
  const canVerify = p.status === '已清点';
  const regItems = p.items || [];
  const findReg = name => regItems.find(r => r.name && name && (r.name.includes(name) || name.includes(r.name)));
  const diffs = (d.count ? d.count.items : []).map(i => {
    const r = findReg(i.name);
    if (!r || r.qty == null || r.qty === '' || (r.unit && i.unit && r.unit !== i.unit)) return null;
    const dq = Number(i.qty) - Number(r.qty);
    return dq ? `${i.name}：登记 ${r.qty} ${r.unit || i.unit || ''} → 实收 ${i.qty} ${i.unit || ''}（${dq < 0 ? '少' : '多'} ${Math.abs(dq)} ${i.unit || r.unit || ''}）` : null;
  }).filter(Boolean);
  // 只有物资、使用照片能选公开；截图、短信、面单只给中心看
  const goods = d.photos.filter(x => ['goods', 'usage'].includes(x.kind));
  const labels = d.photos.filter(x => !['goods', 'usage'].includes(x.kind));
  const checks = goods.map(ph => {
    const cb = h('input', { type: 'checkbox', 'aria-label': '公开显示这张照片', checked: (d.verification ? ph.is_public : ph.kind === 'goods') ? true : null });
    const sync = () => { box.classList.toggle('on', cb.checked); cap.textContent = cb.checked ? '公开显示' : '不公开'; };
    const cap = h('span.cap', { onclick: () => { cb.checked = !cb.checked; sync(); } });
    const zoom = h('a.photo-zoom', { href: ph.url, target: '_blank' }, h('img', { src: ph.url, alt: '物资照片' }));
    const box = h('div.photo-pick', {}, zoom, cb, cap);
    cb.addEventListener('change', sync); sync();
    return { ph, cb, box };
  });
  // 照样张 E1：顶上返回 + 包裹 + 状态；左右两张卡对照「捐赠人登记的」和「食堂实收清点」；照片每张右上角勾选公开；下面确认核对
  const kv = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  const reg = d.registration;
  show('',
    h('div.pkg-top', {}, backBtn('#/lists'), h('h1', {}, pkgTitle(p)),
      h('div.tags', {}, statusTag(p.status), flagTags(p.flags), p.batch_candidate ? h('span.tag.pickup', {}, '待确认批次') : null, h('span.small.muted', {}, `来源：${p.source}`))),
    h('div.compare', {},
      h('section.card', {}, h('h2', {}, '捐赠人登记的'),
        h('dl.kv-list', {},
          reg ? [kv('称呼', `${reg.name}${reg.anonymous ? '（选了匿名）' : ''}`), kv('手机尾号', reg.tail || '没留'), kv('怎么登记的', reg.source), reg.note ? kv('补充', reg.note) : null]
            : kv('登记', h('span.faint', {}, '没人登记')),
          kv('登记的物品和数量', regItems.length ? regItems.map(i => `${i.name} ${qtyText(i)}`).join('、') : '—'),
          kv('取件点', p.pickup_place || '—'),
          kv('到站时间', `${p.arrival_text || '—'}${p.arrival_source ? `（${p.arrival_source}）` : ''}`))),
      h('section.card', {}, h('h2', {}, '食堂实收清点'),
        d.count ? [
          h('table.table.mini', {}, h('thead', {}, h('tr', {}, ['品名', '实收', '原因'].map(t => h('th', {}, t)))),
            h('tbody', {}, d.count.items.map(i => h('tr', {}, h('td', {}, i.name), h('td.num', {}, h('b', { class: i.mismatch ? 't-orange' : '' }, qtyText(i))),
              h('td', { class: i.mismatch ? 't-orange' : '' }, i.reason ? `${i.reason}${i.reasonNote ? '：' + i.reasonNote : ''}` : (i.mismatch ? '对不上' : '—')))))),
          diffs.map(t => h('div.diff', {}, icon('circle-alert', 18), t)),
          h('div.small', {}, `面单读出的运单号：${d.count.waybill_read || '—'}`, d.count.waybill_match === 0 ? h('span.t-orange', {}, '（和包裹对不上）') : d.count.waybill_match === 1 ? h('span.t-green', {}, '（对上了）') : '')]
          : h('p.muted', {}, '还没清点'),
        d.trip ? h('div', {}, h('span.muted', {}, '食堂确认：'), h('b', {}, d.trip.confirmer), h('span.small.faint', {}, `　${d.trip.at}`),
          d.trip.dissent ? h('div.note.bad', { style: 'margin-top:6px' }, `不同意见：${d.trip.dissent}`) : null) : null)),
    goods.length || labels.length ? h('section.card', {},
      h('div.photo-sec', {},
        h('div', {}, h('h2', {}, '物资照片'), h('div.small.muted', { style: 'margin-top:4px' }, `共 ${goods.length} 张`)),
        goods.length ? h('div.thumbs', {}, checks.map(c => c.box)) : h('p.small.muted', {}, '还没有物资照片'),
        h('div.ps-note', {}, p.status === '核对过' ? [h('p', {}, '勾上的照片显示在公开进度页；照到人脸的请取消勾选。'), goods.length ? h('button.btn.secondary.sm', { type: 'button', onclick: e => guard(async () => {
          const r = await api.pkgPhotos(id, checks.filter(x => x.cb.checked).map(x => x.ph.id)); await route(); toast(r.changed ? '公开的照片改好了' : '没有改动');
        }, e.currentTarget) }, '保存公开设置') : null] : '勾上的照片在核对后发到公开进度页；照到人脸的请取消勾选。')),
      labels.length ? h('details.more', {}, h('summary', {}, `截图 / 面单照片 ${labels.length} 张（只给中心看，不能公开）`), h('div.body', {}, h('div.thumbs', {}, labels.map(ph => h('a', { href: ph.url, target: '_blank' }, h('img', { src: ph.url, alt: ph.kind })))))) : null) : null,
    p.status === '待取' ? pickedBox(id) : null,
    p.flags.includes('待认领') && p.status !== '核对过' && !canVerify ? claimBox(id, d) : null,
    canVerify ? verifyBox(id, d, p, checks) : null,
    p.flags.includes('有问题') ? clearProblemBox(id, p) : null,
    d.receipt ? h('section.card', {}, h('div.card-head', {}, h('h2', {}, '回执'), h('span.right', {}, h('button.btn.secondary.sm', { type: 'button', onclick: e => copy(d.receipt, e.currentTarget) }, uiIcon('copy', 15), '复制'))),
      h('div.draft-text', {}, d.receipt), h('p.small.faint', {}, '待发消息里也有一份。')) : null,
    editBox(id, d),
    h('details.more.card', {}, h('summary', {}, `操作记录（${d.audit.length}）`), h('div.body', {},
      d.count ? h('p.small.muted', {}, `清点页打开 ${d.count.started || '—'}，填完 ${d.count.submitted}${d.count.seconds != null ? `，用了 ${d.count.seconds} 秒` : ''}`) : null,
      h('table.table.cards', {}, h('thead', {}, h('tr', {}, ['时间', '谁', '改了什么', '改前', '改后', '怎么来的'].map(t => h('th', {}, t)))),
        h('tbody', {}, d.audit.map(a => h('tr', {}, td('时间', a.at), td('谁', a.who), td('改了什么', a.label), td('改前', a.beforeText), td('改后', a.afterText), td('怎么来的', a.how))))))));
}
// 没人登记的包裹归哪一批：这家食堂在筹的几批，还没筹满的排前面、标绿写还差什么；系统不替人定
function batchSelect(d, p) {
  const cand = Object.fromEntries(d.candidates.map(c => [c.id, c]));
  const opts = [...d.batches].sort((a, b) => (b.id in cand && !cand[b.id].full) - (a.id in cand && !cand[a.id].full));
  return picker({ title: '属于哪一批', value: p.flags.includes('待认领') && p.batch_candidate ? '' : p.batch_id ?? '', options: [
    ...(p.flags.includes('待认领') ? [{ value: '', title: '选一批' }] : []),
    ...opts.map(o => ({ value: o.id, title: o.code, sub: cand[o.id] ? cand[o.id].why : null, hot: !!cand[o.id] && !cand[o.id].full }))] });
}
const UNCLAIMED_TIP = '这个包裹没人登记，不知道是谁寄的。认捐只是前期意向，不用去对是哪条认捐，定好归哪一批就行：先给还没筹满的那批，都满了任选一批。';
function pickedBox(id) {
  return h('section.card', {}, h('div.ico-title', {}, tile('truck', 'sm slate'), h('h2', {}, '志愿者已经取走了？')),
    h('p.small.muted', {}, '志愿者已经取到、但忘了在手机上点「取到了」，中心可以替志愿者标。只标这一步，清点和实收还是由志愿者在食堂填。'),
    h('div', {}, h('button.btn', { type: 'button', onclick: e => markPicked(id, e.currentTarget) }, '标为已取走')));
}
function claimBox(id, d) {
  const sel = batchSelect(d, d.pkg);
  return h('section.card', {}, h('div.ico-title', {}, tile('package-search', 'sm slate'), h('h2', {}, '归到哪一批')),
    h('p.small.muted', {}, UNCLAIMED_TIP), field('属于哪一批', sel),
    h('div', {}, h('button.btn', { type: 'button', onclick: e => guard(async () => {
      if (!sel.value) return toast('先选一批', true);
      await api.claim(id, +sel.value); await route(); toast('已认领，可在「待处理 → 处理过的」里找到');
    }, e.currentTarget) }, '认领到这一批')));
}
function verifyBox(id, d, p, checks) {
  const unclaimed = p.flags.includes('待认领');
  const batchSel = unclaimed ? batchSelect(d, p) : picker({ title: '属于哪一批', value: p.batch_id ?? d.batches[0]?.id, options: d.batches.map(b => ({ value: b.id, title: b.code })) });
  const regSel = picker({ title: '对应哪条登记', value: p.registration_id ?? '', options: [{ value: '', title: '（没有登记）' }, ...d.registrations.map(r => ({ value: r.id, title: r.name, sub: `${r.at} 登记` }))] });
  const keep = h('input', { type: 'checkbox', checked: p.flags.includes('数量对不上') ? true : null });
  const concl = h('input', { placeholder: '处理完写一句，比如「少一桶，捐赠人说漏发了」' });
  return h('section.card', {}, h('div.ico-title', {}, tile('clipboard-check', 'sm'), h('h2', {}, '确认核对')),
    unclaimed ? h('p.small.muted', {}, UNCLAIMED_TIP) : null,
    h('div.grid-2', {}, field('属于哪一批', batchSel), field('对应哪条登记', regSel)),
    p.flags.includes('数量对不上') ? h('label.check', {}, keep, h('span', {}, '先留在「对不上」清单继续跟进')) : null,
    h('label.concl', {}, h('span.label', {}, '结论', p.flags.includes('数量对不上') ? null : h('span.faint', { style: 'font-weight:400' }, '（选填）')), concl),
    h('div.verify-go', {}, h('button.btn', { type: 'button', onclick: e => guard(async () => {
      if (!batchSel.value) return toast('先选这个包裹属于哪一批', true);
      const r = await api.verify(id, { batchId: +batchSel.value, registrationId: regSel.value || null, publicPhotoIds: checks.filter(x => x.cb.checked).map(x => x.ph.id), keepMismatch: keep.checked, conclusion: concl.value.trim() });
      await route(); toast(`${r.receipt ? '已核对，回执写好了' : '已核对'}；可在「待处理 → 处理过的」里找到`);
    }, e.currentTarget) }, '确认核对并公开'), h('span.small.muted', {}, '点了以后，清点数和勾选的照片出现在公开进度页；有人登记的同时写好回执。')));
}
function clearProblemBox(id, p) {
  const reason = h('input', { placeholder: '比如「驿站找到了，已取」' });
  return h('section.card', {}, h('div.ico-title', {}, tile('triangle-alert', 'sm red'), h('h2', {}, '清除「有问题」')),
    h('div', {}, h('span.muted', {}, '问题：'), p.problem_note || '（没写）'),
    field('为什么清除', reason),
    h('div', {}, h('button.btn.secondary', { type: 'button', onclick: e => guard(async () => {
      if (!reason.value.trim()) { reason.focus(); return toast('请写一句原因', true); }
      await api.clearProblem(id, reason.value.trim()); await route(); toast('已清除，原因记进了操作记录；可在「待处理 → 处理过的」里找到');
    }, e.currentTarget) }, '清除标记')));
}
// 改包裹信息：每改一个字段都进操作记录。状态不在这里改
const EDIT_LABELS = { courier: '快递公司', waybill: '运单号（只知道尾号就写「尾号1234」）', pickup_code: '取件码', pickup_place: '取件点', arrival_text: '到站时间（照截图写，如「12月4日 10:21」）', dest: '收货的村和食堂', piece: '件数' };
function editBox(id, d) {
  const p = d.pkg;
  const inputs = Object.keys(d.editable.fields).filter(k => k !== 'pickup_code' || d.editable.pickupCode)
    .map(k => [k, h('input', { value: (k === 'pickup_code' ? p.pickup_code_any : p[k]) ?? '' })]);
  const items = (p.items || []).map(i => ({ ...i }));
  const itemBox = h('div.stack.tight');
  const renderItems = () => mount(itemBox, items.map((it, i) => h('div.row.edit-row', {},
    ['name', 'qty', 'unit', 'spec'].map(k => { const inp = h('input', { value: it[k] ?? '', placeholder: { name: '品名', qty: '数量', unit: '单位', spec: '规格' }[k], style: k === 'name' ? '' : 'width:90px' }); inp.addEventListener('input', () => { it[k] = inp.value.trim(); }); return k === 'name' ? h('div.grow', {}, inp) : inp; }),
    h('button.btn.ghost.sm', { type: 'button', onclick: () => { items.splice(i, 1); renderItems(); } }, '删'))),
  h('div', {}, h('button.btn.secondary.sm', { type: 'button', onclick: () => { items.push({ name: '', qty: '', unit: '', spec: '' }); renderItems(); } }, '＋ 加一样')));
  renderItems();
  return h('details.more.card', {}, h('summary', {}, '改包裹信息（改前、改后都记进操作记录）'),
    h('div.body', {},
      h('div.grid-2', {}, inputs.map(([k, inp]) => field(EDIT_LABELS[k], inp))),
      d.editable.items ? [h('h3', {}, '登记写的物品'), itemBox] : h('p.small.muted', {}, '已经清点过，登记写的物品不再改。'),
      h('div', {}, h('button.btn', { type: 'button', onclick: e => guard(async () => {
        const fields = Object.fromEntries(inputs.map(([k, inp]) => [k, inp.value.trim()]));
        const r = await api.editPkg(id, fields, d.editable.items ? items.filter(i => i.name) : undefined);
        await route(); toast(r.changed ? `改了 ${r.changed} 处` : '没有改动');
      }, e.currentTarget) }, '保存'))));
}

// ---------- 待发消息、志愿者 ----------
async function drafts(tab) {
  const ds = await api.drafts();
  const pending = ds.filter(d => !d.sent_at), sent = ds.filter(d => d.sent_at);
  const cur = tab === 'sent' ? sent : pending;
  // 按种类筛：页面里切换，不改网址
  const K = [['全部', () => true], ['到货清单', d => d.kind === '到货清单'], ['累计公示', d => d.kind === '累计公示'], ['回执', d => d.kind === '回执'],
    ['其他', d => !['到货清单', '累计公示', '回执'].includes(d.kind)]];
  const fil = h('div.filters'); const box = h('div.stack');
  const draw = k => {
    mount(fil, K.map(([t, fn]) => h('button.filter', { type: 'button', class: t === k ? 'on' : '', onclick: () => draw(t) }, `${t} ${cur.filter(fn).length}`)));
    const list = cur.filter(K.find(x => x[0] === k)[1]);
    mount(box, list.length ? list.map(draftCard) : empty('这一类没有消息'));
  };
  if (cur.length) draw('全部');
  show('#/drafts', head('待发消息', '复制发到微信群或私聊，发完点「标为已发」'),
    h('nav.tabs', {}, h('a', { href: '#/drafts', class: tab !== 'sent' ? 'on' : '' }, '待发送', cnt(pending.length, true)), h('a', { href: '#/drafts/sent', class: tab === 'sent' ? 'on' : '' }, '已发送', cnt(sent.length))),
    cur.length ? [fil, box] : empty(tab === 'sent' ? '还没有发过的消息' : '都发完了', tab === 'sent' ? null : '核对包裹、发布新批次时，系统会写好消息放在这里。'));
}
// ---------- 查找包裹：不限时间，翻得到很多批以前的 ----------
async function search() {
  const q = decodeURIComponent((location.hash.match(/^#\/search\?q=(.*)$/) || [])[1] || '');
  const d = q ? await api.search(q) : null;
  const inp = h('input', { type: 'search', value: q, placeholder: '运单号（尾号也行）、捐赠人、手机尾号、物品、批次号', 'aria-label': '查找包裹', enterkeyhint: 'search' });
  const go = e => { e.preventDefault(); const v = inp.value.trim(); if (v) location.hash = `#/search?q=${encodeURIComponent(v)}`; };
  const result = p => listCard('slate', 'package-search', `#/pkg/${p.id}`,
    h('div.card-head', {}, h('div', {}, h('div.title', {}, pkgTitle(p)), h('div.tags', { style: 'margin-top:4px' }, statusTag(p.status), flagTags(p.flags))),
      h('div.right', {}, h('a.btn.secondary.sm', { href: `#/pkg/${p.id}` }, '查看', deskArr()))),
    h('div.meta', {}, h('span', {}, p.canteen || '—'), h('span', {}, '批次 ', h('b', {}, p.batch_code || '还没归批')), h('span', {}, '捐赠人 ', h('b', {}, p.who || '没人登记'))),
    h('div.grid-2', {},
      h('div', {}, h('div.small.muted', {}, '登记写的'), h('div', {}, p.items.length ? p.items.map(itemText).join('、') : '没人登记')),
      h('div', {}, h('div.small.muted', {}, '食堂实收'), h('div', {}, p.counted ? p.counted.map(i => itemText(i) + (i.reason ? `（${i.reason}${i.reasonNote ? '：' + i.reasonNote : ''}）` : '')).join('、') : '还没清点'))),
    p.conclusion ? h('div.small', {}, '核对结论：', p.conclusion) : null,
    h('div.small.muted', {}, Object.entries(p.steps).map(([k, v]) => `${k} ${v}`).join(' · '), h('span.faint', {}, `　找到的地方：${p.why.join('、')}`)));
  show('#/search', head('查找包裹', '不限时间，很多批以前的也翻得到。单号丢了，可以按物品、捐赠人、食堂或批次号找；搜「过期」能找出清点时记过临期或过期的。'),
    h('form.card.search-form', { onsubmit: go }, inp, h('button.btn', { type: 'submit' }, icon('package-search', 18), '查找')),
    !d ? null : d.hint ? h('div.note.info', {}, d.hint)
      : !d.items.length ? empty(`没找到和「${d.q}」有关的包裹`, '换个说法试试，比如只输运单号最后 4 位，或者物品名里的一两个字。', null, 'package-search')
      : h('div.stack', {}, h('p.small.muted', {}, d.more ? `先列出最近的 ${d.items.length} 件，再输详细点能缩小范围` : `找到 ${d.items.length} 件，新的在前`), d.items.map(result)));
  if (!q) inp.focus();
}
async function people() {
  const cs = await api.canteens();
  show('#/people', head('志愿者', '每家食堂配一个专属链接；换人或重发后，旧链接立刻失效。手机号只有中心看得到。'),
    h('div.stack', {}, cs.map(c => {
      const v = c.volunteers[0];
      const name = h('input', { placeholder: '称呼，比如「王老师」' });
      const phone = h('input', { placeholder: '11 位手机号（可不填）', inputmode: 'numeric' });
      const gen = e => guard(async () => {
        if (v && !(await confirmSheet('生成新链接？', `${v.name} 手上的旧链接会立刻不能用。新链接要重新发给志愿者。`, '确认生成新链接', 'danger'))) return;
        await api.addVolunteer(c.id, name.value, phone.value.trim()); await people(); toast(v ? '已生成，旧链接已作废' : '已生成专属链接');
      }, e.currentTarget);
      const form = h('div.stack', {}, h('div.grid-2', {}, field('称呼', name), field('手机号', phone, { optional: true })),
        h('div', {}, h('button.btn', { type: 'button', class: v ? 'danger' : '', onclick: gen }, v ? '确认生成新链接（旧链接将失效）' : '生成专属链接')));
      return h('section.card', {}, h('div.card-head', {}, h('h2', {}, c.name), h('span.right.small.muted', {}, c.address || c.village || '')),
        v ? [h('div.row', {}, h('div.grow', {}, h('div.strong', {}, v.name), h('div.small.muted', {}, v.phone || '没留电话')),
          h('button.btn', { type: 'button', onclick: e => copy(v.link, e.currentTarget, '已复制，发给志愿者') }, uiIcon('copy', 16), '复制专属链接'),
          h('a.btn.secondary', { href: v.link, target: '_blank' }, '预览')),
        h('details.more', {}, h('summary', {}, '换人 / 重发链接'), h('div.body', {}, form))]
          : [h('p.muted', {}, '这家食堂还没有志愿者。'), form]);
    })));
}

// 登录状态和导航上的待办数，跟页面数据一起取，不先等它（服务器在海外，每多等一轮约 0.3 秒）。
// 只有刚打开、还不知道登没登录时才先等；中途登录过期，页面接口会回 401，转去登录
async function route() {
  const meP = api.me();
  if (!ME || !ME.ok) { ME = await meP; if (!ME.ok) return login(); }
  else meP.then(m => { ME = m; const nav = app.querySelector('.side'); if (m.ok && nav && !nav.classList.contains('open')) nav.replaceWith(side(lastCur)); }).catch(() => {});
  try { return await routePage(); } catch (e) { if (e.status === 401) { ME = null; return login(); } throw e; }
}
function routePage() {
  const hsh = location.hash || '#/';
  let m;
  if ((m = hsh.match(/^#\/batch\/(\d+)(?:\/(\w+))?(?:\/(\w+))?/))) return batch(m[1], m[2], m[3]);
  if ((m = hsh.match(/^#\/pkg\/(\d+)/))) return pkg(m[1]);
  if (hsh.startsWith('#/new')) return newBatch();
  if ((m = hsh.match(/^#\/lists(?:\/(\w+))?/))) return lists(m[1]);
  if ((m = hsh.match(/^#\/drafts(?:\/(\w+))?/))) return drafts(m[1]);
  if (hsh.startsWith('#/people')) return people();
  if (hsh.startsWith('#/search')) return search();
  return overview();
}
window.addEventListener('hashchange', () => guard(async () => { await route(); window.scrollTo(0, 0); }));
guard(route);

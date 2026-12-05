// 中心：密码登录。总览、发布、导入接龙、三张清单、核对、草稿箱、志愿者链接。
import { center as api } from './api.js';
import { h, $, toast, guard, sampleBadge, copy, statusChip, flagChips } from './ui.js';

const app = $('#app');
sampleBadge();
let ME = null;

const nav = cur => h('div', { class: 'tabs' },
  [['#/', '总览'], ['#/lists', '三张清单'], ['#/drafts', '草稿箱'], ['#/people', '志愿者'], ['#/new', '发布一批']]
    .map(([href, t]) => h('a', { href, class: cur === href ? 'on' : '' }, t)),
  h('a', { href: '#', onclick: e => { e.preventDefault(); guard(async () => { await api.logout(); location.reload(); }); } }, '退出'));
const show = (cur, ...kids) => { app.replaceChildren(nav(cur), ME && !ME.recognizer ? h('div', { class: 'sample-note' }, '识别服务未配置：截图和群聊文字需要手动填写。') : null, ...kids); };
const qtyTxt = i => `${i.name ?? i.item ?? ''} ${i.qty ?? '?'}${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`;

async function login() {
  const pw = h('input', { type: 'password', placeholder: '中心密码' });
  const go = () => guard(async () => { await api.login(pw.value); route(); });
  pw.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  app.replaceChildren(h('h1', {}, '长辈食堂物资 · 中心'), h('div', { class: 'box', style: 'max-width:360px' }, pw, h('p'), h('button', { onclick: go }, '登录')));
}

// ---------- 总览 ----------
async function overview() {
  const o = await api.overview();
  show('#/',
    h('h1', {}, '总览'),
    h('div', { class: 'row' },
      h('a', { class: 'btn secondary', href: '#/lists' }, `没人取 ${o.lists.noPickup}`),
      h('a', { class: 'btn secondary', href: '#/lists' }, `待认领 ${o.lists.unclaimed}`),
      h('a', { class: 'btn secondary', href: '#/lists' }, `数量对不上 ${o.lists.mismatch}`)),
    h('div', { class: 'box scroll' }, h('table', {},
      h('tr', {}, ['编号', '食堂', '轮次', '需求', '认捐', '包裹', '待取', '已取', '已清点', '核对过', '已取满2天未清点', '三张清单'].map(t => h('th', {}, t))),
      o.batches.length ? o.batches.map(b => h('tr', {},
        h('td', {}, h('a', { href: `#/batch/${b.id}` }, b.code)), h('td', {}, b.canteen), h('td', {}, `第 ${b.round} 轮`),
        h('td', {}, b.demand), h('td', {}, b.pledged), h('td', {}, b.packages), h('td', {}, b.waiting), h('td', {}, b.picked), h('td', {}, b.counted), h('td', {}, b.verified),
        h('td', { class: b.pickedNotCounted ? 'red' : '' }, b.pickedNotCounted),
        h('td', {}, `没人取 ${b.lists.noPickup} · 待认领 ${b.lists.unclaimed} · 对不上 ${b.lists.mismatch}`))) :
        h('tr', {}, h('td', { colspan: 12 }, '还没有批次，先', h('a', { href: '#/new' }, '发布一批')))))
  );
}

// ---------- 发布 ----------
async function newBatch() {
  const cs = await api.canteens();
  const sel = h('select', {}, cs.map(c => h('option', { value: c.id }, c.name)));
  const d = new Date(); const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const date = h('input', { type: 'date', value: today });
  const ben = h('input', { inputmode: 'numeric', placeholder: '比如 36' });
  const win = h('input', { placeholder: '比如 12月3日–12月8日' });
  const dl = h('input', { type: 'date' });
  const rows = h('div');
  const addRow = (n = '', q = '', u = '') => rows.append(h('div', { class: 'row demand' },
    h('input', { class: 'grow', value: n, placeholder: '品名', style: 'width:auto' }), h('input', { value: q, placeholder: '数量', inputmode: 'decimal', style: 'width:90px' }), h('input', { value: u, placeholder: '单位', style: 'width:80px' })));
  addRow(); addRow(); addRow();
  show('#/new', h('h1', {}, '发布一批'),
    h('div', { class: 'box' },
      h('label', { class: 'field' }, h('span', {}, '食堂（收货地点和对接志愿者跟着食堂走）'), sel),
      h('label', { class: 'field' }, h('span', {}, '筹集日期（编号 = 食堂简称 + 这个日期）'), date),
      h('label', { class: 'field' }, h('span', {}, '受益长辈人数'), ben),
      h('h3', {}, '需要的物资'), rows, h('button', { class: 'secondary', onclick: () => addRow() }, '+ 一行'),
      h('button', { class: 'link', onclick: () => { rows.replaceChildren(); addRow('油', 5, '桶'); addRow('米', 200, '斤'); addRow('鸡蛋', 300, '枚'); ben.value = '36'; date.value = `${d.getFullYear()}-12-01`; } }, '  （演示用）照 s12 示意筹物通知填'),
      h('label', { class: 'field' }, h('span', {}, '建议寄达时段'), win),
      h('label', { class: 'field' }, h('span', {}, '接龙截止日期'), dl),
      h('button', { onclick: e => guard(async () => {
        const demand = [...rows.querySelectorAll('.demand')].map(r => { const [n, q, u] = r.querySelectorAll('input'); return { name: n.value.trim(), qty: q.value.trim(), unit: u.value.trim() }; }).filter(x => x.name);
        const r = await api.createBatch({ canteenId: +sel.value, collectDate: date.value, beneficiaries: ben.value.trim(), demand, arriveWindow: win.value.trim(), deadline: dl.value });
        toast(`已发布 ${r.code}`); location.hash = `#/batch/${r.id}`;
      }, e.target) }, '发布')));
}

// ---------- 批次详情 ----------
async function batch(id) {
  const d = await api.batch(id);
  const b = d.batch;
  const importBox = h('div');
  show('', h('h1', {}, `${b.code} · ${b.canteen} · 第 ${b.round} 轮`),
    h('div', { class: 'box' }, '批次链接（进度页 + 登记入口）：', h('a', { href: b.link, target: '_blank' }, b.link), ' ', h('button', { class: 'secondary', onclick: () => copy(b.link) }, '复制')),
    h('h2', {}, '接龙进度：还差多少'),
    h('div', { class: 'box scroll' }, h('table', {},
      h('tr', {}, ['物资', '需要', '认捐', '还差', '到了（核对过）'].map(t => h('th', {}, t))),
      d.summary.lines.map(l => [h('tr', {},
        h('td', {}, l.name), h('td', {}, `${l.qty} ${l.unit}`), h('td', { class: l.over ? 'over' : '' }, `${l.pledged} ${l.unit}`),
        h('td', { class: l.over ? 'over' : '' }, l.over ? `超出 ${l.over} ${l.unit}` : `${l.short} ${l.unit}`), h('td', {}, `${l.arrived} ${l.unit}`)),
      l.otherUnits.map(o => h('tr', {}, h('td', { colspan: 5, class: 'unsure' }, `单位不同，待中心定：${o.item} ${o.qty ?? '?'} ${o.unit || ''}${o.spec ? '（' + o.spec + '）' : ''}（需求按「${l.unit}」算）  `,
        o.suggest ? h('button', { class: 'secondary', onclick: e => guard(async () => { await api.convert(o.id, o.suggest.n); batch(id); }, e.target) }, `${o.suggest.text}，采用`) : null,
        convertForm(o, l.unit, id))))]),
      d.summary.unmatched.length ? h('tr', {}, h('td', { colspan: 5, class: 'unsure' }, '没对上需求的认捐：', d.summary.unmatched.map(qtyTxt).join('、'))) : null)),
    h('h2', {}, '导入接龙'),
    importForm(id, importBox), importBox,
    h('h2', {}, `认捐（${d.pledges.length}）`),
    h('div', { class: 'box scroll' }, h('table', {},
      h('tr', {}, ['来源', '捐赠人名称', '物品', '数量（原文）', '读成', '对应需求', '原文'].map(t => h('th', {}, t))),
      d.pledges.map(p => h('tr', {}, h('td', {}, p.source === 'table' ? '表格' : '群里文字'), h('td', {}, p.donor_name), h('td', {}, p.item), h('td', {}, p.qty_raw),
        h('td', { class: p.uncertain.length ? 'unsure' : '' }, `${p.qty ?? '?'} ${p.unit || ''}${p.spec ? '（' + p.spec + '）' : ''}${p.conv_qty != null ? ` → ${p.conv_qty}` : ''}`),
        h('td', {}, p.demand_idx != null ? b.demand[p.demand_idx]?.name : '—'), h('td', { class: 'small muted' }, p.raw_line || ''))))),
    h('h2', {}, `包裹（${d.packages.length}）`),
    pkgTable(d.packages),
    h('h2', {}, '这一批的草稿'),
    d.drafts.map(draftBox));
}
function convertForm(o, toUnit, batchId) {
  const n = h('input', { style: 'width:70px', inputmode: 'decimal', placeholder: '?' });
  return h('span', { class: 'row', style: 'display:inline-flex' }, `1 ${o.unit || '?'} =`, n, toUnit,
    h('button', { class: 'secondary', onclick: e => guard(async () => { await api.convert(o.id, n.value); toast('记住了，下次同样的写法会当建议'); batch(batchId); }, e.target) }, '换算'));
}
function importForm(id, out) {
  const ta = h('textarea', { placeholder: '在在线表里选中几行（带表头）复制，粘到这里；或者把群里的几句接龙文字粘到这里。', style: 'min-height:140px' });
  return h('div', { class: 'box' }, ta,
    h('div', { class: 'row' },
      h('button', { onclick: e => guard(async () => { const r = await api.importPreview(id, ta.value); importPreview(id, r, out); }, e.target) }, '读一下'),
      h('button', { class: 'link', onclick: () => guard(async () => { ta.value = await (await fetch('/static/demo/s13_sheet.tsv')).text(); }) }, '（演示用）粘贴示意在线表'),
      h('button', { class: 'link', onclick: () => guard(async () => { ta.value = await (await fetch('/static/demo/s14_chat.txt')).text(); }) }, '（演示用）粘贴示意群聊')));
}
function importPreview(id, r, out) {
  if (r.kind === 'chat') {
    const rows = r.rows.length ? r.rows : [];
    const tbody = h('tbody');
    const add = (x = { donor: '', item: '', qty_raw: '', qty: '', unit: '', spec: '', uncertain: [], change: '新增' }) => {
      const tr = h('tr', {}, ['donor', 'item', 'qty', 'unit', 'spec'].map(k => {
        const inp = h('input', { value: x[k] ?? '', class: x.uncertain.includes(k) ? 'unsure' : '' });
        inp.addEventListener('input', () => { x[k] = inp.value.trim(); inp.classList.remove('unsure'); });
        return h('td', {}, inp);
      }), h('td', {}, h('button', { class: 'link', onclick: () => { rows.splice(rows.indexOf(x), 1); tr.remove(); } }, '删')));
      tbody.append(tr); if (!rows.includes(x)) rows.push(x);
    };
    rows.slice().forEach(add);
    if (!rows.length) add();
    out.replaceChildren(h('div', { class: 'box' },
      r.error ? h('div', { class: 'sample-note' }, r.error) : h('p', { class: 'small muted' }, `模型读成下面几条认捐（${r.model}，${Math.round(r.ms / 1000)} 秒）。黄色的是没读准的，请原位改，点确认才算数。`),
      h('table', {}, h('tr', {}, ['捐赠人', '物品', '数量', '单位', '规格', ''].map(t => h('th', {}, t))), tbody),
      h('button', { class: 'secondary', onclick: () => add() }, '+ 一行'), ' ',
      h('button', { onclick: e => guard(async () => {
        const clean = rows.filter(x => x.donor || x.item).map(x => ({ ...x, qty_raw: x.qty_raw || `${x.qty}${x.unit || ''}${x.spec ? '（' + x.spec + '）' : ''}`, raw_line: '群里文字' }));
        const c = await api.importCommit(id, { source: 'chat', rows: clean });
        toast(`导入 ${c.added} 条`); batch(id);
      }, e.target) }, '确认导入')));
    return;
  }
  const picks = r.groups.map(g => ({ g, on: g.matchesBatch }));
  out.replaceChildren(h('div', { class: 'box' },
    h('p', {}, `这张表里有 ${r.groups.length} 组：`, r.groups.map(g => `${g.canteen} ${g.date}`).join('、'), '。「寄送地址和收件人」那一列不导入。'),
    picks.map(pk => {
      const g = pk.g;
      const cb = h('input', { type: 'checkbox', style: 'width:auto', checked: pk.on ? true : null });
      cb.addEventListener('change', () => { pk.on = cb.checked; });
      const news = g.rows.filter(x => x.change !== '已导入');
      return h('fieldset', {}, h('legend', {}, h('label', { class: 'row' }, cb, `${g.canteen} ${g.date}${g.matchesBatch ? '（就是这一批）' : '（不是这家食堂，demo 不导入）'}`)),
        g.totalWarning ? h('div', { class: 'sample-note' }, g.totalWarning) : h('div', { class: 'small muted' }, `合计 ${g.computedTotal}，和表格里的「已填数量合计」一致`),
        g.newDemand.length ? h('div', { class: 'small' }, '这批的需求里还没有：', g.newDemand.map(d => `${d.name} ${d.raw}`).join('、'), '，导入时一起加进需求。') : null,
        h('table', {}, h('tr', {}, ['', '捐赠人名称', '物品', '捐赠数量', '读成'].map(t => h('th', {}, t))),
          g.rows.map(x => h('tr', {}, h('td', {}, h('span', { class: 'chip' + (x.change === '已导入' ? '' : ' flag') }, x.change)), h('td', {}, x.donor), h('td', {}, x.item),
            h('td', {}, x.qty_raw, x.oldQty ? h('span', { class: 'muted' }, `（原来 ${x.oldQty}）`) : null), h('td', { class: x.uncertain.length ? 'unsure' : '' }, `${x.qty ?? '?'} ${x.unit || ''}${x.spec ? '（' + x.spec + '）' : ''}`)))),
        g.removed.length ? h('div', { class: 'red' }, '表格里删掉了：', g.removed.map(x => `${x.donor} ${x.item} ${x.qty_raw}`).join('、'), '，确认后从认捐里去掉。') : null,
        h('div', { class: 'small muted' }, `新增或改动 ${news.length} 行，已导入过 ${g.rows.length - news.length} 行（不会重复记）。`));
    }),
    h('button', { onclick: e => guard(async () => {
      const on = picks.filter(p => p.on).map(p => p.g);
      if (on.some(g => !g.matchesBatch)) { toast('不是这家食堂的组，demo 还不能当场新建批次，请取消勾选', true); return; }
      const c = await api.importCommit(id, { source: 'table', rows: on.flatMap(g => g.rows), removeIds: on.flatMap(g => g.removed.map(x => x.id)), newDemand: on.flatMap(g => g.newDemand) });
      toast(`新增 ${c.added}，改动 ${c.changed}，去掉 ${c.removed}`); batch(id);
    }, e.target) }, '确认导入')));
}
function pkgTable(list) {
  return h('div', { class: 'box scroll' }, h('table', {},
    h('tr', {}, ['', '快递', '运单号', '取件码', '取件点', '到站（截图上）', '称呼', '状态', '标记', '来源'].map(t => h('th', {}, t))),
    list.map(p => h('tr', {},
      h('td', {}, h('a', { href: `#/pkg/${p.id}` }, p.status === '已清点' ? '核对' : '看')),
      h('td', {}, p.courier || '—'), h('td', {}, p.waybill || '—'), h('td', {}, p.pickup_code || (p.status === '待取' ? '—' : '（已取，不再显示）')),
      h('td', {}, p.pickup_place || '—'), h('td', {}, p.arrival_date ? `${p.arrival_date}（${p.arrival_source}）` : '—'), h('td', {}, p.who || '未登记'),
      h('td', {}, statusChip(p.status), p.days != null ? h('div', { class: p.days >= 3 ? 'red small' : 'small muted' }, `到了 ${p.days} 天`) : null),
      h('td', {}, flagChips(p.flags), p.batch_candidate ? h('span', { class: 'chip' }, '批次待定') : null), h('td', { class: 'small' }, p.source)))));
}
function draftBox(d) {
  return h('div', { class: 'box' },
    h('div', { class: 'row' }, h('b', {}, `${d.kind}${d.code ? ' · ' + d.code : ''}`), h('span', { class: 'small muted' }, d.created || ''), d.sent_at ? h('span', { class: 'chip' }, '已发') : null,
      h('span', { class: 'right' }, h('button', { class: 'secondary', onclick: () => copy(d.text) }, '复制'), ' ',
        d.sent_at ? null : h('button', { class: 'secondary', onclick: e => guard(async () => { await api.draftSent(d.id); route(); }, e.target) }, '已发'))),
    h('div', { class: 'draft' }, d.text));
}

// ---------- 三张清单 ----------
async function lists() {
  const L = await api.lists();
  show('#/lists', h('h1', {}, '三张清单'),
    h('p', { class: 'small muted' }, '一条记录只有状态真变了才会离开清单，这里不能手动删。'),
    h('h2', {}, `没人取（${L.noPickup.length}）`),
    L.noPickup.map(p => h('div', { class: 'box' },
      h('div', { class: 'row' }, h('b', { class: 'red' }, `到了 ${p.days} 天`), `${p.courier || ''} ${p.waybill || ''}`, `· ${p.pickup_place || ''}`, `· 取件码 ${p.pickup_code || '—'}`),
      p.volunteer ? h('div', {}, `志愿者：${p.volunteer.name} `, p.volunteer.phone ? h('a', { href: `tel:${p.volunteer.phone}` }, p.volunteer.phone) : '（没留电话）') : h('div', { class: 'red' }, '这家食堂还没有志愿者'),
      p.reminder ? [h('div', { class: 'draft' }, p.reminder), h('button', { class: 'secondary', onclick: () => copy(p.reminder) }, '复制提醒')] : null)),
    h('h2', {}, `待认领（${L.unclaimed.length}）`),
    L.unclaimed.map(p => h('div', { class: 'box' },
      h('div', { class: 'row' }, statusChip(p.status), `${p.courier || ''} ${p.waybill || '（没有运单号）'}`, `· ${p.pickup_place || ''}`, `· 来源：${p.source}`, h('a', { class: 'right', href: `#/pkg/${p.id}` }, '看')),
      p.candidates.length ? h('div', { class: 'small' }, '系统猜的候选：', p.candidates.map(c => `可能是接龙里${c.donor}的${c.item}（${c.why}）`).join('；')) : h('div', { class: 'small muted' }, '没有候选。'))),
    h('h2', {}, `数量对不上 / 有问题（${L.mismatch.length}）`),
    L.mismatch.map(p => h('div', { class: 'box' },
      h('div', { class: 'row' }, statusChip(p.status), flagChips(p.flags), `${p.courier || ''} 尾号 ${p.tail || '—'}`, h('a', { class: 'right', href: `#/pkg/${p.id}` }, p.status === '已清点' ? '核对' : '看')),
      p.mismatch_note ? h('div', {}, '差在哪：', p.mismatch_note) : null,
      p.problem_note ? h('div', {}, '问题：', p.problem_note) : null,
      p.items.length ? h('div', { class: 'small' }, '登记写的：', p.items.map(qtyTxt).join('、')) : null,
      p.counted ? h('div', { class: 'small' }, '清点：', p.counted.map(qtyTxt).join('、')) : null,
      p.photos.length ? h('div', { class: 'thumbs' }, p.photos.map(ph => h('img', { src: ph.url, title: ph.kind }))) : null)));
}

// ---------- 核对一个包裹 ----------
async function pkg(id) {
  const d = await api.pkg(id);
  const p = d.pkg;
  const canVerify = p.status === '已清点';
  const batchSel = h('select', {}, d.batches.map(b => h('option', { value: b.id, selected: b.id === p.batch_id ? true : null }, b.code)));
  const regSel = h('select', {}, h('option', { value: '' }, '（没有登记）'), d.registrations.map(r => h('option', { value: r.id, selected: r.id === p.registration_id ? true : null }, `${r.name}（${r.at} 登记）`)));
  const pledgeSel = h('select', {}, h('option', { value: '' }, '（不对应认捐）'), d.candidates.map(c => h('option', { value: c.id, selected: d.verification?.pledge_id === c.id ? true : null }, `${c.donor} ${c.item} ${c.qty ?? ''}${c.unit || ''}（${c.why}）`)));
  const keep = h('input', { type: 'checkbox', style: 'width:auto', checked: p.flags.includes('数量对不上') ? true : null });
  const concl = h('input', { placeholder: '结论（处理完写一句）' });
  const goods = d.photos.filter(x => x.kind !== 'label');
  const labels = d.photos.filter(x => x.kind === 'label');
  const checks = goods.map(ph => ({ ph, cb: h('input', { type: 'checkbox', checked: (d.verification ? ph.is_public : ph.kind === 'goods') ? true : null }) }));
  show('', h('h1', {}, `包裹 ${p.courier || ''} ${p.waybill || ''}`),
    h('div', { class: 'row' }, statusChip(p.status), flagChips(p.flags), p.batch_candidate ? h('span', { class: 'chip' }, '批次待定') : null, h('span', { class: 'small muted' }, `来源：${p.source}`)),
    h('div', { class: 'small muted' }, Object.entries(p.steps).map(([k, v]) => `${k} ${v}`).join(' → ')),
    h('div', { class: 'cols' },
      h('div', { class: 'box' }, h('h3', {}, '左：登记 / 认捐写的'),
        d.registration ? [h('div', {}, `称呼：${d.registration.name}${d.registration.anonymous ? '（选了匿名）' : ''} · 手机尾号：${d.registration.tail || '没留'} · ${d.registration.source}`),
          d.registration.note ? h('div', {}, `补充：${d.registration.note}`) : null] : h('div', { class: 'muted' }, '没人登记'),
        p.items.length ? h('div', {}, '这个包裹里：', p.items.map(qtyTxt).join('、')) : null,
        h('div', { class: 'small' }, `取件点：${p.pickup_place || '—'} · 截图上的到站时间：${p.arrival_text || '—'}${p.arrival_source ? `（出处：${p.arrival_source}）` : ''}`),
        h('div', { class: 'small' }, '认捐候选：', d.candidates.length ? d.candidates.map(c => `${c.donor} ${c.item} ${c.qty ?? ''}${c.unit || ''}（${c.why}）`).join('；') : '没有')),
      h('div', { class: 'box' }, h('h3', {}, '右：食堂清点的'),
        d.count ? [h('table', {}, h('tr', {}, ['品名', '实收', '原因'].map(t => h('th', {}, t))),
          d.count.items.map(i => h('tr', {}, h('td', {}, i.name), h('td', {}, `${i.qty} ${i.unit || ''}${i.spec ? '（' + i.spec + '）' : ''}`), h('td', { class: i.mismatch ? 'red' : '' }, i.reason ? `${i.reason}${i.reasonNote ? '：' + i.reasonNote : ''}` : (i.mismatch ? '对不上' : ''))))),
        h('div', { class: 'small' }, `面单读出的运单号：${d.count.waybill_read || '—'}${d.count.waybill_match === 0 ? '（和包裹对不上）' : d.count.waybill_match === 1 ? '（对上了）' : ''}`),
        h('div', { class: 'small muted' }, `清点页打开 ${d.count.started || '—'}，填完 ${d.count.submitted}${d.count.seconds != null ? `，用了 ${d.count.seconds} 秒` : ''}`)] : h('div', { class: 'muted' }, '还没清点'),
        d.trip ? h('div', {}, `食堂确认：${d.trip.confirmer}（${d.trip.at}）`, d.trip.dissent ? h('div', { class: 'red' }, `不同意见：${d.trip.dissent}`) : null) : null)),
    h('h3', {}, '照片'),
    h('p', { class: 'small muted' }, '勾了的物资照片核对后出现在公开页上。有人脸的请取消。面单照片不能公开，不在这里选。'),
    h('div', { class: 'thumbs' }, checks.map(({ ph, cb }) => h('label', {}, cb, h('img', { src: ph.url, title: ph.kind })))),
    labels.length ? h('details', {}, h('summary', { class: 'small' }, `面单 / 截图照片 ${labels.length} 张（只给中心看）`), h('div', { class: 'thumbs' }, labels.map(ph => h('img', { src: ph.url })))) : null,
    canVerify ? h('div', { class: 'box' }, h('h3', {}, '核对（一次确认）'),
      h('label', { class: 'field' }, h('span', {}, '属于哪一批'), batchSel),
      h('label', { class: 'field' }, h('span', {}, '对应哪条登记'), regSel),
      h('label', { class: 'field' }, h('span', {}, '对应哪条认捐（系统给的是候选）'), pledgeSel),
      p.flags.includes('数量对不上') ? h('label', { class: 'row' }, keep, h('span', {}, '还要追，留在「数量对不上」清单里')) : null,
      concl,
      h('p'), h('button', { onclick: e => guard(async () => {
        const r = await api.verify(id, { batchId: +batchSel.value, registrationId: regSel.value || null, pledgeId: pledgeSel.value || null, publicPhotoIds: checks.filter(x => x.cb.checked).map(x => x.ph.id), keepMismatch: keep.checked, conclusion: concl.value.trim() });
        toast(r.receipt ? '核对过，回执草稿已写好' : '核对过'); pkg(id);
      }, e.target) }, '核对过')) : null,
    d.receipt ? [h('h3', {}, '回执'), draftBox({ kind: '回执', text: d.receipt, id: 0, sent_at: 1 })] : null,
    h('details', {}, h('summary', {}, `操作记录（${d.audit.length}）`),
      h('table', {}, h('tr', {}, ['时间', '谁', '字段', '改前', '改后', '怎么来的'].map(t => h('th', {}, t))),
        d.audit.map(a => h('tr', {}, h('td', {}, a.at), h('td', {}, `${a.role} ${a.actor_name || ''}`), h('td', {}, a.field), h('td', {}, a.before ?? ''), h('td', {}, a.after ?? ''), h('td', {}, a.how))))));
}

// ---------- 草稿箱、志愿者 ----------
async function drafts() {
  const ds = await api.drafts();
  show('#/drafts', h('h1', {}, '草稿箱'), h('p', { class: 'small muted' }, '系统写好的文字，改完自己复制出去。点「已发」系统才知道发过了。'), ds.length ? ds.map(draftBox) : h('p', { class: 'muted' }, '没有草稿。'));
}
async function people() {
  const cs = await api.canteens();
  show('#/people', h('h1', {}, '志愿者'),
    h('p', { class: 'small muted' }, '每家食堂一位。生成新链接时，这家食堂的旧链接作废。手机号只有中心看得到。'),
    cs.map(c => {
      const name = h('input', { placeholder: '称呼，比如「王老师」' });
      const phone = h('input', { placeholder: '手机号（11 位，可以不填）', inputmode: 'numeric' });
      const out = h('div');
      return h('div', { class: 'box' }, h('h3', {}, c.name),
        c.volunteers.map(v => h('div', {}, `${v.name} · ${v.phone || '没留电话'} · `, h('a', { href: v.link, target: '_blank' }, '专属链接'), ' ', h('button', { class: 'secondary', onclick: () => copy(v.link) }, '复制链接'))),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, name), h('div', { class: 'grow' }, phone),
          h('button', { onclick: e => guard(async () => { const r = await api.addVolunteer(c.id, name.value, phone.value.trim()); out.replaceChildren('新链接：', h('a', { href: r.link, target: '_blank' }, r.link)); toast('已生成'); setTimeout(people, 1500); }, e.target) }, c.volunteers.length ? '换人，生成新链接' : '生成专属链接')), out);
    }));
}

async function route() {
  ME = await api.me();
  if (!ME.ok) return login();
  const hsh = location.hash || '#/';
  let m;
  if ((m = hsh.match(/^#\/batch\/(\d+)/))) return batch(m[1]);
  if ((m = hsh.match(/^#\/pkg\/(\d+)/))) return pkg(m[1]);
  if (hsh.startsWith('#/new')) return newBatch();
  if (hsh.startsWith('#/lists')) return lists();
  if (hsh.startsWith('#/drafts')) return drafts();
  if (hsh.startsWith('#/people')) return people();
  return overview();
}
window.addEventListener('hashchange', () => guard(route));
guard(route);

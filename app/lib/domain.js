// 业务规则：包裹状态、时间换算、接龙表解析、进度汇总、对外展示的字段白名单、草稿文字。
'use strict';

const STEPS = ['在路上', '待取', '已取', '已清点', '核对过'];
const STEP_COL = { 在路上: 'in_transit_at', 待取: 'waiting_at', 已取: 'picked_at', 已清点: 'counted_at', 核对过: 'verified_at' };
const REASONS = ['少了', '多了', '单位不同', '破损', '东西不一样', '规格不一样', '临期或过期', '找不到对应的认捐', '其他'];
const ANON = '一位爱心人士';
const TZ = 'Asia/Shanghai';

// ---------- 时间 ----------
function bjParts(d) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute };
}
function bjDayIndex(d) { const p = bjParts(d); return Date.UTC(p.y, p.m - 1, p.d) / 86400000; }
// 按北京时间的日历天数算「到了几天」
function daysSince(iso, now = new Date()) {
  if (!iso) return null;
  return bjDayIndex(now) - bjDayIndex(new Date(iso));
}
function fmtDay(d) { const p = bjParts(d); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; }
function fmtDate(iso) { if (!iso) return null; const p = bjParts(new Date(iso)); return `${p.m} 月 ${p.d} 日`; }
function fmtTime(iso) { if (!iso) return null; const p = bjParts(new Date(iso)); return `${p.m}-${p.d} ${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`; }
function bjIso(y, m, d, hh = 12, mm = 0) {
  return new Date(Date.UTC(y, m - 1, d, hh - 8, mm)).toISOString();
}
// 截图上的到站时间：「昨天 16:23」按上传那天换算；只有月日的按上传那年，算出来在未来就退一年
function parseArrival(text, uploadedAt = new Date()) {
  if (!text) return null;
  const t = String(text).trim();
  const up = bjParts(uploadedAt);
  const hm = t.match(/(\d{1,2})[:：](\d{2})/);
  const hh = hm ? +hm[1] : 12, mm = hm ? +hm[2] : 0;
  let m;
  const rel = { 今天: 0, 昨天: 1, 前天: 2 };
  for (const [k, back] of Object.entries(rel)) {
    if (t.includes(k)) {
      const base = Date.UTC(up.y, up.m - 1, up.d) - back * 86400000;
      const b = new Date(base);
      return bjIso(b.getUTCFullYear(), b.getUTCMonth() + 1, b.getUTCDate(), hh, mm);
    }
  }
  if ((m = t.match(/(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/))) return bjIso(+m[1], +m[2], +m[3], hh, mm);
  if ((m = t.match(/(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*日?/))) {
    let y = up.y;
    const iso = bjIso(y, +m[1], +m[2], hh, mm);
    if (new Date(iso) > new Date(uploadedAt.getTime() + 86400000)) y -= 1;
    return bjIso(y, +m[1], +m[2], hh, mm);
  }
  return null;
}

// ---------- 数量 ----------
const CN = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10, 半: 0.5 };
function cnNum(s) {
  if (/^\d+(\.\d+)?$/.test(s)) return +s;
  if (!/^[零一二两三四五六七八九十半]+$/.test(s)) return null;
  if (s === '半') return 0.5;
  if (s.includes('十')) { const [a, b] = s.split('十'); return (a ? CN[a] : 1) * 10 + (b ? CN[b] : 0); }
  return s.length === 1 ? CN[s] : null;
}
// 一格里的数量写法：纯数字直接读；「两桶（5L）」这种混写也拆开，但标成待中心看
function parseQty(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!s) return { qty: null, unit: null, spec: null, mixed: false };
  let m;
  if ((m = s.match(/^(\d+(?:\.\d+)?)$/))) return { qty: +m[1], unit: null, spec: null, mixed: false };
  if ((m = s.match(/^(\d+(?:\.\d+)?)([^\d（(]+)$/))) return { qty: +m[1], unit: m[2], spec: null, mixed: false };
  if ((m = s.match(/^([\d.零一二两三四五六七八九十半]+)([^\d（(]*)[（(](.+)[）)]$/))) {
    return { qty: cnNum(m[1]), unit: m[2] || null, spec: m[3], mixed: true };
  }
  if ((m = s.match(/^([零一二两三四五六七八九十半]+)([^\d（(]+)$/))) return { qty: cnNum(m[1]), unit: m[2], spec: null, mixed: true };
  return { qty: null, unit: null, spec: null, mixed: true };
}
function fmtQty(it) {
  if (!it) return '';
  const q = it.qty == null || it.qty === '' ? '?' : it.qty;
  return `${it.name || it.item || ''} ${q} ${it.unit || ''}${it.spec ? `（${it.spec}）` : ''}`.replace(/\s+/g, ' ').trim();
}
function fmtQtyNoName(it) {
  const q = it.qty == null || it.qty === '' ? '?' : it.qty;
  return `${q} ${it.unit || ''}${it.spec ? `（${it.spec}）` : ''}`.replace(/\s+/g, ' ').trim();
}

// 品名对需求：同名最先；其次认捐的名字里含需求名（大米→米、花生油→油），取最长的需求名；
// 最后才是需求名里含认捐的名字（蛋→鸡蛋）。所以需求里同时有「油」和「酱油」时，「油」不会被算到酱油上
function matchDemand(name, demand) {
  if (!name) return null;
  let best = null, bestRank = 0;
  demand.forEach((d, i) => {
    if (!d.name) return;
    const rank = name === d.name ? 3 : name.includes(d.name) ? 2 : d.name.includes(name) ? 1 : 0;
    if (!rank) return;
    if (rank > bestRank || (rank === bestRank && rank === 2 && d.name.length > demand[best].name.length)) { best = i; bestRank = rank; }
  });
  return best;
}

// ---------- 接龙表（从在线表复制出来的制表符文本） ----------
function parseTsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  const s = String(text).replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(x => x));
}
const HEADERS = [
  ['date', h => h.includes('筹集日期')],
  ['beneficiaries', h => h.includes('受益人')],
  ['canteen', h => h.includes('食堂名称')],
  ['address', h => h.includes('地址') || h.includes('收件人')],
  ['demand_item', h => h.includes('需求物资')],
  ['demand_qty', h => h.includes('需求数量')],
  ['total', h => h.includes('已填数量')],
  ['donor', h => h.includes('捐赠人')],
  ['qty', h => h.includes('捐赠数量')],
  ['note', h => h.includes('备注')],
];
function looksLikeTable(text) { return /\t/.test(text) && /捐赠人/.test(text); }
function parseSheet(text) {
  const rows = parseTsv(text);
  const hi = rows.findIndex(r => r.some(c => c.includes('捐赠人')));
  if (hi < 0) throw new Error('没找到表头（要有「捐赠人名称」那一行）');
  const map = {};
  rows[hi].forEach((h, i) => {
    const hit = HEADERS.find(([k, f]) => !(k in map) && f(h));
    if (hit) map[hit[0]] = i;
  });
  const fill = ['date', 'beneficiaries', 'canteen', 'demand_item', 'demand_qty', 'total'];
  const prev = {}; const out = [];
  for (const r of rows.slice(hi + 1)) {
    const o = {};
    for (const [k, i] of Object.entries(map)) { if (k !== 'address') o[k] = r[i] ?? ''; }
    for (const k of fill) { if (o[k]) prev[k] = o[k]; else if (prev[k]) o[k] = prev[k]; } // 合并单元格按上一行补齐
    if (!o.donor && !o.qty) continue;
    out.push(o);
  }
  // 按「食堂名称 + 筹集日期」分组
  const groups = new Map();
  for (const o of out) {
    const k = `${o.canteen || ''}|${o.date || ''}`;
    if (!groups.has(k)) groups.set(k, { canteen: o.canteen || '', date: o.date || '', beneficiaries: o.beneficiaries || '', rows: [], tableTotals: new Set() });
    const g = groups.get(k);
    if (o.total) g.tableTotals.add(o.total);
    const seen = g.rows.filter(x => x.donor === o.donor && x.item === o.demand_item).length;
    const dq = parseQty(o.demand_qty);
    const pq = parseQty(o.qty);
    g.rows.push({
      key: `${g.canteen}|${g.date}|${o.demand_item}|${o.donor}|${seen}`,
      raw_line: [o.date, o.canteen, o.demand_item, o.demand_qty, o.donor, o.qty].join(' / '),
      donor: o.donor, item: o.demand_item, qty_raw: o.qty,
      qty: pq.qty, unit: pq.unit || dq.unit, spec: pq.spec,
      uncertain: pq.mixed || pq.qty == null ? ['qty', 'unit', 'spec'] : [],
      demand: { name: o.demand_item, qty: dq.qty, unit: dq.unit, raw: o.demand_qty },
      note: o.note || '',
    });
  }
  return [...groups.values()].map(g => ({ ...g, tableTotals: [...g.tableTotals] }));
}

// ---------- 状态 ----------
// how：操作记录里「怎么来的」，默认「人填」；中心替志愿者标已取时写「中心代标」
function advance(db, actor, pkg, to, how) {
  const cur = STEPS.indexOf(pkg.status);
  const nxt = STEPS.indexOf(to);
  if (nxt < 0) throw httpErr(400, '没有这个状态');
  if (nxt <= cur) throw httpErr(409, `包裹已经是「${pkg.status}」，状态只能往前走`);
  const at = db.now();
  db.run(`UPDATE packages SET status = ?, ${STEP_COL[to]} = ? WHERE id = ?`, to, at, pkg.id);
  db.audit(actor, 'package', pkg.id, 'status', pkg.status, to, how);
  pkg.status = to; pkg[STEP_COL[to]] = at;
  return at;
}
function setFlag(db, actor, pkg, flag, on, note) {
  const col = { 待认领: 'flag_unclaimed', 数量对不上: 'flag_mismatch', 有问题: 'flag_problem' }[flag];
  const v = on ? 1 : 0;
  if (pkg[col] === v) return;
  db.run(`UPDATE packages SET ${col} = ? WHERE id = ?`, v, pkg.id);
  db.audit(actor, 'package', pkg.id, `标记:${flag}`, pkg[col] ? '有' : '无', v ? '有' : '无');
  pkg[col] = v;
  if (note != null) {
    const ncol = flag === '有问题' ? 'problem_note' : flag === '数量对不上' ? 'mismatch_note' : null;
    if (ncol) { db.run(`UPDATE packages SET ${ncol} = ? WHERE id = ?`, note, pkg.id); db.audit(actor, 'package', pkg.id, ncol, pkg[ncol], note); pkg[ncol] = note; }
  }
}
function flagsOf(p) {
  return [p.flag_unclaimed && '待认领', p.flag_mismatch && '数量对不上', p.flag_problem && '有问题'].filter(Boolean);
}
function tail4(w) { if (!w) return null; const d = String(w).replace(/^尾号/, ''); return d.slice(-4); }
function isTailOnly(w) { return w != null && /^尾号/.test(String(w)); }

// ---------- 汇总 ----------
function summarize(db, batch) {
  const demand = JSON.parse(batch.demand);
  const pledges = db.all('SELECT * FROM pledges WHERE batch_id = ? AND deleted = 0 AND confirmed = 1', batch.id);
  const lines = demand.map(d => ({ ...d, pledged: 0, arrived: 0, otherUnits: [], arrivedOther: [] }));
  const unmatched = [];
  for (const p of pledges) {
    const i = p.demand_idx;
    if (i == null || !lines[i]) { unmatched.push({ item: p.item, qty: p.qty, unit: p.unit, spec: p.spec }); continue; }
    const L = lines[i];
    if (p.conv_qty != null) L.pledged += p.conv_qty;
    else if (p.qty != null && (!p.unit || p.unit === L.unit)) L.pledged += p.qty;
    else L.otherUnits.push({ id: p.id, item: p.item, qty: p.qty, unit: p.unit, spec: p.spec });
  }
  // 「到了多少」只算中心核对过的包裹的清点数
  const counted = db.all(`SELECT c.items FROM counts c JOIN packages p ON p.id = c.package_id WHERE p.batch_id = ? AND p.status = '核对过'`, batch.id);
  const arrivedOther = [];
  for (const c of counted) {
    for (const it of JSON.parse(c.items)) {
      const i = matchDemand(it.name, demand);
      if (i != null && it.unit === lines[i].unit && it.qty != null) lines[i].arrived += Number(it.qty);
      else {
        const o = { name: it.name, qty: it.qty, unit: it.unit, spec: it.spec, demandName: i != null ? demand[i].name : null };
        arrivedOther.push(o);
        if (i != null) lines[i].arrivedOther.push(o); // 单位不同不硬加，原样列出来
      }
    }
  }
  for (const L of lines) {
    L.short = Math.max(0, L.qty - L.pledged);
    L.over = Math.max(0, L.pledged - L.qty);
  }
  return { lines, unmatched, arrivedOther };
}

// ---------- 对外展示（白名单） ----------
function displayName(reg) {
  if (!reg) return null;
  if (reg.anonymous || !reg.display_name) return ANON;
  return reg.display_name;
}
function stepDates(p) {
  const o = {};
  for (const s of STEPS) if (p[STEP_COL[s]]) o[s] = fmtDate(p[STEP_COL[s]]);
  return o;
}
// 公开页上的一行包裹：只有尾号、快递公司、称呼、走到哪一步、日期；核对过的才带清点数和勾了的照片
function publicPackage(db, p) {
  const reg = p.registration_id ? db.get('SELECT display_name, anonymous FROM registrations WHERE id = ?', p.registration_id) : null;
  const o = {
    id: p.id, tail: tail4(p.waybill), courier: p.courier || null,
    who: reg ? displayName(reg) : null, status: p.status, steps: stepDates(p),
    unclaimed: !!p.flag_unclaimed, canteenConfirmed: !!p.counted_at,
  };
  if (p.status === '核对过') {
    const c = db.get('SELECT items FROM counts WHERE package_id = ?', p.id);
    o.counted = c ? JSON.parse(c.items).map(it => ({ name: it.name, qty: it.qty, unit: it.unit, spec: it.spec })) : [];
    o.photos = db.all(`SELECT id FROM photos WHERE package_id = ? AND is_public = 1 AND kind IN ('goods','usage')`, p.id).map(x => `/photo/${x.id}`);
  }
  return o;
}
function receiptText(db, p, baseUrl) {
  if (p.status !== '核对过') return null;
  const b = db.get('SELECT * FROM batches WHERE id = ?', p.batch_id);
  const cn = db.get('SELECT name FROM canteens WHERE id = ?', p.canteen_id);
  const c = db.get('SELECT items FROM counts WHERE package_id = ?', p.id);
  const items = c ? JSON.parse(c.items) : [];
  const names = [...new Set(items.map(i => i.name).filter(Boolean))].join('、') || '物资';
  const arr = p.arrival_at || p.waiting_at;
  // 没记运单号的包裹（只有取件码）不写尾号
  const parts = [`您为${b.code} 寄的${names}`];
  if (tail4(p.waybill)) parts.push(`包裹尾号 ${tail4(p.waybill)}`);
  if (arr) parts.push(`${fmtDate(arr)}到站`);
  if (p.picked_at) parts.push(`${fmtDate(p.picked_at)}志愿者取件`);
  if (p.counted_at) parts.push(`${fmtDate(p.counted_at)}在${cn.name}清点`);
  parts.push(`实收 ${items.map(fmtQtyNoName).join('、') || '（无）'}`);
  return parts.join('，') + `。照片见：${baseUrl}/b/${b.slug}。谢谢您！`;
}

// ---------- 草稿 ----------
// 收件信息拼成一行：能直接粘到购物软件的地址栏
function recvLine(batch) {
  return [batch.recv_name, batch.recv_phone, batch.recv_address].map(x => (x || '').trim()).filter(Boolean).join(' ');
}
// 「2026-12-10」写成「12月10日」，群里平常这么说；别的写法原样留着
function plainDate(s) {
  const m = /^\d{4}-(\d{1,2})-(\d{1,2})$/.exec(String(s).trim());
  return m ? `${+m[1]}月${+m[2]}日` : s;
}
// 特殊任务第一行写标题和缘由；日常的照旧写「某某食堂筹物」
function noticeDraft(batch, canteen, baseUrl) {
  const demand = JSON.parse(batch.demand).map(d => `${d.name} ${d.qty} ${d.unit}`).join('、');
  const ben = batch.beneficiaries ? `受益长辈 ${batch.beneficiaries} 位，` : '';
  const time = [batch.arrive_window ? `建议寄达：${batch.arrive_window}。` : '', batch.deadline ? `接龙截止：${plainDate(batch.deadline)}。` : ''].join('');
  const first = batch.kind === '特殊' && batch.title
    ? `【${batch.code}】${batch.title}${batch.story ? `——${batch.story}` : ''}`
    : `【${batch.code}】${canteen.name}筹物`;
  return [first, `${batch.kind === '特殊' ? canteen.name + '，' : ''}${ben}需要：${demand}。`, time || null,
    batch.recv_address ? `寄到：${recvLine(batch)}（志愿者取回后送到食堂）` : null,
    `点这个链接可以直接认捐，也可以照旧在接龙表里填、在本群接龙。寄出后在同一个链接登记一下，包裹到没到、用在哪，都能看到：${baseUrl}/b/${batch.slug}`].filter(Boolean).join('\n');
}
// 截止日期读成「2026-12-10」：中心页面上选的是这种；老数据里有「12月5日」这种，按筹集日期那年算。读不出来的当没写
function deadlineDay(batch) {
  const s = String(batch.deadline || '').trim();
  let m;
  if ((m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?$/.exec(s))) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  if ((m = /^(\d{1,2})\s*[-/月]\s*(\d{1,2})\s*日?$/.exec(s))) return `${String(batch.collect_date || '').slice(0, 4) || bjParts(new Date()).y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  return null;
}
// 还能不能在网上认捐：能就返回 null，不能就返回一句白话。截止日期当天还能认捐，第二天（北京时间）起关
function pledgeClosed(batch, now = new Date()) {
  if (batch.status !== '进行中') return '这一批已经结束了';
  if (batch.pledge_status !== '进行中') return '这一批的接龙已经截止了';
  const d = deadlineDay(batch);
  if (d && fmtDay(now) > d) return `这一批 ${plainDate(d)} 已经截止了`;
  return null;
}
// 到货清单（入库单）：一趟清点里这一批的包裹，只用核对过的实收；同名、同单位、同规格的加在一起
function arrivalDraft(db, trip, batch, pkgs, baseUrl) {
  const cn = db.get('SELECT name FROM canteens WHERE id = ?', batch.canteen_id);
  const sum = new Map(); const names = [];
  for (const p of pkgs) {
    const c = db.get('SELECT items FROM counts WHERE package_id = ?', p.id);
    for (const it of c ? JSON.parse(c.items) : []) {
      if (!(Number(it.qty) > 0)) continue;
      const k = [it.name, it.unit || '', it.spec || ''].join('|');
      const o = sum.get(k) || { name: it.name, unit: it.unit, spec: it.spec, qty: 0 };
      o.qty += Number(it.qty); sum.set(k, o);
    }
    // 致谢：登记的称呼（匿名的写「一位爱心人士」）；没登记、认领到接龙的，用接龙里的名称（群里本来就公开）
    const reg = p.registration_id ? db.get('SELECT display_name, anonymous FROM registrations WHERE id = ?', p.registration_id) : null;
    const pl = !reg && p.pledge_id ? db.get('SELECT donor_name FROM pledges WHERE id = ?', p.pledge_id) : null;
    const who = reg ? displayName(reg) : pl && pl.donor_name ? pl.donor_name : null;
    if (who && !names.includes(who)) names.push(who);
  }
  const items = [...sum.values()].map(fmtQty).join('、') || '（没有数出东西）';
  return `${fmtDate(trip.confirmed_at)}${cn.name}收到：${items}。感谢${names.length ? names.join('、') : '各位爱心人士'}。照片和进度：${baseUrl}/b/${batch.slug}`;
}
// 累计公示：需要、认捐、实收（只算核对过的）。单位不同的原样列出，不硬换算。
// 认捐比实收多出来的分两种说：核对过、实收比登记少的，才写「差的 N 还在查」；其余的是还在路上或等清点，不能写成像丢了
function summaryDraft(db, batch, baseUrl, now = new Date()) {
  const s = summarize(db, batch);
  const demand = JSON.parse(batch.demand);
  // 核对过的包裹里，清点时标了「和登记不一样」、实收比登记少的，少多少（按需求行、清点的单位分开记）
  const lack = s.lines.map(() => new Map());
  for (const p of db.all(`SELECT p.items reg, c.items got FROM packages p JOIN counts c ON c.package_id = p.id WHERE p.batch_id = ? AND p.status = '核对过'`, batch.id)) {
    const reg = JSON.parse(p.reg);
    for (const it of JSON.parse(p.got)) {
      if (!it.mismatch) continue;
      const e = reg.find(x => x.name && (x.name.includes(it.name) || it.name.includes(x.name)));
      const i = matchDemand(it.name, demand);
      const d = e ? Number(e.qty) - Number(it.qty) : 0;
      if (i == null || !(d > 0)) continue;
      const u = it.unit || demand[i].unit; lack[i].set(u, (lack[i].get(u) || 0) + d);
    }
  }
  const parts = s.lines.map((L, i) => {
    let t = `${L.name}需要 ${L.qty} ${L.unit}，认捐 ${L.pledged} ${L.unit}`;
    if (L.otherUnits.length) t += `，另认捐 ${L.otherUnits.map(fmtQtyNoName).join('、')}`;
    t += `，实收 ${L.arrived} ${L.unit}`;
    if (L.arrivedOther.length) t += `，另收到 ${L.arrivedOther.map(fmtQtyNoName).join('、')}`;
    const gap = Math.max(0, L.pledged - L.arrived);
    const bad = Math.min(gap, lack[i].get(L.unit) || 0);
    if (L.otherUnits.length || L.arrivedOther.length) {
      // 单位混着，数不好算，只说有没有：按单位分开比认捐和实收
      const left = new Map([[L.unit, gap - bad]]);
      for (const o of L.otherUnits) if (o.unit) left.set(o.unit, (left.get(o.unit) || 0) + (Number(o.qty) || 0));
      for (const o of L.arrivedOther) if (left.has(o.unit)) left.set(o.unit, left.get(o.unit) - (Number(o.qty) || 0));
      for (const [u, n] of lack[i]) if (u !== L.unit && left.has(u)) left.set(u, left.get(u) - n);
      if ([...lack[i].values()].some(n => n > 0)) t += '，有对不上的还在查';
      if ([...left.values()].some(n => n > 0)) t += '，还有的在路上或等清点';
    } else {
      if (bad > 0) t += `，差的 ${bad} ${L.unit}还在查`;
      if (gap > bad) t += `，还有 ${gap - bad} ${L.unit}在路上或等清点`;
    }
    return t;
  });
  return `${batch.code} 截至 ${fmtDate(now.toISOString())}：${parts.join('；')}。每个包裹的记录：${baseUrl}/b/${batch.slug}`;
}

// ---------- 导出表格 ----------
// CSV：UTF-8 带 BOM（WPS、Excel 直接打开不乱码）。以 = + - @ 开头的格子前面加 '，免得表格软件当公式执行；
// 很长的纯数字（运单号）前面加制表符，免得被显示成科学计数法、丢掉后几位
function csvCell(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  else if (/^\d{11,}$/.test(s)) s = '\t' + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function toCsv(header, rows) {
  return '\uFEFF' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
function pickupReminder(volName, canteen, place, n, days, link) {
  return `${volName}，${canteen.village}这边${place}有 ${n} 个包裹，最早的已经到了 ${days} 天，方便时去取一趟。取件码在您的页面上：${link}`;
}

function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }

module.exports = {
  STEPS, STEP_COL, REASONS, ANON, daysSince, fmtDay, fmtDate, fmtTime, parseArrival, parseQty, fmtQty, fmtQtyNoName, cnNum,
  matchDemand, parseTsv, parseSheet, looksLikeTable, advance, setFlag, flagsOf, tail4, isTailOnly,
  summarize, publicPackage, displayName, stepDates, receiptText, noticeDraft, deadlineDay, pledgeClosed, plainDate, recvLine, arrivalDraft, summaryDraft, toCsv, pickupReminder, httpErr,
};

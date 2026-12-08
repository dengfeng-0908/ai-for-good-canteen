// 长辈食堂物资工具 demo（示意）服务端：静态页面 + JSON 接口 + SQLite。零依赖，Node 22。
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const D = require('./lib/domain');
const vision = require('./lib/vision');
const G = require('./lib/guard');
const { open } = require('./lib/db');

const PORT = +(process.env.PORT || 3110);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const BASE_URL = (process.env.PUBLIC_BASE_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const CENTER_PASSWORD = process.env.CENTER_PASSWORD || '';
const SECRET = process.env.DATA_SECRET || '';
// 演示用的体验入口（/try）：给评委一页选身份，志愿者给一条示意链接、中心不用密码直接进。正式部署不开
const DEMO_TRY = process.env.DEMO_TRY === '1';
if (!CENTER_PASSWORD || !SECRET) { console.error('缺环境变量 CENTER_PASSWORD 或 DATA_SECRET'); process.exit(1); }

const db = open(DATA_DIR, SECRET);
const PUB = path.join(__dirname, 'public');
const DOCS = path.join(__dirname, '..', 'docs');
const { httpErr } = D;
const J = s => JSON.parse(s || 'null');
const rid = (n = 18) => crypto.randomBytes(n).toString('base64url');

// 首次启动放一家示意食堂
if (!db.get('SELECT id FROM canteens LIMIT 1')) {
  db.run('INSERT INTO canteens (name, short, village, address) VALUES (?,?,?,?)', '柳溪村长辈食堂', '柳溪', '柳溪村', '某某县某某镇柳溪村村委会');
}

// ---------- 小工具 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' };
function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function json(res, status, obj) { send(res, status, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' }); }
// 请求体上限：一张照片的 base64（大约原图的 4/3）再留点余量
function readBody(req, limit = Math.ceil(G.limits().photoMaxKb * 1024 * 4 / 3) + 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    // 超了就不再收，剩下的读掉丢弃，好把 413 回给对方
    const onData = c => { size += c.length; if (size > limit) { req.off('data', onData); req.resume(); reject(httpErr(413, '内容太大')); } else chunks.push(c); };
    req.on('data', onData);
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(httpErr(400, '请求格式不对')); } });
    req.on('error', reject);
  });
}
function cookies(req) { return Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(x => x[0])); }
function rateLimit(req, kind, max) { G.hourly(`${kind}:${G.clientIp(req)}`, max, '操作太频繁，请稍后再试'); }
const TOKEN_RE = /^[\w-]{16,40}$/; // 捐赠人浏览器标记：浏览器自己生成的随机串
const str = (v, max = 200) => (v == null ? null : String(v).trim().slice(0, max) || null);
const num = v => (v === '' || v == null || isNaN(Number(v)) ? null : Number(v));

// ---------- 身份 ----------
function centerActor(req) {
  const t = cookies(req).cs;
  if (!t || !db.get('SELECT token FROM sessions WHERE token = ?', t)) return null;
  return { role: '中心', id: null, name: '中心' };
}
function needCenter(req) { const a = centerActor(req); if (!a) throw httpErr(401, '请先登录'); return a; }
function needVolunteer(req) {
  const t = req.headers['x-token'];
  const p = t && db.get(`SELECT * FROM people WHERE token = ? AND role = 'volunteer' AND revoked = 0`, String(t));
  if (!p) throw httpErr(401, '这个链接已失效，请联系中心');
  return { role: '志愿者', id: p.id, name: p.name, canteen_id: p.canteen_id };
}
function batchBySlug(slug) {
  const b = db.get('SELECT * FROM batches WHERE slug = ?', slug);
  if (!b) throw httpErr(404, '没有这一批');
  return b;
}
function pkgById(id) { const p = db.get('SELECT * FROM packages WHERE id = ?', +id); if (!p) throw httpErr(404, '没有这个包裹'); return p; }

// ---------- 照片 ----------
// 上传：只收真的 JPEG（看文件头），单张有上限，同一 IP 每小时有上限，数据目录满了就不收
function savePhoto(req, dataUrl, meta, staff) {
  const L = G.limits();
  const m = /^data:image\/[\w.+-]+;base64,(.+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpErr(400, '照片要先在手机上压缩成 JPEG');
  const buf = Buffer.from(m[1], 'base64');
  if (!G.isJpeg(buf)) throw httpErr(400, '不是 JPEG 照片');
  if (buf.length > L.photoMaxKb * 1024) throw httpErr(413, '照片太大，请压缩后再传');
  if (G.dataUsed(DATA_DIR) + buf.length > L.dataMaxMb * 1024 * 1024) throw httpErr(507, '存储空间满了，暂时不能传照片，请联系中心');
  G.hourly(`upload:${staff ? 's' : 'p'}:${G.clientIp(req)}`, staff ? L.uploadStaffPerHour : L.uploadPerIpHour, '传的照片太多了，请过一会儿再传');
  const file = rid(12) + '.jpg';
  fs.writeFileSync(path.join(DATA_DIR, 'photos', file), buf);
  G.addUsed(buf.length);
  const r = db.run('INSERT INTO photos (kind, file, batch_id, package_id, registration_id, uploader_role, uploader_id, uploaded_at) VALUES (?,?,?,?,?,?,?,?)',
    meta.kind, file, meta.batch_id ?? null, meta.package_id ?? null, meta.registration_id ?? null, meta.role, meta.uid ?? null, db.now());
  return Number(r.lastInsertRowid);
}
function photoPath(id) { const p = db.get('SELECT file FROM photos WHERE id = ?', +id); if (!p) throw httpErr(404, '没有这张照片'); return path.join(DATA_DIR, 'photos', p.file); }
function canSeePhoto(req, ph) {
  if (centerActor(req)) return true;
  const t = req.headers['x-token'] || new URL(req.url, 'http://x').searchParams.get('t');
  if (t) {
    const v = db.get(`SELECT * FROM people WHERE token = ? AND role='volunteer' AND revoked = 0`, String(t));
    if (v) {
      if (ph.uploader_role === '志愿者' && ph.uploader_id === v.id) return true;
      const pk = ph.package_id && db.get('SELECT canteen_id FROM packages WHERE id = ?', ph.package_id);
      if (pk && pk.canteen_id === v.canteen_id) return true;
    }
  }
  if (ph.is_public && ['goods', 'usage'].includes(ph.kind) && ph.package_id) {
    const pk = db.get('SELECT status FROM packages WHERE id = ?', ph.package_id);
    return pk && pk.status === '核对过';
  }
  return false;
}

// ---------- 识别额度 ----------
// 今天（北京时间）用了多少：次数、积分。中心和志愿者算 staff
const today = () => D.fmtDay(new Date());
function usageToday() {
  const r = db.get(`SELECT COUNT(*) n, SUM(staff = 0) pub, COALESCE(SUM(credits), 0) credits, SUM(ok) ok FROM vision_usage WHERE day = ?`, today());
  return { count: r.n, public: r.pub || 0, ok: r.ok || 0, credits: Math.round(r.credits * 100) / 100 };
}
function recognizerOn(staff) {
  if (!vision.configured()) return false;
  const L = G.limits(); const u = usageToday();
  return u.count < L.recogPerDay && (staff || u.public < L.recogPublicPerDay);
}
const DAY_LIMIT = '今天的识别次数用完了，请手动填写';
function recogGate(req, staff, n) {
  if (!vision.configured()) throw httpErr(503, vision.NOT_CONFIGURED);
  const L = G.limits(); const u = usageToday();
  if (u.count + n > L.recogPerDay || (!staff && u.public + n > L.recogPublicPerDay)) throw httpErr(429, DAY_LIMIT);
  for (let i = 0; i < n; i++) G.hourly(`recog:${staff ? 's' : 'p'}:${G.clientIp(req)}`, staff ? L.recogStaffPerHour : L.recogPerIpHour, '识别次数太多了，请手动填写，或过一会儿再试');
}
// 调一次模型，不管成败都记一行（失败时已知的积分也记上）
async function recognize(staff, kind, args) {
  try {
    const r = await vision.call(kind, args);
    db.run('INSERT INTO vision_usage (at, day, staff, kind, ok, ms, credits) VALUES (?,?,?,?,1,?,?)', db.now(), today(), staff ? 1 : 0, kind, r.ms, r.credits);
    return r;
  } catch (e) {
    db.run('INSERT INTO vision_usage (at, day, staff, kind, ok, ms, credits) VALUES (?,?,?,?,0,?,?)', db.now(), today(), staff ? 1 : 0, kind, e.ms ?? null, e.credits ?? null);
    throw e;
  }
}

// ---------- 包裹 ----------
// 同一单只记一个包裹：完整运单号相同，或一边只有尾号、尾号相同
// 只凭尾号认的，快递公司也要一样（两边都写了的话）
function sameWaybill(p, w, courier) {
  const sameCourier = !courier || !p.courier || p.courier.slice(0, 2) === courier.slice(0, 2);
  return (!D.isTailOnly(w) && !D.isTailOnly(p.waybill) && p.waybill === w) ||
    ((D.isTailOnly(w) || D.isTailOnly(p.waybill)) && D.tail4(p.waybill) === D.tail4(w) && sameCourier);
}
function findSame(canteenId, w, code, place, courier) {
  if (w) {
    const hit = db.all('SELECT * FROM packages WHERE canteen_id = ? AND waybill IS NOT NULL', canteenId).find(p => sameWaybill(p, w, courier));
    if (hit) return hit;
  }
  if (code && place) {
    const p = db.get('SELECT * FROM packages WHERE canteen_id = ? AND pickup_code = ? AND pickup_place = ?', canteenId, code, place);
    // 两边都有运单号、又对不上，就是两件：驿站过些天会重用同一个取件码
    if (p && w && p.waybill && !sameWaybill(p, w, courier)) return null;
    return p;
  }
  return null;
}
function openBatchFor(canteenId) {
  const bs = db.all(`SELECT * FROM batches WHERE canteen_id = ? AND status = '进行中' ORDER BY published_at DESC`, canteenId);
  if (!bs.length) return { batch_id: null, candidate: 1 };
  return { batch_id: bs[0].id, candidate: bs.length > 1 ? 1 : 0 };
}
// 新信息并进已有包裹：只补空着的字段，到站信息一来就进「待取」
function mergeInto(actor, p, info, source) {
  const fields = ['courier', 'pickup_code', 'pickup_place', 'arrival_text', 'arrival_at', 'arrival_source', 'dest', 'piece'];
  for (const f of fields) {
    if (info[f] && !p[f]) { db.run(`UPDATE packages SET ${f} = ? WHERE id = ?`, info[f], p.id); db.audit(actor, 'package', p.id, f, null, info[f], '模型读出后人确认'); p[f] = info[f]; }
  }
  if (info.waybill && (!p.waybill || (D.isTailOnly(p.waybill) && !D.isTailOnly(info.waybill)))) {
    db.run('UPDATE packages SET waybill = ? WHERE id = ?', info.waybill, p.id); db.audit(actor, 'package', p.id, 'waybill', p.waybill, info.waybill, '模型读出后人确认'); p.waybill = info.waybill;
  }
  if (p.status === '在路上' && (p.pickup_code || p.arrival_at || p.pickup_place)) D.advance(db, actor, p, '待取');
}
function cleanPkgInfo(x, uploadedAt, source) {
  const arrival_text = str(x.arrival_text, 60);
  return {
    courier: str(x.courier, 30), waybill: str(x.waybill, 40), pickup_code: str(x.pickup_code, 30), pickup_place: str(x.pickup_place, 60),
    arrival_text, arrival_at: D.parseArrival(arrival_text, uploadedAt), arrival_source: arrival_text ? source : null,
    dest: str(x.dest, 60), piece: str(x.piece, 10),
  };
}
function createPackage(actor, base, info, source, items = []) {
  const now = db.now();
  const arrived = !!(info.pickup_code || info.arrival_at || info.pickup_place);
  const r = db.run(`INSERT INTO packages (batch_id, batch_candidate, canteen_id, registration_id, courier, waybill, pickup_code, pickup_place,
    arrival_text, arrival_at, arrival_source, dest, piece, items, status, source, in_transit_at, waiting_at, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  base.batch_id, base.candidate ? 1 : 0, base.canteen_id, base.registration_id ?? null, info.courier, info.waybill, info.pickup_code, info.pickup_place,
  info.arrival_text, info.arrival_at, info.arrival_source, info.dest, info.piece, JSON.stringify(items),
  arrived ? '待取' : '在路上', source, now, arrived ? now : null, now);
  const id = Number(r.lastInsertRowid);
  db.audit(actor, 'package', id, 'status', null, arrived ? '在路上→待取' : '在路上');
  return pkgById(id);
}

// 志愿者、中心看到的包裹。取件码只在「待取」时给，已取以后哪里都不再显示。
// 志愿者（withPhone = false）看到的登记物品只有品名、单位、规格，没有数量：先自己数，提交以后系统再比（先数后对）
function staffPackage(p, withPhone) {
  const days = D.daysSince(p.arrival_at || p.waiting_at);
  const reg = p.registration_id ? db.get('SELECT * FROM registrations WHERE id = ?', p.registration_id) : null;
  const o = {
    id: p.id, batch_id: p.batch_id, batch_candidate: !!p.batch_candidate, pledge_id: p.pledge_id, courier: p.courier, waybill: p.waybill, tail: D.tail4(p.waybill),
    tailOnly: D.isTailOnly(p.waybill),
    pickup_code: p.status === '待取' ? p.pickup_code : null, pickup_place: p.pickup_place, arrival_text: p.arrival_text,
    arrival_date: D.fmtDate(p.arrival_at), arrival_source: p.arrival_source, days: p.status === '待取' ? days : null,
    dest: p.dest, piece: p.piece, items: withPhone ? J(p.items) : J(p.items).map(i => ({ name: i.name, unit: i.unit, spec: i.spec })), status: p.status, flags: D.flagsOf(p), problem_note: p.problem_note, mismatch_note: p.mismatch_note,
    source: p.source, steps: Object.fromEntries(D.STEPS.filter(s => p[D.STEP_COL[s]]).map(s => [s, D.fmtTime(p[D.STEP_COL[s]])])),
    pickedDays: p.status === '已取' ? D.daysSince(p.picked_at) : null,
  };
  if (withPhone) {
    o.who = reg ? D.displayName(reg) : null;
    o.donor_name = reg ? reg.display_name : null;
    o.registration_id = p.registration_id;
  }
  return o;
}

// ---------- 没人登记的包裹归哪一批 ----------
// 认捐只是前期意向，包裹不再对到某一条认捐上；没人登记的包裹只要定归哪一批。
// 候选是这家食堂在筹的几批：包裹里的东西（清点过用实收，没清点用登记）还没筹满的排前面，都满了的排后面，由中心定
function batchCandidates(p) {
  const c = db.get('SELECT items FROM counts WHERE package_id = ?', p.id);
  const names = (c ? J(c.items) : J(p.items)).map(i => i.name).filter(Boolean);
  const out = db.all(`SELECT * FROM batches WHERE canteen_id = ? AND status = '进行中' ORDER BY published_at DESC`, p.canteen_id).map(b => {
    const lines = D.summarize(db, b).lines;
    const short = lines.filter(L => L.short > 0 && (!names.length || names.some(n => n.includes(L.name) || L.name.includes(n) || sharesKeyChar(n, L.name))));
    return { id: b.id, code: b.code, short: short.length, why: short.length ? short.map(L => `${L.name}还差 ${L.short} ${L.unit}`).join('、') : names.length ? '这几样已经筹满' : '已经筹满' };
  });
  return out.sort((a, b) => (b.short > 0) - (a.short > 0)).map(({ short, ...o }) => ({ ...o, full: !short }));
}
// 同品类：按名字里的关键字归类，酱油单算一类（不然「酱油」和「花生油」都带「油」会被当成一类）
function sharesKeyChar(a, b) {
  const kind = n => (n.includes('酱油') ? '酱油' : ['油', '米', '蛋', '面', '盐'].find(k => n.includes(k)));
  return !!kind(a) && kind(a) === kind(b);
}

// ---------- 清点：和登记对不上要选原因 ----------
function itemMismatch(expected, it) {
  if (!expected.length) return false;
  const e = expected.find(x => x.name && it.name && (x.name.includes(it.name) || it.name.includes(x.name)));
  if (!e) return true;
  if (e.unit && it.unit && e.unit !== it.unit) return true; // 单位不同也算对不上，换算由中心在批次页填
  if (e.qty == null || e.qty === '') return false;
  return Number(e.qty) !== Number(it.qty);
}

// ---------- 中心清单 ----------
function lists() {
  const all = db.all(`SELECT * FROM packages ORDER BY id`);
  const vols = Object.fromEntries(db.all(`SELECT * FROM people WHERE role='volunteer' AND revoked = 0`).map(v => [v.canteen_id, v]));
  const canteens = Object.fromEntries(db.all('SELECT * FROM canteens').map(c => [c.id, c]));
  const noPickup = all.filter(p => p.status === '待取' && D.daysSince(p.arrival_at || p.waiting_at) >= 3)
    .map(p => {
      const v = vols[p.canteen_id]; const days = D.daysSince(p.arrival_at || p.waiting_at);
      const samePlace = all.filter(x => x.status === '待取' && x.canteen_id === p.canteen_id && x.pickup_place === p.pickup_place).length;
      return {
        ...staffPackage(p, true), days, volunteer: v ? { name: v.name, phone: db.dec(v.phone_enc) } : null,
        reminder: v ? D.pickupReminder(v.name, canteens[p.canteen_id], p.pickup_place || '取件点', samePlace, days, `${BASE_URL}/v/${v.token}`) : null,
      };
    }).sort((a, b) => b.days - a.days);
  const unclaimed = all.filter(p => p.flag_unclaimed).map(p => ({ ...staffPackage(p, true), candidates: batchCandidates(p) }));
  const mismatch = all.filter(p => p.flag_mismatch || p.flag_problem).map(p => {
    const c = db.get('SELECT * FROM counts WHERE package_id = ?', p.id);
    return { ...staffPackage(p, true), counted: c ? J(c.items) : null, photos: photosOf(p.id, true) };
  });
  return { noPickup, unclaimed, mismatch };
}
function photosOf(pkgId, includeLabel) {
  return db.all('SELECT id, kind, is_public FROM photos WHERE package_id = ? ORDER BY id', pkgId)
    .filter(x => includeLabel || x.kind !== 'label').map(x => ({ id: x.id, kind: x.kind, is_public: !!x.is_public, url: `/photo/${x.id}` }));
}

// ---------- 查找包裹：不限时间（「处理过的」只列最近几天）。单号丢了也能按物品、捐赠人、食堂、批次找；
// 搜「过期」「破损」之类，能找出清点或核对时这么记过的。4 位数字同时按运单号尾号和登记留的手机尾号找 ----------
const SEARCH_MAX = 50;
function searchPackages(raw) {
  const q = String(raw || '').trim().slice(0, 40);
  if (!q) return { q, items: [], more: false };
  if (/^\d{1,3}$/.test(q)) return { q, items: [], more: false, hint: '数字至少输 4 位，比如运单号或手机尾号的最后 4 位' };
  const ql = q.toLowerCase();
  const has = v => v != null && String(v).toLowerCase().includes(ql);
  const canteens = new Map(db.all('SELECT id, name FROM canteens').map(c => [c.id, c.name]));
  const batches = new Map(db.all('SELECT id, code FROM batches').map(b => [b.id, b.code]));
  const regs = new Map(db.all('SELECT id, batch_id, display_name, tail_hmac FROM registrations').map(r => [r.id, r]));
  const tailRegs = /^\d{4}$/.test(q) ? new Set([...regs.values()].filter(r => r.tail_hmac && r.tail_hmac === db.hmac(`${r.batch_id}:${q}`)).map(r => r.id)) : new Set();
  const counts = new Map(db.all('SELECT package_id, items FROM counts').map(c => [c.package_id, J(c.items)]));
  const concl = new Map(db.all('SELECT package_id, conclusion FROM verifications').map(v => [v.package_id, v.conclusion]));
  const out = [];
  for (const p of db.all('SELECT * FROM packages ORDER BY id DESC')) {
    const reg = regs.get(p.registration_id);
    const counted = counts.get(p.id) || null;
    const why = [];
    if (has(p.waybill)) why.push('运单号');
    if (tailRegs.has(p.registration_id)) why.push('手机尾号');
    if (reg && has(reg.display_name)) why.push('捐赠人');
    if ([...J(p.items), ...(counted || [])].some(i => has(i.name) || has(i.spec))) why.push('物品');
    if ((counted || []).some(i => has(i.reason) || has(i.reasonNote)) || has(p.problem_note) || has(p.mismatch_note) || has(concl.get(p.id))) why.push('清点或核对的记录');
    if (has(batches.get(p.batch_id))) why.push('批次');
    if (has(canteens.get(p.canteen_id))) why.push('食堂');
    if (has(p.courier) || has(p.pickup_place)) why.push('快递或取件点');
    if (!why.length) continue;
    if (out.length === SEARCH_MAX) return { q, items: out, more: true };
    out.push({ ...staffPackage(p, true), canteen: canteens.get(p.canteen_id) || null, batch_code: batches.get(p.batch_id) || null, counted, conclusion: concl.get(p.id) || null, why });
  }
  return { q, items: out, more: false };
}

// ---------- 路由 ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

// 公开：捐赠人
on('GET', '/api/pub/batch/:slug', (req, { slug }) => {
  const b = batchBySlug(slug);
  const cn = db.get('SELECT name FROM canteens WHERE id = ?', b.canteen_id);
  const s = D.summarize(db, b);
  const pk = db.all('SELECT * FROM packages WHERE batch_id = ? ORDER BY id DESC', b.id);
  return {
    code: b.code, canteen: cn.name, round: b.round, pledgeStatus: b.pledge_status, arriveWindow: b.arrive_window, deadline: b.deadline,
    beneficiaries: b.beneficiaries,
    // 日常 / 特殊任务；特殊任务的标题、一句话缘由。网上认捐关了的话，pledgeClosed 是一句白话（登记照常能用）
    kind: b.kind, title: b.kind === '特殊' ? b.title : null, story: b.kind === '特殊' ? b.story : null, pledgeClosed: D.pledgeClosed(b),
    // 寄到哪：志愿者服务点的公开收件信息，中心发布时填
    recipient: b.recv_address ? { name: b.recv_name, phone: b.recv_phone, address: b.recv_address } : null,
    demand: s.lines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, pledged: l.pledged, arrived: l.arrived, arrivedOther: l.arrivedOther.map(o => ({ qty: o.qty, unit: o.unit, spec: o.spec })), otherUnits: l.otherUnits.map(o => ({ qty: o.qty, unit: o.unit, spec: o.spec, item: o.item })) })),
    packages: pk.filter(p => !p.flag_unclaimed).map(p => D.publicPackage(db, p)),
    unclaimed: pk.filter(p => p.flag_unclaimed).map(p => D.publicPackage(db, p)),
    recognizer: recognizerOn(!!centerActor(req)),
  };
});
// 这一批已经够了的东西，别的在筹批次还缺不缺：只给食堂名、批次链接、还差多少，不带任何个人信息
on('GET', '/api/pub/batch/:slug/elsewhere', (req, { slug }) => {
  const b = batchBySlug(slug);
  const full = D.summarize(db, b).lines.filter(l => l.pledged >= l.qty);
  return { items: full.length ? othersShort(b.id, full.map(l => l.name)) : [] };
});
// 别的还能认捐的批次里还缺同一样的（每样最多 3 批）。认捐超了的时候也用它推荐别家
function othersShort(exceptId, names) {
  const others = db.all('SELECT * FROM batches WHERE id <> ? ORDER BY published_at DESC', exceptId).filter(o => !D.pledgeClosed(o))
    .map(o => ({ o, lines: D.summarize(db, o).lines, canteen: db.get('SELECT name FROM canteens WHERE id = ?', o.canteen_id).name }));
  const same = (a, c) => a && c && (a.includes(c) || c.includes(a));
  return names.map(name => ({
    name,
    batches: others.flatMap(x => x.lines.filter(L => same(L.name, name) && L.short > 0)
      .map(L => ({ canteen: x.canteen, code: x.o.code, slug: x.o.slug, name: L.name, short: L.short, unit: L.unit }))).slice(0, 3),
  })).filter(i => i.batches.length);
}
// 募捐广场：所有批次的公开信息（食堂名、批次、日常还是特殊任务、标题和缘由、截止日期、每样需要 / 已认捐 / 还差）。
// 不带捐赠人称呼、收件信息、志愿者、包裹。还能认捐的在 open 里（特殊任务在前，再按截止日期近的在前）；筹满或截止的在 done 里
on('GET', '/api/pub/plaza', () => {
  const names = Object.fromEntries(db.all('SELECT id, name FROM canteens').map(c => [c.id, c.name]));
  const rows = db.all('SELECT * FROM batches ORDER BY published_at DESC, id DESC').map(b => {
    const lines = D.summarize(db, b).lines;
    const closed = D.pledgeClosed(b); const full = lines.every(l => l.short <= 0);
    const dl = D.deadlineDay(b);
    return {
      slug: b.slug, canteen: names[b.canteen_id], code: b.code, kind: b.kind,
      title: b.kind === '特殊' ? b.title : null, story: b.kind === '特殊' ? b.story : null,
      deadline: dl ? D.plainDate(dl) : b.deadline || null, deadlineDay: dl, state: closed ? '已截止' : full ? '已筹满' : '在筹',
      demand: lines.map(l => ({ name: l.name, qty: l.qty, pledged: l.pledged, short: l.short, unit: l.unit })),
    };
  });
  const open = rows.filter(r => r.state === '在筹')
    .sort((a, b) => (a.kind === '特殊' ? 0 : 1) - (b.kind === '特殊' ? 0 : 1) || (a.deadlineDay || '9999').localeCompare(b.deadlineDay || '9999'));
  return { open, done: rows.filter(r => r.state !== '在筹').slice(0, 30) };
});
// 网上认捐：捐赠人在广场或批次页上直接认一样。单位就用需求的单位，不超过还差的；超了回 409 并推荐别家还缺这一样的。
// 写进认捐表（来源「网上认捐」），马上算进进度。乱填的由中心作废
on('POST', '/api/pub/batch/:slug/pledge', (req, { slug }, body) => {
  const b = batchBySlug(slug);
  G.hourly(`pledge:${G.clientIp(req)}`, G.limits().pledgePerIpHour, '认捐次数太多了，请过一会儿再试');
  const closed = D.pledgeClosed(b);
  if (closed) throw httpErr(409, `${closed}，不能再认捐了。已经寄出的照常登记`);
  const demand = J(b.demand);
  const i = Number(body.demandIdx);
  if (!Number.isInteger(i) || !demand[i]) throw httpErr(400, '请选捐哪一样');
  const qty = num(body.qty);
  if (qty == null || !(qty > 0)) throw httpErr(400, '请填数量');
  const name = str(body.name, 20);
  return db.tx(() => {
    const L = D.summarize(db, b).lines[i];
    if (qty > L.short) {
      const ew = othersShort(b.id, [L.name])[0];
      throw Object.assign(httpErr(409, L.short > 0 ? `这一样只差 ${L.short} ${L.unit}了` : '这一样已经够了，暂时不需要这么多'),
        { extra: { short: L.short, unit: L.unit, elsewhere: ew ? ew.batches : [] } });
    }
    const who = name || D.ANON;
    const token = TOKEN_RE.test(body.donorToken || '') ? body.donorToken : null;
    const r = db.run(`INSERT INTO pledges (batch_id, round, source, raw_line, donor_name, item, qty_raw, qty, unit, demand_idx, uncertain, confirmed, imported_at, donor_token)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,?)`, b.id, b.round, '网上认捐', '网上认捐', who, L.name, `${qty}${L.unit}`, qty, L.unit, i, '[]', db.now(), token);
    const id = Number(r.lastInsertRowid);
    db.audit({ role: '捐赠人', name: who }, 'pledge', id, 'create', null, `${who} ${L.name} ${qty}${L.unit}`, '网上认捐');
    return {
      ok: true, item: L.name, qty, unit: L.unit, short: L.short - qty,
      recipient: b.recv_address ? { name: b.recv_name, phone: b.recv_phone, address: b.recv_address } : null,
    };
  });
});
on('POST', '/api/pub/batch/:slug/photo', async (req, { slug }, body) => {
  const b = batchBySlug(slug); const center = !!centerActor(req);
  return { photoId: savePhoto(req, body.image, { kind: 'screenshot', batch_id: b.id, role: center ? '中心' : '捐赠人' }, center) };
});
on('POST', '/api/pub/batch/:slug/recognize', async (req, { slug }, body) => {
  const b = batchBySlug(slug);
  const ids = (body.photoIds || []).slice(0, 4).map(Number);
  for (const id of ids) { const ph = db.get('SELECT batch_id, registration_id FROM photos WHERE id = ?', id); if (!ph || ph.batch_id !== b.id || ph.registration_id) throw httpErr(403, '照片不对'); }
  const staff = !!centerActor(req);
  recogGate(req, staff, Math.max(1, ids.length));
  return recognizeMany(staff, 'shot', ids, str(body.text, 300));
});
// 几张图同时读，按顺序拼成一张卡片；有一张没读成就整体提示手动填写
async function recognizeMany(staff, kind, ids, text) {
  const merged = { packages: [], items: [], uncertain: [], unreadable: [] }; let ms = 0; let model; let credits = 0;
  const list = ids.length ? ids : [null];
  const results = await Promise.allSettled(list.map((id, n) => recognize(staff, kind, { imagePath: id ? photoPath(id) : null, text: n === 0 ? text : null })));
  const bad = results.find(x => x.status === 'rejected');
  if (bad) throw bad.reason.status ? bad.reason : httpErr(502, vision.FAILED);
  for (const { value: r } of results) {
    const po = merged.packages.length, io = merged.items.length;
    merged.packages.push(...r.result.packages);
    merged.items.push(...r.result.items.map(i => ({ ...i, pkg: i.pkg == null ? null : i.pkg + po })));
    merged.uncertain.push(...r.result.uncertain.map(u => u.replace(/^(packages|items)\.(\d+)/, (_, g, i) => `${g}.${+i + (g === 'packages' ? po : io)}`)));
    merged.unreadable.push(...r.result.unreadable); ms = Math.max(ms, r.ms); model = r.model; credits += r.credits || 0;
  }
  return { card: merged, model, ms, credits: Math.round(credits * 100) / 100 };
}
on('POST', '/api/pub/batch/:slug/register', (req, { slug }, body) => {
  const b = batchBySlug(slug);
  rateLimit(req, 'register', 30);
  const center = centerActor(req);
  const card = body.card || {};
  const pkgsIn = (card.packages || []).slice(0, 6);
  const itemsIn = (card.items || []).slice(0, 20).map(i => ({ name: str(i.name, 40), qty: str(i.qty, 10), unit: str(i.unit, 10), spec: str(i.spec, 30), pkg: i.pkg == null || i.pkg === '' ? null : +i.pkg }));
  if (!pkgsIn.length) throw httpErr(400, '至少要有一个包裹');
  for (const p of pkgsIn) if (!str(p.waybill) && !str(p.pickup_code)) throw httpErr(400, '每个包裹至少要有运单号或取件码');
  const tail = str(body.tail, 4);
  if (tail && !/^\d{4}$/.test(tail)) throw httpErr(400, '手机尾号是 4 位数字');
  const token = TOKEN_RE.test(body.donorToken || '') ? body.donorToken : rid();
  const actor = center ? { role: '中心', name: '中心转入' } : { role: '捐赠人', name: body.anonymous ? D.ANON : str(body.name, 20) };
  const photoIds = (body.photoIds || []).map(Number);
  // 之前认捐过吗：false = 没认捐、直接买的，登记的物品算进认捐进度；true = 认捐过，不再加；不传 = 没问（老调用方），不加
  const direct = body.pledgedBefore === false;
  const demand = J(b.demand);
  const out = db.tx(() => {
    const cn = db.get('SELECT * FROM canteens WHERE id = ?', b.canteen_id);
    const r = db.run(`INSERT INTO registrations (batch_id, display_name, anonymous, tail_hmac, tail_enc, note, card_raw, card_final, source, donor_token, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, b.id, body.anonymous ? null : str(body.name, 20), body.anonymous ? 1 : 0,
    tail ? db.hmac(`${b.id}:${tail}`) : null, db.enc(tail), str(body.note, 300), body.rawCard ? JSON.stringify(body.rawCard).slice(0, 20000) : null,
    JSON.stringify({ packages: pkgsIn, items: itemsIn }), center ? '中心转入' : '捐赠人自己', token, db.now());
    const regId = Number(r.lastInsertRowid);
    db.audit(actor, 'registration', regId, 'create', null, `${pkgsIn.length} 个包裹`, body.rawCard ? '模型读出后人确认' : '人填');
    for (const id of photoIds) db.run('UPDATE photos SET registration_id = ? WHERE id = ? AND batch_id = ? AND registration_id IS NULL', regId, id, b.id);
    const created = []; const warnings = []; const counted = []; const toConvert = []; const notCounted = []; let again = 0;
    // 没认捐过的：每样对得上需求、写了数量的，记成一条「直接登记」的认捐，进度马上算进去；同一个包裹以前登记过的不再加
    const countIn = items => {
      if (!direct) return;
      for (const it of items) {
        const di = D.matchDemand(it.name, demand); const q = Number(it.qty);
        if (di == null || !(it.qty !== '' && q > 0)) { notCounted.push(it.name || '没写品名的一样'); continue; }
        const unit = it.unit || demand[di].unit;
        const who = body.anonymous ? D.ANON : str(body.name, 20) || D.ANON;
        const x = db.run(`INSERT INTO pledges (batch_id, round, source, raw_line, donor_name, item, qty_raw, qty, unit, spec, demand_idx, uncertain, confirmed, imported_at, registration_id)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?)`, b.id, b.round, '直接登记', '登记时说没认捐过，直接买的', who, it.name, `${it.qty}${unit}`, q, unit, it.spec || null, di, '[]', db.now(), regId);
        db.audit(actor, 'pledge', Number(x.lastInsertRowid), 'create', null, `${who} ${it.name} ${q}${unit}`, '直接登记');
        // 单位和需求不同的（需求按斤、登记写袋）：记下了，但要中心折算以后才算进进度条
        (unit === demand[di].unit ? counted : toConvert).push(`${demand[di].name} ${q} ${unit}`);
      }
    };
    pkgsIn.forEach((x, i) => {
      const info = cleanPkgInfo(x, new Date(), center ? '中心转入的截图' : '捐赠人截图');
      const items = itemsIn.filter(it => it.pkg === i || (pkgsIn.length === 1 && it.pkg == null)).map(({ pkg, ...rest }) => rest);
      if (info.dest && !info.dest.includes(cn.village)) warnings.push(`截图上的收货地「${info.dest}」不是${cn.name}，中心会再核对`);
      let p = findSame(b.canteen_id, info.waybill, info.pickup_code, info.pickup_place, info.courier);
      if (p) {
        // 别人（或自己）已经登记过、或记在别的批次里的同一个包裹：照旧并进去，但告诉登记的人，免得以为新建了一件
        if (p.registration_id || p.batch_id !== b.id) {
          const at = p.batch_id ? db.get('SELECT code FROM batches WHERE id = ?', p.batch_id)?.code : null;
          const tail = p.waybill ? `运单号尾号 ${String(p.waybill).slice(-4)} 的` : '这个';
          warnings.push(`${tail}包裹之前已经登记${at ? `在「${at}」里` : '过'}，这次没有新建，并到了那条记录。`);
        }
        mergeInto(actor, p, info, 'registration');
        if (!p.registration_id) { db.run('UPDATE packages SET registration_id = ?, items = ? WHERE id = ?', regId, JSON.stringify(items), p.id); db.audit(actor, 'package', p.id, 'registration_id', null, regId); countIn(items); } else if (direct) again++;
        if (p.flag_unclaimed) D.setFlag(db, actor, p, '待认领', false);
        p = pkgById(p.id);
      } else {
        p = createPackage(actor, { batch_id: b.id, candidate: info.dest && !info.dest.includes(cn.village) ? 1 : 0, canteen_id: b.canteen_id, registration_id: regId }, info, center ? '中心转入' : '捐赠人截图', items);
        countIn(items);
      }
      for (const id of photoIds) db.run('UPDATE photos SET package_id = COALESCE(package_id, ?) WHERE id = ? AND registration_id = ?', p.id, id, regId);
      created.push(p);
    });
    return { created, warnings, counted, toConvert, notCounted, again };
  });
  return { donorToken: token, packages: out.created.map(p => D.publicPackage(db, p)), warnings: out.warnings, counted: out.counted, toConvert: out.toConvert, notCounted: out.notCounted, again: out.again };
});
function donorView(regs) {
  const out = [];
  for (const r of regs) {
    for (const p of db.all('SELECT * FROM packages WHERE registration_id = ?', r.id)) {
      out.push({ ...D.publicPackage(db, p), receipt: D.receiptText(db, p, BASE_URL) });
    }
  }
  return out;
}
// 我的捐赠：这部手机认捐过、登记过的，跨批次列出来。凭浏览器里存的标记（tokens），
// 换了手机就凭登记时留的手机尾号（tail，只能找回登记过的包裹；网上认捐不留尾号）。
// 只给公开页上本来就有的东西：批次、认捐了什么多少、包裹走到哪一步和实收、回执
on('POST', '/api/pub/mine', (req, params, body) => {
  const tokens = (body.tokens || []).slice(0, 50).map(String).filter(t => TOKEN_RE.test(t));
  const tail = str(body.tail, 4);
  if (tail && !/^\d{4}$/.test(tail)) throw httpErr(400, '手机尾号是 4 位数字');
  if (tail) rateLimit(req, 'mine-tail', 60);
  const inT = tokens.map(() => '?').join(',');
  const out = [];
  for (const b of db.all('SELECT * FROM batches ORDER BY published_at DESC')) {
    const regs = [
      ...(tokens.length ? db.all(`SELECT * FROM registrations WHERE batch_id = ? AND donor_token IN (${inT})`, b.id, ...tokens) : []),
      ...(tail ? db.all('SELECT * FROM registrations WHERE batch_id = ? AND tail_hmac = ?', b.id, db.hmac(`${b.id}:${tail}`)) : []),
    ].filter((r, i, a) => a.findIndex(x => x.id === r.id) === i);
    const pledges = tokens.length ? db.all(`SELECT item, qty, unit, imported_at FROM pledges WHERE batch_id = ? AND source = '网上认捐' AND deleted = 0 AND donor_token IN (${inT}) ORDER BY id`, b.id, ...tokens) : [];
    if (!regs.length && !pledges.length) continue;
    const cn = db.get('SELECT name FROM canteens WHERE id = ?', b.canteen_id);
    out.push({ slug: b.slug, code: b.code, canteen: cn.name, round: b.round, kind: b.kind, title: b.kind === '特殊' ? b.title : null,
      pledges: pledges.map(p => ({ item: p.item, qty: p.qty, unit: p.unit, date: D.fmtDate(p.imported_at) })), packages: donorView(regs) });
  }
  return { batches: out };
});
on('POST', '/api/pub/batch/:slug/mine', (req, { slug }, body) => {
  const b = batchBySlug(slug);
  const tokens = (body.tokens || []).slice(0, 20).map(String);
  if (!tokens.length) return { packages: [] };
  const regs = db.all(`SELECT * FROM registrations WHERE batch_id = ? AND donor_token IN (${tokens.map(() => '?').join(',')})`, b.id, ...tokens);
  return { packages: donorView(regs) };
});
on('POST', '/api/pub/batch/:slug/recover', (req, { slug }, body) => {
  const b = batchBySlug(slug); rateLimit(req, 'recover', 20);
  const tail = str(body.tail, 4);
  if (!tail || !/^\d{4}$/.test(tail)) throw httpErr(400, '请输入 4 位手机尾号');
  const regs = db.all('SELECT * FROM registrations WHERE batch_id = ? AND tail_hmac = ?', b.id, db.hmac(`${b.id}:${tail}`));
  return { packages: donorView(regs) };
});

// 志愿者
on('GET', '/api/vol/me', req => {
  const v = needVolunteer(req);
  const cn = db.get('SELECT name, village FROM canteens WHERE id = ?', v.canteen_id);
  const c = n => db.get(`SELECT COUNT(*) n FROM packages WHERE canteen_id = ? AND ${n}`, v.canteen_id).n;
  return {
    name: v.name, canteen: cn.name, recognizer: recognizerOn(true),
    toPick: c(`status = '待取'`), toCount: c(`status = '已取'`),
  };
});
on('GET', '/api/vol/pickups', req => {
  const v = needVolunteer(req);
  const pk = db.all(`SELECT * FROM packages WHERE canteen_id = ? AND status = '待取' ORDER BY arrival_at`, v.canteen_id).map(p => staffPackage(p, false));
  const groups = {};
  for (const p of pk) { const k = p.pickup_place || '取件点没写'; (groups[k] ||= []).push(p); }
  return { groups: Object.entries(groups).map(([place, items]) => ({ place, items, oldestDays: Math.max(...items.map(i => i.days ?? 0)) })).sort((a, b) => b.oldestDays - a.oldestDays) };
});
on('POST', '/api/vol/pkg/:id/picked', (req, { id }) => {
  const v = needVolunteer(req); const p = pkgById(id);
  if (p.canteen_id !== v.canteen_id) throw httpErr(403, '不是这家食堂的包裹');
  if (p.status !== '待取') throw httpErr(409, `这个包裹现在是「${p.status}」`);
  db.tx(() => { D.advance(db, v, p, '已取'); db.run('UPDATE packages SET picked_by = ? WHERE id = ?', v.id, p.id); });
  return { ok: true, status: '已取' };
});
on('POST', '/api/vol/pkg/:id/notfound', (req, { id }, body) => {
  const v = needVolunteer(req); const p = pkgById(id);
  if (p.canteen_id !== v.canteen_id) throw httpErr(403, '不是这家食堂的包裹');
  D.setFlag(db, v, p, '有问题', true, `驿站没找到${body.note ? '：' + str(body.note, 200) : ''}`);
  return { ok: true };
});
on('POST', '/api/vol/photo', (req, params, body) => {
  const v = needVolunteer(req);
  const kind = ['sms', 'label', 'goods', 'usage'].includes(body.kind) ? body.kind : null;
  if (!kind) throw httpErr(400, '照片种类不对');
  let pkgId = null;
  if (body.packageId) { const p = pkgById(body.packageId); if (p.canteen_id !== v.canteen_id) throw httpErr(403, '不是这家食堂的包裹'); pkgId = p.id; }
  return { photoId: savePhoto(req, body.image, { kind, package_id: pkgId, role: '志愿者', uid: v.id }, true) };
});
on('POST', '/api/vol/recognize', async (req, params, body) => {
  const v = needVolunteer(req);
  const ph = db.get('SELECT * FROM photos WHERE id = ?', +body.photoId);
  if (!ph || ph.uploader_role !== '志愿者' || ph.uploader_id !== v.id) throw httpErr(403, '照片不对');
  // 只读取件短信和面单；物资、使用照片不发给模型（技术说明里这么写的）
  if (!['sms', 'label'].includes(ph.kind)) throw httpErr(400, '这张照片不用识别');
  recogGate(req, true, 1);
  return recognizeMany(true, ph.kind === 'label' ? 'label' : 'shot', [ph.id], null);
});
// 取件短信进来的包裹：对上登记就并进去，对不上记成「待认领」
on('POST', '/api/vol/sms', (req, params, body) => {
  const v = needVolunteer(req);
  const list = (body.packages || []).slice(0, 6);
  if (!list.length) throw httpErr(400, '至少要有一个包裹');
  const ob = openBatchFor(v.canteen_id);
  return db.tx(() => list.map(x => {
    const info = cleanPkgInfo(x, new Date(), '取件短信');
    if (!info.pickup_code && !info.arrival_at && !info.pickup_place) throw httpErr(400, '取件短信至少要有取件码、取件点或到站时间');
    let p = findSame(v.canteen_id, info.waybill, info.pickup_code, info.pickup_place, info.courier);
    if (p) { mergeInto(v, p, info, 'sms'); return { id: p.id, merged: true }; }
    p = createPackage(v, { ...ob, canteen_id: v.canteen_id }, info, '取件短信');
    D.setFlag(db, v, p, '待认领', true);
    if (body.photoId) db.run('UPDATE photos SET package_id = COALESCE(package_id, ?) WHERE id = ? AND uploader_id = ?', p.id, +body.photoId, v.id);
    return { id: p.id, merged: false };
  }));
});
// 驿站里单上没有的件：拍面单，查一遍，对不上就是「待认领」，直接算已取
on('POST', '/api/vol/extra', (req, params, body) => {
  const v = needVolunteer(req);
  const info = cleanPkgInfo(body, new Date(), '志愿者在驿站拍的面单');
  if (!info.waybill) throw httpErr(400, '请填运单号');
  return db.tx(() => {
    let p = findSame(v.canteen_id, info.waybill, null, null, info.courier);
    if (!p) {
      p = createPackage(v, { ...openBatchFor(v.canteen_id), canteen_id: v.canteen_id }, { ...info, pickup_place: info.pickup_place || str(body.place, 60) || '驿站' }, '志愿者在驿站拍的面单');
      D.setFlag(db, v, p, '待认领', true);
    } else mergeInto(v, p, info, 'label');
    if (p.status === '在路上') D.advance(db, v, p, '待取');
    if (p.status === '待取') { D.advance(db, v, p, '已取'); db.run('UPDATE packages SET picked_by = ? WHERE id = ?', v.id, p.id); }
    if (body.photoId) db.run(`UPDATE photos SET package_id = ? WHERE id = ? AND uploader_id = ? AND kind = 'label'`, p.id, +body.photoId, v.id);
    return { id: p.id };
  });
});
on('GET', '/api/vol/trip', req => {
  const v = needVolunteer(req);
  const pk = db.all(`SELECT * FROM packages WHERE canteen_id = ? AND status = '已取' ORDER BY picked_at`, v.canteen_id);
  return {
    reasons: D.REASONS,
    packages: pk.map(p => {
      const c = db.get('SELECT * FROM counts WHERE package_id = ?', p.id);
      const reg = p.registration_id && db.get('SELECT card_final FROM registrations WHERE id = ?', p.registration_id);
      const unassigned = reg ? J(reg.card_final).items.filter(i => i.pkg == null).map(i => i.name) : [];
      return { ...staffPackage(p, false), suggestNames: unassigned, count: c ? { items: J(c.items), submitted: D.fmtTime(c.submitted_at), waybill_match: c.waybill_match } : null };
    }),
  };
});
on('POST', '/api/vol/pkg/:id/count-start', (req, { id }) => {
  const v = needVolunteer(req); const p = pkgById(id);
  if (p.canteen_id !== v.canteen_id) throw httpErr(403, '不是这家食堂的包裹');
  db.run('INSERT INTO count_starts (package_id, volunteer_id, at) VALUES (?,?,?)', p.id, v.id, db.now());
  return { ok: true };
});
on('POST', '/api/vol/pkg/:id/count', (req, { id }, body) => {
  const v = needVolunteer(req); const p = pkgById(id);
  if (p.canteen_id !== v.canteen_id) throw httpErr(403, '不是这家食堂的包裹');
  if (p.status !== '已取') throw httpErr(409, `这个包裹现在是「${p.status}」，不能再改清点`);
  const goods = (body.goodsPhotoIds || []).map(Number);
  const okPhotos = goods.filter(gid => { const ph = db.get('SELECT * FROM photos WHERE id = ?', gid); return ph && ph.kind === 'goods' && ph.uploader_id === v.id; });
  if (!okPhotos.length) throw httpErr(400, '至少拍一张拆开后的物资照片');
  const expected = J(p.items);
  const items = (body.items || []).slice(0, 30).map(i => ({
    name: str(i.name, 40), qty: num(i.qty), unit: str(i.unit, 10), spec: str(i.spec, 30),
    reason: D.REASONS.includes(i.reason) ? i.reason : null, reasonNote: str(i.reasonNote, 200),
  }));
  if (!items.length) throw httpErr(400, '至少填一项');
  items.forEach((it, i) => {
    if (!it.name) throw httpErr(400, `第 ${i + 1} 项没写品名`);
    if (it.qty == null || it.qty < 0) throw httpErr(400, `第 ${i + 1} 项「${it.name}」的数量要自己数了填`);
    it.mismatch = itemMismatch(expected, it);
    if (it.reason === '其他' && !it.reasonNote) throw httpErr(400, `第 ${i + 1} 项选了「其他」，请写一句说明`);
  });
  // 和登记对不上又没选原因：告诉页面是哪几项，不告诉登记的数
  const needReason = items.map((it, i) => (it.mismatch && !it.reason ? i : -1)).filter(i => i >= 0);
  if (needReason.length) throw Object.assign(httpErr(400, '和登记的不一样，请再数一遍；确实是这个数，就选一个原因'), { extra: { needReason } });
  // 登记里有、清点里没填的，也算对不上
  const missing = expected.filter(e => e.name && !items.some(it => it.name && (e.name.includes(it.name) || it.name.includes(e.name))));
  if (missing.length) throw httpErr(400, `登记里有「${missing.map(m => m.name).join('、')}」，请也填一行（没有就填 0 并选原因）`);
  const labelId = body.labelPhotoId ? +body.labelPhotoId : null;
  const waybillRead = str(body.waybillRead, 40);
  const match = waybillRead ? (D.tail4(waybillRead) === D.tail4(p.waybill) && (D.isTailOnly(p.waybill) || D.isTailOnly(waybillRead) || waybillRead === p.waybill) ? 1 : 0) : null;
  const start = db.get('SELECT MAX(at) at FROM count_starts WHERE package_id = ? AND volunteer_id = ?', p.id, v.id);
  db.tx(() => {
    const prev = db.get('SELECT * FROM counts WHERE package_id = ?', p.id);
    if (prev) db.run('UPDATE counts SET items = ?, label_photo_id = ?, waybill_read = ?, waybill_match = ?, started_at = ?, submitted_at = ? WHERE id = ?',
      JSON.stringify(items), labelId, waybillRead, match, start?.at ?? null, db.now(), prev.id);
    else db.run('INSERT INTO counts (package_id, volunteer_id, items, label_photo_id, waybill_read, waybill_match, started_at, submitted_at) VALUES (?,?,?,?,?,?,?,?)',
      p.id, v.id, JSON.stringify(items), labelId, waybillRead, match, start?.at ?? null, db.now());
    db.audit(v, 'count', p.id, 'items', prev ? prev.items : null, JSON.stringify(items));
    for (const gid of okPhotos) db.run('UPDATE photos SET package_id = ? WHERE id = ?', p.id, gid);
    if (labelId) db.run(`UPDATE photos SET package_id = ? WHERE id = ? AND uploader_id = ? AND kind = 'label'`, p.id, labelId, v.id);
  });
  return { ok: true, mismatch: items.some(i => i.mismatch), waybillMatch: match };
});
on('POST', '/api/vol/trip/confirm', (req, params, body) => {
  const v = needVolunteer(req);
  const name = str(body.confirmerName, 20);
  if (!name) throw httpErr(400, '请食堂的人写一下称呼');
  const pk = db.all(`SELECT p.* FROM packages p JOIN counts c ON c.package_id = p.id WHERE p.canteen_id = ? AND p.status = '已取' AND c.trip_id IS NULL`, v.canteen_id);
  if (!pk.length) throw httpErr(400, '这趟还没有清点完的包裹');
  const dissent = {};
  for (const [k, txt] of Object.entries(body.dissent || {})) if (str(txt)) dissent[+k] = str(txt, 200);
  const actor = { ...v, name: `${v.name}（食堂确认：${name}）` };
  return db.tx(() => {
    const r = db.run('INSERT INTO trips (canteen_id, volunteer_id, confirmer_name, confirmed_at, dissent) VALUES (?,?,?,?,?)', v.canteen_id, v.id, name, db.now(), JSON.stringify(dissent));
    const tripId = Number(r.lastInsertRowid);
    for (const p of pk) {
      db.run('UPDATE counts SET trip_id = ? WHERE package_id = ?', tripId, p.id);
      D.advance(db, actor, p, '已清点');
      const items = J(db.get('SELECT items FROM counts WHERE package_id = ?', p.id).items);
      const bad = items.filter(i => i.mismatch);
      const notes = bad.map(i => `${i.name}：${i.reason}${i.reasonNote ? '（' + i.reasonNote + '）' : ''}`);
      if (dissent[p.id]) notes.push(`食堂有不同意见：${dissent[p.id]}`);
      if (notes.length) D.setFlag(db, actor, p, '数量对不上', true, notes.join('；'));
    }
    return { tripId, packages: pk.length };
  });
});

// 中心
on('POST', '/api/center/login', (req, params, body) => {
  const ip = G.clientIp(req);
  G.loginCheck(ip);
  const a = Buffer.from(String(body.password || '')); const b = Buffer.from(CENTER_PASSWORD);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    if (G.loginFailed(ip)) throw httpErr(429, `密码输错太多次，请 ${G.limits().loginLockMin} 分钟后再试`);
    throw httpErr(401, '密码不对');
  }
  G.loginOk(ip);
  return { ok: true, _cookie: newSession('中心') };
});
function newSession(name) {
  const t = rid(24);
  db.run('INSERT INTO sessions (token, created_at) VALUES (?,?)', t, db.now());
  db.audit({ role: '中心', name }, 'session', null, 'login', null, null);
  return `cs=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${BASE_URL.startsWith('https:') ? '; Secure' : ''}`;
}
// 体验入口：没开时只说没开
on('GET', '/api/pub/try', () => {
  if (!DEMO_TRY) return { on: false };
  const v = db.get(`SELECT p.token, c.name AS canteen FROM people p JOIN canteens c ON c.id = p.canteen_id
    WHERE p.role = 'volunteer' AND p.revoked = 0 ORDER BY p.canteen_id, p.id LIMIT 1`);
  return { on: true, volunteer: v ? { canteen: v.canteen, path: `/v/${v.token}` } : null };
});
on('POST', '/api/pub/try/center', req => {
  if (!DEMO_TRY) throw httpErr(404, '没有这个接口');
  rateLimit(req, 'try-center', 30);
  return { ok: true, _cookie: newSession('中心（体验入口）') };
});
on('POST', '/api/center/logout', req => { const t = cookies(req).cs; if (t) db.run('DELETE FROM sessions WHERE token = ?', t); return { ok: true, _cookie: 'cs=; Path=/; Max-Age=0' }; });
on('GET', '/api/center/me', req => {
  const ok = !!centerActor(req);
  if (!ok) return { ok };
  const L = lists();
  const badges = { todo: L.noPickup.length + L.unclaimed.length + L.mismatch.length, drafts: db.get('SELECT COUNT(*) n FROM drafts WHERE sent_at IS NULL').n };
  return { ok, badges, recognizer: recognizerOn(true), recognizerNote: !vision.configured() ? '识别服务未配置：截图和群聊文字需要手动填写。' : !recognizerOn(true) ? '今天的识别次数用完了：截图和群聊文字需要手动填写，明天恢复。' : null, model: vision.model(), baseUrl: BASE_URL };
});
on('GET', '/api/center/canteens', req => {
  needCenter(req);
  return db.all('SELECT * FROM canteens').map(c => ({
    id: c.id, name: c.name, short: c.short, village: c.village, address: c.address, phone: db.dec(c.phone_enc), conversions: J(c.conversions), recvDefault: recvDefault(c),
    volunteers: db.all(`SELECT * FROM people WHERE role='volunteer' AND canteen_id = ? AND revoked = 0`, c.id)
      .map(v => ({ id: v.id, name: v.name, phone: db.dec(v.phone_enc), link: `${BASE_URL}/v/${v.token}` })),
  }));
});
// 加一家食堂：最小的接口，演示和种子数据用（简称用来编批次号，比如「柳溪」→「柳溪1201」）
on('POST', '/api/center/canteens', (req, params, body) => {
  const a = needCenter(req);
  const name = str(body.name, 30), short = str(body.short, 6), village = str(body.village, 20), address = str(body.address, 100);
  if (!name || !short || !village || !address) throw httpErr(400, '食堂名、简称、村名、地址都要填');
  if (db.get('SELECT id FROM canteens WHERE name = ? OR short = ?', name, short)) throw httpErr(409, '已经有同名或同简称的食堂');
  const r = db.run('INSERT INTO canteens (name, short, village, address) VALUES (?,?,?,?)', name, short, village, address);
  db.audit(a, 'canteen', Number(r.lastInsertRowid), 'create', null, name);
  return { id: Number(r.lastInsertRowid) };
});
on('POST', '/api/center/volunteers', (req, params, body) => {
  const a = needCenter(req);
  const cn = db.get('SELECT * FROM canteens WHERE id = ?', +body.canteenId); if (!cn) throw httpErr(404, '没有这家食堂');
  const name = str(body.name, 20); if (!name) throw httpErr(400, '请填称呼');
  const phone = str(body.phone, 20); if (phone && !/^1\d{10}$/.test(phone)) throw httpErr(400, '手机号是 11 位数字');
  const token = rid(18);
  return db.tx(() => {
    for (const old of db.all(`SELECT id FROM people WHERE role='volunteer' AND canteen_id = ? AND revoked = 0`, cn.id)) {
      db.run('UPDATE people SET revoked = 1 WHERE id = ?', old.id); db.audit(a, 'person', old.id, 'revoked', 0, 1);
    }
    const r = db.run(`INSERT INTO people (role, name, phone_enc, canteen_id, token, created_at) VALUES ('volunteer',?,?,?,?,?)`, name, db.enc(phone), cn.id, token, db.now());
    db.audit(a, 'person', Number(r.lastInsertRowid), 'create', null, name);
    return { id: Number(r.lastInsertRowid), link: `${BASE_URL}/v/${token}` };
  });
});
on('GET', '/api/center/overview', req => {
  needCenter(req);
  const L = lists();
  const rows = db.all('SELECT * FROM batches ORDER BY published_at DESC').map(b => {
    const cn = db.get('SELECT name FROM canteens WHERE id = ?', b.canteen_id);
    const s = D.summarize(db, b);
    const pk = db.all('SELECT * FROM packages WHERE batch_id = ?', b.id);
    const n = st => pk.filter(p => D.STEPS.indexOf(p.status) >= D.STEPS.indexOf(st)).length;
    const inB = arr => arr.filter(x => x.batch_id === b.id).length;
    return {
      id: b.id, code: b.code, slug: b.slug, canteen: cn.name, round: b.round, pledgeStatus: b.pledge_status, status: b.status,
      lines: s.lines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit, pledged: l.pledged, short: l.short, over: l.over, arrived: l.arrived, otherUnits: l.otherUnits.length })),
      demand: s.lines.map(l => `${l.name} ${l.qty}${l.unit}`).join('、'),
      pledged: s.lines.map(l => `${l.name} ${l.pledged}${l.unit}${l.otherUnits.length ? ` + ${l.otherUnits.length} 条单位不同` : ''}`).join('、'),
      packages: pk.length, waiting: pk.filter(p => p.status === '待取').length, picked: n('已取'), counted: n('已清点'), verified: n('核对过'),
      pickedNotCounted: pk.filter(p => p.status === '已取' && D.daysSince(p.picked_at) >= 2).length,
      lists: { noPickup: inB(L.noPickup), unclaimed: inB(L.unclaimed), mismatch: inB(L.mismatch) },
    };
  });
  const unassigned = db.all('SELECT COUNT(*) n FROM packages WHERE batch_id IS NULL')[0].n;
  const lim = G.limits();
  return {
    batches: rows, canteenTotals: canteenTotals(), unassignedPackages: unassigned, lists: { noPickup: L.noPickup.length, unclaimed: L.unclaimed.length, mismatch: L.mismatch.length }, recognizer: recognizerOn(true),
    usage: {
      configured: vision.configured(), model: vision.model(), today: usageToday(), perDay: lim.recogPerDay, publicPerDay: lim.recogPublicPerDay,
      diskMb: Math.round(G.dataUsed(DATA_DIR) / 1048576 * 10) / 10, diskMaxMb: lim.dataMaxMb,
    },
  };
});
// 各食堂累计：批次数、核对过的包裹数、各样物资实收合计（只算核对过的；按物资名加单位、规格分开，不换算）、最近一批日期
function canteenTotals() {
  return db.all('SELECT * FROM canteens ORDER BY id').map(c => {
    const bs = db.all('SELECT * FROM batches WHERE canteen_id = ?', c.id);
    const demandOf = Object.fromEntries(bs.map(b => [b.id, J(b.demand)]));
    const pk = db.all(`SELECT p.batch_id, c.items FROM packages p JOIN counts c ON c.package_id = p.id WHERE p.canteen_id = ? AND p.status = '核对过'`, c.id);
    const sum = new Map();
    for (const p of pk) for (const it of J(p.items)) {
      if (!(Number(it.qty) > 0)) continue;
      const d = demandOf[p.batch_id] || []; const i = D.matchDemand(it.name, d);
      const name = i != null ? d[i].name : it.name; // 对上需求的按需求名归，比如「东北大米」归到「米」
      const k = [name, it.unit || '', it.spec || ''].join('|');
      const o = sum.get(k) || { name, unit: it.unit, spec: it.spec, qty: 0 };
      o.qty += Number(it.qty); sum.set(k, o);
    }
    return {
      id: c.id, canteen: c.name, batches: bs.length, verified: pk.length,
      items: [...sum.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh')),
      lastDate: bs.map(b => b.collect_date).sort().pop() || null,
    };
  });
}
on('POST', '/api/center/batches', (req, params, body) => {
  const a = needCenter(req);
  const cn = db.get('SELECT * FROM canteens WHERE id = ?', +body.canteenId); if (!cn) throw httpErr(404, '没有这家食堂');
  const date = str(body.collectDate, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw httpErr(400, '筹集日期格式是 2026-12-01');
  const demand = (body.demand || []).map(d => ({ name: str(d.name, 20), qty: num(d.qty), unit: str(d.unit, 10), spec: str(d.spec, 30) })).filter(d => d.name);
  if (!demand.length) throw httpErr(400, '至少填一样需要的物资');
  for (const d of demand) if (d.qty == null || !d.unit) throw httpErr(400, `「${d.name}」要填数量和单位`);
  const code = `${cn.short}${date.slice(5, 7)}${date.slice(8, 10)}`;
  const slug = rid(6);
  const rv = cleanRecv(body.recv, recvDefault(cn));
  const k = cleanKind(body, date);
  return db.tx(() => {
    const r = db.run(`INSERT INTO batches (slug, code, canteen_id, collect_date, beneficiaries, demand, arrive_window, deadline, recv_name, recv_phone, recv_address, kind, title, story, published_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      slug, code, cn.id, date, str(body.beneficiaries, 10), JSON.stringify(demand), str(body.arriveWindow, 60), k.deadline, rv.name, rv.phone, rv.address, k.kind, k.title, k.story, db.now());
    const id = Number(r.lastInsertRowid);
    db.audit(a, 'batch', id, 'create', null, code);
    const b = db.get('SELECT * FROM batches WHERE id = ?', id);
    db.run('INSERT INTO drafts (batch_id, kind, text, created_at) VALUES (?,?,?,?)', id, '筹物通知', D.noticeDraft(b, cn, BASE_URL), db.now());
    return { id, code, link: `${BASE_URL}/b/${slug}` };
  });
});
// 日常 / 特殊任务：特殊任务要有标题（30 字内）和接龙截止日期，一句话缘由（80 字内）选填。日常的不留标题和缘由
function cleanKind(body, collectDate) {
  const kind = body.kind === '特殊' ? '特殊' : '日常';
  const deadline = str(body.deadline, 20);
  const title = kind === '特殊' ? str(body.title, 30) : null, story = kind === '特殊' ? str(body.story, 80) : null;
  if (kind === '特殊' && !title) throw httpErr(400, '特殊任务要写一个标题');
  if (kind === '特殊' && !D.deadlineDay({ deadline, collect_date: collectDate })) throw httpErr(400, '特殊任务要选接龙截止日期');
  return { kind, title, story, deadline };
}
// 改日常 / 特殊任务、标题、缘由、截止日期：每改一项记一条操作记录，没发的筹物通知跟着改
on('POST', '/api/center/batch/:id/meta', (req, { id }, body) => {
  const a = needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const k = cleanKind(body, b.collect_date);
  return db.tx(() => {
    let n = 0;
    for (const col of ['kind', 'title', 'story', 'deadline']) {
      if ((b[col] ?? null) === k[col]) continue;
      db.run(`UPDATE batches SET ${col} = ? WHERE id = ?`, k[col], b.id); db.audit(a, 'batch', b.id, col, b[col], k[col], '中心改'); n++;
    }
    if (n) {
      const fresh = db.get('SELECT * FROM batches WHERE id = ?', b.id);
      db.run(`UPDATE drafts SET text = ? WHERE batch_id = ? AND kind = '筹物通知' AND sent_at IS NULL`, D.noticeDraft(fresh, db.get('SELECT * FROM canteens WHERE id = ?', b.canteen_id), BASE_URL), b.id);
    }
    return { ok: true, changed: n };
  });
});
// 网上认捐、登记时直接算进来的，乱填的：中心作废（不删，标 deleted，记操作记录），进度跟着回落
on('POST', '/api/center/pledge/:id/void', (req, { id }) => {
  const a = needCenter(req);
  const p = db.get('SELECT * FROM pledges WHERE id = ? AND deleted = 0', +id); if (!p) throw httpErr(404, '没有这条认捐');
  if (!['网上认捐', '直接登记'].includes(p.source)) throw httpErr(409, '接龙导入的认捐在接龙表里改，再导入一次');
  db.tx(() => { db.run('UPDATE pledges SET deleted = 1 WHERE id = ?', p.id); db.audit(a, 'pledge', p.id, 'deleted', 0, 1, '中心作废'); });
  return { ok: true };
});
// 收件信息的默认值：这家食堂上一批填的；第一批用食堂地址和这家食堂志愿者的称呼、电话
function recvDefault(cn) {
  const last = db.get('SELECT recv_name, recv_phone, recv_address FROM batches WHERE canteen_id = ? AND recv_address IS NOT NULL ORDER BY published_at DESC, id DESC LIMIT 1', cn.id);
  if (last) return { name: last.recv_name, phone: last.recv_phone, address: last.recv_address };
  const v = db.get(`SELECT * FROM people WHERE role='volunteer' AND canteen_id = ? AND revoked = 0 ORDER BY id DESC LIMIT 1`, cn.id);
  return { name: v ? v.name : null, phone: v ? db.dec(v.phone_enc) : null, address: cn.address };
}
// 没传的项用默认值；传了空的就是不填
function cleanRecv(r, def = {}) {
  r = r || {};
  const pick = (k, max) => (k in r ? str(r[k], max) : str(def[k], max));
  const o = { name: pick('name', 20), phone: pick('phone', 20), address: pick('address', 100) };
  if (o.phone && !/^[\d\s+-]{5,20}$/.test(o.phone)) throw httpErr(400, '收件电话只能填数字和短横线');
  return o;
}
on('POST', '/api/center/batch/:id/recv', (req, { id }, body) => {
  const a = needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const rv = cleanRecv(body, {});
  if (!rv.address) throw httpErr(400, '请填收件地址');
  return db.tx(() => {
    let n = 0;
    for (const [k, col] of [['name', 'recv_name'], ['phone', 'recv_phone'], ['address', 'recv_address']]) {
      if ((b[col] ?? null) === rv[k]) continue;
      db.run(`UPDATE batches SET ${col} = ? WHERE id = ?`, rv[k], b.id); db.audit(a, 'batch', b.id, col, b[col], rv[k], '中心改'); n++;
    }
    // 还没发出去的筹物通知跟着改
    if (n) {
      const fresh = db.get('SELECT * FROM batches WHERE id = ?', b.id);
      const cn = db.get('SELECT * FROM canteens WHERE id = ?', b.canteen_id);
      db.run(`UPDATE drafts SET text = ? WHERE batch_id = ? AND kind = '筹物通知' AND sent_at IS NULL`, D.noticeDraft(fresh, cn, BASE_URL), b.id);
    }
    return { ok: true, changed: n };
  });
});
// 累计公示：随时点；这一批还有没发的那条就更新它，不另写一条
on('POST', '/api/center/batch/:id/summary-draft', (req, { id }) => {
  const a = needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const text = D.summaryDraft(db, b, BASE_URL);
  const old = db.get(`SELECT id FROM drafts WHERE batch_id = ? AND kind = '累计公示' AND sent_at IS NULL ORDER BY id DESC LIMIT 1`, b.id);
  if (old) { db.run('UPDATE drafts SET text = ?, created_at = ? WHERE id = ?', text, db.now(), old.id); db.audit(a, 'draft', old.id, 'text', null, '更新累计公示'); return { id: old.id, text, updated: true }; }
  const r = db.run('INSERT INTO drafts (batch_id, kind, ref, text, created_at) VALUES (?,?,?,?,?)', b.id, '累计公示', `summary:${b.id}`, text, db.now());
  return { id: Number(r.lastInsertRowid), text, updated: false };
});
on('GET', '/api/center/batch/:id', (req, { id }) => {
  needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const cn = db.get('SELECT * FROM canteens WHERE id = ?', b.canteen_id);
  const s = D.summarize(db, b);
  const convs = J(cn.conversions);
  // 换算建议，点了才用：规格里写着需求的单位（「10斤装」）就照规格；否则用这家食堂上次填过的
  for (const L of s.lines) for (const o of L.otherUnits) {
    if (o.qty == null || !o.unit) continue;
    const m = (o.spec || '').match(/^(\d+(?:\.\d+)?)\s*(\S+?)装?$/);
    const c = m && m[2] === L.unit ? { n: +m[1], why: `规格写的${o.spec}` } : convs.find(c => c.from === o.unit && c.to === L.unit);
    if (c) o.suggest = { n: c.n, text: `${c.why || '上次填过'}，按 1 ${o.unit} = ${c.n} ${L.unit} 算（共 ${+(o.qty * c.n).toFixed(2)} ${L.unit}）` };
  }
  return {
    batch: { ...b, demand: J(b.demand), canteen: cn.name, link: `${BASE_URL}/b/${b.slug}` },
    summary: s,
    pledges: db.all('SELECT * FROM pledges WHERE batch_id = ? AND deleted = 0 ORDER BY id', b.id).map(p => ({ ...p, uncertain: J(p.uncertain) })),
    packages: db.all('SELECT * FROM packages WHERE batch_id = ? OR (batch_id IS NULL AND canteen_id = ?) ORDER BY id', b.id, b.canteen_id).map(p => { const normal = isNormal(p); return { ...staffPackage(p, true), normal, counted: normal ? J(db.get('SELECT items FROM counts WHERE package_id = ?', p.id).items) : undefined }; }),
    drafts: db.all('SELECT * FROM drafts WHERE batch_id = ? ORDER BY id DESC', b.id).map(d => ({ ...d, to: draftTo(d) })),
  };
});
// 导入接龙：表格按表头读，不经模型；群里的文字交模型读成认捐行。都先给中心看，确认后才算数
on('POST', '/api/center/batch/:id/import/preview', async (req, { id }, body) => {
  needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const cn = db.get('SELECT * FROM canteens WHERE id = ?', b.canteen_id);
  const demand = J(b.demand);
  const text = String(body.text || '').slice(0, 50000);
  if (!text.trim()) throw httpErr(400, '先粘贴内容');
  // 同一批里已经有同称呼、同一样的网上认捐（或登记时直接算进来的）：可能是同一个人在网上认了又去接龙，标出来，默认不导入，中心自己定
  const web = db.all(`SELECT donor_name, demand_idx FROM pledges WHERE batch_id = ? AND source IN ('网上认捐', '直接登记') AND deleted = 0`, b.id);
  const dupWeb = (donor, di) => di != null && !!donor && web.some(w => w.demand_idx === di && w.donor_name === String(donor).trim());
  if (D.looksLikeTable(text)) {
    const groups = D.parseSheet(text);
    const existing = db.all(`SELECT * FROM pledges WHERE batch_id = ? AND source = 'table' AND deleted = 0`, b.id);
    return {
      kind: 'table',
      groups: groups.map(g => {
        const matches = g.canteen.includes(cn.village) || cn.name.includes(g.canteen);
        const keys = new Set(g.rows.map(r => r.key));
        const rows = g.rows.map(r => {
          const old = existing.find(e => e.row_key === r.key);
          const di = D.matchDemand(r.item, demand);
          return { ...r, demand_idx: di, change: !old ? '新增' : old.qty_raw === r.qty_raw ? '已导入' : '改动', oldId: old?.id ?? null, oldQty: old?.qty_raw ?? null, dupWeb: !old && dupWeb(r.donor, di) };
        });
        const removed = matches ? existing.filter(e => e.row_key && e.row_key.startsWith(`${g.canteen}|${g.date}|`) && !keys.has(e.row_key)).map(e => ({ id: e.id, donor: e.donor_name, item: e.item, qty_raw: e.qty_raw })) : [];
        const sum = g.rows.reduce((s, r) => s + (r.qty || 0), 0);
        const newDemand = [...new Map(g.rows.filter(r => D.matchDemand(r.item, demand) == null && r.demand.qty != null).map(r => [r.item, r.demand])).values()];
        return {
          canteen: g.canteen, date: g.date, matchesBatch: matches, rows, removed, computedTotal: sum, tableTotals: g.tableTotals,
          totalWarning: g.tableTotals.length && g.tableTotals.some(t => Number(t) !== sum) ? `表格里「已填数量合计」写的是 ${g.tableTotals.join('、')}，系统自己加出来是 ${sum}` : null,
          newDemand,
        };
      }),
    };
  }
  // 群里的文字
  let r;
  try { recogGate(req, true, 1); r = await recognize(true, 'pledge', { text }); } catch (e) {
    if (!e.status) throw e;
    return { kind: 'chat', error: e.message, rows: [] };
  }
  return {
    kind: 'chat', model: r.model, ms: r.ms, credits: r.credits,
    rows: r.result.pledges.map((p, i) => {
      const unc = r.result.uncertain.filter(u => u.startsWith(`pledges.${i}.`)).map(u => u.split('.')[2]);
      const q = D.parseQty(p.qty); const di = D.matchDemand(p.item, demand);
      return { donor: p.donor, item: p.item, qty_raw: [p.qty, p.unit, p.spec ? `（${p.spec}）` : ''].filter(Boolean).join(''), qty: q.qty ?? D.cnNum(p.qty || ''), unit: p.unit, spec: p.spec, delivery: p.delivery, uncertain: unc, demand_idx: di, change: '新增', dupWeb: dupWeb(p.donor, di) };
    }),
  };
});
on('POST', '/api/center/batch/:id/import/commit', (req, { id }, body) => {
  const a = needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const source = body.source === 'table' ? 'table' : 'chat';
  const how = source === 'chat' ? '模型读出后人确认' : '人填';
  return db.tx(() => {
    const demand = J(b.demand);
    for (const d of (body.newDemand || [])) {
      const name = str(d.name, 20); const q = num(d.qty); const unit = str(d.unit, 10);
      if (name && q != null && unit && D.matchDemand(name, demand) == null) { demand.push({ name, qty: q, unit, spec: null }); db.audit(a, 'batch', b.id, 'demand+', null, `${name} ${q}${unit}`); }
    }
    db.run('UPDATE batches SET demand = ? WHERE id = ?', JSON.stringify(demand), b.id);
    let added = 0, changed = 0, removed = 0;
    for (const r of (body.rows || []).slice(0, 500)) {
      if (r.change === '已导入') continue;
      const di = r.demand_idx === '' || r.demand_idx == null ? D.matchDemand(str(r.item, 40), demand) : +r.demand_idx;
      const vals = [str(r.donor, 30), str(r.item, 40), str(r.qty_raw, 40), num(r.qty), str(r.unit, 10), str(r.spec, 30), str(r.delivery, 10), di];
      if (r.change === '改动' && r.oldId) {
        const old = db.get('SELECT * FROM pledges WHERE id = ? AND batch_id = ?', +r.oldId, b.id);
        if (!old) continue;
        db.run('UPDATE pledges SET donor_name=?, item=?, qty_raw=?, qty=?, unit=?, spec=?, delivery=?, demand_idx=?, conv_qty=NULL WHERE id = ?', ...vals, old.id);
        db.audit(a, 'pledge', old.id, 'qty_raw', old.qty_raw, r.qty_raw, how); changed++;
      } else {
        const x = db.run(`INSERT INTO pledges (batch_id, round, source, raw_line, row_key, donor_name, item, qty_raw, qty, unit, spec, delivery, demand_idx, uncertain, imported_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, b.id, b.round, source, str(r.raw_line, 300), str(r.key, 200), ...vals, JSON.stringify(r.uncertain || []), db.now());
        db.audit(a, 'pledge', Number(x.lastInsertRowid), 'create', null, `${r.donor} ${r.item} ${r.qty_raw}`, how); added++;
      }
    }
    for (const pid of (body.removeIds || [])) {
      const old = db.get('SELECT * FROM pledges WHERE id = ? AND batch_id = ? AND deleted = 0', +pid, b.id);
      if (old) { db.run('UPDATE pledges SET deleted = 1 WHERE id = ?', old.id); db.audit(a, 'pledge', old.id, 'deleted', 0, 1); removed++; }
    }
    return { added, changed, removed };
  });
});
// 单位换算只能由中心填；系统记住，下次当建议，点了才用
on('POST', '/api/center/pledge/:id/convert', (req, { id }, body) => {
  const a = needCenter(req);
  const p = db.get('SELECT * FROM pledges WHERE id = ?', +id); if (!p) throw httpErr(404, '没有这条认捐');
  const b = db.get('SELECT * FROM batches WHERE id = ?', p.batch_id);
  const d = J(b.demand)[p.demand_idx]; if (!d) throw httpErr(400, '这条认捐没有对上需求');
  const n = num(body.n); if (!n || n <= 0) throw httpErr(400, '请填换算数');
  if (!p.unit) throw httpErr(400, '这条认捐没有单位');
  const cn = db.get('SELECT * FROM canteens WHERE id = ?', b.canteen_id);
  const convs = J(cn.conversions).filter(c => !(c.from === p.unit && c.to === d.unit));
  convs.push({ from: p.unit, to: d.unit, n });
  return db.tx(() => {
    db.run('UPDATE canteens SET conversions = ? WHERE id = ?', JSON.stringify(convs), cn.id);
    db.audit(a, 'canteen', cn.id, 'conversion', null, `1 ${p.unit} = ${n} ${d.unit}`);
    db.run('UPDATE pledges SET conv_qty = ? WHERE id = ?', p.qty * n, p.id);
    db.audit(a, 'pledge', p.id, 'conv_qty', p.conv_qty, p.qty * n);
    return { ok: true };
  });
});
on('GET', '/api/center/lists', req => { needCenter(req); return lists(); });
on('GET', '/api/center/pkg/:id', (req, { id }) => {
  needCenter(req);
  const p = pkgById(id);
  const reg = p.registration_id ? db.get('SELECT * FROM registrations WHERE id = ?', p.registration_id) : null;
  const c = db.get('SELECT * FROM counts WHERE package_id = ?', p.id);
  const trip = c && c.trip_id ? db.get('SELECT * FROM trips WHERE id = ?', c.trip_id) : null;
  const ver = db.get('SELECT * FROM verifications WHERE package_id = ?', p.id);
  const cn = db.get('SELECT * FROM canteens WHERE id = ?', p.canteen_id);
  const regs = db.all('SELECT id, display_name, anonymous, created_at FROM registrations WHERE batch_id IN (SELECT id FROM batches WHERE canteen_id = ?)', p.canteen_id);
  return {
    pkg: { ...staffPackage(p, true), pickup_code_any: p.pickup_code && p.status === '待取' ? p.pickup_code : null },
    registration: reg ? { id: reg.id, name: D.displayName(reg), rawName: reg.display_name, anonymous: !!reg.anonymous, tail: db.dec(reg.tail_enc), note: reg.note, card: J(reg.card_final), source: reg.source, at: D.fmtTime(reg.created_at) } : null,
    count: c ? { items: J(c.items), waybill_read: c.waybill_read, waybill_match: c.waybill_match, started: D.fmtTime(c.started_at), submitted: D.fmtTime(c.submitted_at), seconds: c.started_at ? Math.round((new Date(c.submitted_at) - new Date(c.started_at)) / 1000) : null } : null,
    trip: trip ? { confirmer: trip.confirmer_name, at: D.fmtTime(trip.confirmed_at), dissent: J(trip.dissent)[p.id] || null } : null,
    verification: ver ? { ...ver, at: D.fmtTime(ver.at), public_photos: J(ver.public_photos) } : null,
    photos: photosOf(p.id, true),
    // 没人登记的包裹归哪一批：这家食堂在筹的几批，还没筹满的排前面
    candidates: p.flag_unclaimed ? batchCandidates(p) : [],
    editable: { fields: PKG_EDITABLE, pickupCode: ['在路上', '待取'].includes(p.status), items: !c },
    registrations: regs.map(r => ({ id: r.id, name: D.displayName(r), at: D.fmtTime(r.created_at) })),
    batches: db.all('SELECT id, code FROM batches WHERE canteen_id = ?', cn.id),
    audit: auditView(db.all(`SELECT * FROM audit WHERE (entity = 'package' OR entity = 'count') AND entity_id = ? ORDER BY id`, p.id)),
    receipt: D.receiptText(db, p, BASE_URL),
  };
});
// 包裹的操作记录给人看：字段换成中文，编号换成名字，物品清单和时间写成平常的样子（原始字段照旧带着）。
// 到站时间推算出的日期、到站信息出自哪张图，是跟着到站时间文字一起记的，并进那一行，不单列
const AUDIT_LABEL = {
  status: '状态', courier: '快递公司', waybill: '运单号', pickup_code: '取件码', pickup_place: '取件点', arrival_text: '到站时间',
  arrival_at: '到站时间（推算）', arrival_source: '到站时间出自', dest: '送至', piece: '件数', items: '登记的物品',
  registration_id: '对应的登记', pledge_id: '对应的认捐', batch_id: '所属批次', public_photos: '公开的照片', problem_note: '「有问题」的说明', mismatch_note: '「对不上」的说明',
};
function auditValue(field, v) {
  if (v == null || v === '') return '—';
  if (field === 'items') { try { return J(v).map(D.fmtQty).join('、') || '（空）'; } catch { return v; } }
  if (field === 'arrival_at') return D.fmtTime(v) || v;
  if (field === 'registration_id') { const r = db.get('SELECT * FROM registrations WHERE id = ?', +v); return r ? `${D.displayName(r)}（${D.fmtTime(r.created_at)} 登记）` : v; }
  if (field === 'pledge_id') { const x = db.get('SELECT donor_name, item, qty_raw FROM pledges WHERE id = ?', +v); return x ? `${x.donor_name || '？'} ${x.item || ''} ${x.qty_raw || ''}`.trim() : v; }
  if (field === 'public_photos') { const n = J(v).length; return n ? `${n} 张` : '不公开'; }
  if (field === 'batch_id') { const b = db.get('SELECT code FROM batches WHERE id = ?', +v); return b ? b.code : v; }
  return v;
}
function auditView(rows) {
  const out = [];
  for (const x of rows) {
    const prev = out[out.length - 1];
    const followsArrival = prev && prev.field === 'arrival_text' && prev.actor_name === x.actor_name;
    if (x.field === 'arrival_at' && followsArrival) continue;
    if (x.field === 'arrival_source' && followsArrival) { if (x.after) prev.afterText += `（${x.after}）`; continue; }
    const label = x.entity === 'count' && x.field === 'items' ? '食堂实收' : (AUDIT_LABEL[x.field] || (x.field || '').replace(/^标记:(.+)$/, '「$1」标记'));
    out.push({ ...x, at: D.fmtTime(x.at), who: x.actor_name && x.actor_name !== x.role ? `${x.role} ${x.actor_name}` : x.role,
      label, beforeText: auditValue(x.field, x.before), afterText: auditValue(x.field, x.after) });
  }
  return out;
}

// 中心改已登记包裹的字段：每改一个字段记一条操作记录（改前、改后）。状态不在这里改
const PKG_EDITABLE = { courier: 30, waybill: 40, pickup_code: 30, pickup_place: 60, arrival_text: 60, dest: 60, piece: 10 };
on('POST', '/api/center/pkg/:id/edit', (req, { id }, body) => {
  const a = needCenter(req); const p = pkgById(id);
  const f = body.fields || {};
  const changes = [];
  for (const [k, max] of Object.entries(PKG_EDITABLE)) {
    if (!(k in f)) continue;
    const v = str(f[k], max);
    if ((p[k] ?? null) === v) continue;
    if (k === 'pickup_code' && !['在路上', '待取'].includes(p.status)) throw httpErr(409, '包裹已经取走了，不能再改取件码');
    changes.push([k, v]);
  }
  let items = null;
  if (Array.isArray(body.items)) {
    items = body.items.slice(0, 20).map(i => ({ name: str(i.name, 40), qty: str(i.qty, 10), unit: str(i.unit, 10), spec: str(i.spec, 30) })).filter(i => i.name);
    if (JSON.stringify(items) === p.items) items = null;
    else if (db.get('SELECT id FROM counts WHERE package_id = ?', p.id)) throw httpErr(409, '已经清点过了，登记的物品不能再改');
  }
  if (!changes.length && !items) return { ok: true, changed: 0 };
  const wb = changes.find(c => c[0] === 'waybill');
  if (wb && wb[1]) {
    const courier = (changes.find(c => c[0] === 'courier') || [])[1] ?? p.courier;
    const dup = db.all('SELECT * FROM packages WHERE canteen_id = ? AND id <> ? AND waybill IS NOT NULL', p.canteen_id, p.id).find(o => sameWaybill(o, wb[1], courier));
    if (dup) throw httpErr(409, `这个运单号和另一个包裹（尾号 ${D.tail4(dup.waybill)}，${dup.status}）对上了，可能是同一个包裹，请先核对`);
  }
  return db.tx(() => {
    for (const [k, v] of changes) {
      db.run(`UPDATE packages SET ${k} = ? WHERE id = ?`, v, p.id);
      db.audit(a, 'package', p.id, k, p[k], v, '中心改');
      p[k] = v;
      if (k === 'arrival_text') {
        const at = D.parseArrival(v, new Date(p.created_at));
        db.run('UPDATE packages SET arrival_at = ?, arrival_source = ? WHERE id = ?', at, v ? '中心改' : null, p.id);
        db.audit(a, 'package', p.id, 'arrival_at', p.arrival_at, at, '中心改');
        p.arrival_at = at;
      }
    }
    if (items) { db.run('UPDATE packages SET items = ? WHERE id = ?', JSON.stringify(items), p.id); db.audit(a, 'package', p.id, 'items', p.items, JSON.stringify(items), '中心改'); }
    if (p.status === '在路上' && (p.pickup_code || p.arrival_at || p.pickup_place)) D.advance(db, a, p, '待取');
    return { ok: true, changed: changes.length + (items ? 1 : 0) };
  });
});
// 认领：「待认领」的包裹（没人登记）定归哪一批，离开待认领。还没清点的也能先定
on('POST', '/api/center/pkg/:id/claim', (req, { id }, body) => {
  const a = needCenter(req); const p = pkgById(id);
  if (!p.flag_unclaimed) throw httpErr(409, '这个包裹不在「待认领」里');
  const b = db.get('SELECT * FROM batches WHERE id = ?', num(body.batchId) ?? -1);
  if (!b) throw httpErr(400, '请选一批');
  if (b.canteen_id !== p.canteen_id) throw httpErr(400, '这一批不是这家食堂的');
  return db.tx(() => {
    db.run('UPDATE packages SET batch_id = ?, batch_candidate = 0 WHERE id = ?', b.id, p.id);
    db.audit(a, 'package', p.id, 'batch_id', p.batch_id, b.id, '中心认领');
    D.setFlag(db, a, p, '待认领', false);
    return { ok: true };
  });
});
// 清除「有问题」：要写一句原因，进操作记录
on('POST', '/api/center/pkg/:id/clear-problem', (req, { id }, body) => {
  const a = needCenter(req); const p = pkgById(id);
  if (!p.flag_problem) throw httpErr(409, '这个包裹没有「有问题」标记');
  const reason = str(body.reason, 200);
  if (!reason) throw httpErr(400, '请写一句为什么清除');
  db.tx(() => {
    D.setFlag(db, a, p, '有问题', false);
    db.audit(a, 'package', p.id, '清除「有问题」的原因', p.problem_note, reason);
  });
  return { ok: true };
});
// 中心代标「已取」：志愿者忘了在手机上点、电话里说已经取了，中心替志愿者标。只推进这一步，
// 不记成志愿者点的（picked_by 空着），清点和实收照旧由志愿者在食堂做
on('POST', '/api/center/pkg/:id/picked', (req, { id }) => {
  const a = needCenter(req); const p = pkgById(id);
  if (p.status !== '待取') throw httpErr(409, `这个包裹现在是「${p.status}」，只有「待取」的才能标为已取走`);
  db.tx(() => D.advance(db, a, p, '已取', '中心代标'));
  return { ok: true, status: '已取' };
});
// 处理过的：最近 30 天中心处理过的事，加上志愿者取走到站满 3 天的包裹（从「没人取」里移走的）。
// 从操作记录和核对表里拼，不另建表；同一个包裹同一分钟里的几条合成一条，新的在前，最多 100 条
const HANDLED_DAYS = 30, HANDLED_MAX = 100;
function handled() {
  const since = new Date(Date.now() - HANDLED_DAYS * 86400000).toISOString();
  const pkgs = new Map();
  const pkgOf = id => { if (!pkgs.has(id)) pkgs.set(id, db.get('SELECT * FROM packages WHERE id = ?', id)); return pkgs.get(id); };
  const ev = [];
  const who = x => (x.actor_name && x.actor_name !== x.role ? `${x.role} ${x.actor_name}` : x.role);
  for (const x of db.all(`SELECT * FROM audit WHERE entity = 'package' AND at >= ? AND (
      (field IN ('pledge_id', 'batch_id') AND how = '中心认领') OR field = '清除「有问题」的原因' OR (field = 'status' AND after = '已取')) ORDER BY id`, since)) {
    const p = pkgOf(x.entity_id); if (!p) continue;
    let what = null;
    if (x.field === 'pledge_id') {
      const pl = db.get('SELECT donor_name, item, qty_raw, qty, unit FROM pledges WHERE id = ?', +x.after);
      // 接龙原话里带单位（「两桶」）就照原话；只有数字的（「60」）用数量加单位
      const q = pl && (pl.qty_raw && /[^\d.\s]/.test(pl.qty_raw) ? pl.qty_raw : pl.qty != null ? `${pl.qty} ${pl.unit || ''}` : pl.qty_raw || '');
      what = pl ? `认领到 ${pl.donor_name || '？'} · ${pl.item || ''} ${q}`.trim() : '认领到一条认捐';
    } else if (x.field === 'batch_id') {
      const b = db.get('SELECT code FROM batches WHERE id = ?', +x.after);
      what = `认领到 ${b ? b.code : '一批'}`;
    } else if (x.field === '清除「有问题」的原因') what = `清除「有问题」：${x.after}`;
    else if (x.how === '中心代标') what = '代标已取走（志愿者没在手机上点）';
    else {
      // 志愿者自己点的已取：只算到站满 3 天的那些（原来在「没人取」里）
      const days = D.daysSince(p.arrival_at || p.waiting_at, new Date(x.at));
      if (days == null || days < 3) continue;
      what = `取走了（已到站 ${days} 天）`;
    }
    ev.push({ at: x.at, who: who(x), what, pkgId: p.id });
  }
  for (const v of db.all('SELECT * FROM verifications WHERE at >= ? ORDER BY id', since)) {
    const what = `核对并公开${v.keep_mismatch ? '，先留在「对不上」里继续跟进' : ''}${v.conclusion ? `：${v.conclusion}` : ''}`;
    ev.push({ at: v.at, who: v.by_name || '中心', what, pkgId: v.package_id });
  }
  ev.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  // 同一个包裹、同一分钟：合成一条
  const merged = [];
  const byKey = new Map();
  for (const e of ev) {
    const key = `${e.pkgId}|${e.at.slice(0, 16)}`;
    const m = byKey.get(key);
    if (m) { if (!m.who.includes(e.who)) m.who.push(e.who); m.what.push(e.what); m.at = e.at; continue; }
    const n = { at: e.at, who: [e.who], what: [e.what], pkgId: e.pkgId };
    byKey.set(key, n); merged.push(n);
  }
  const canteens = Object.fromEntries(db.all('SELECT id, name FROM canteens').map(c => [c.id, c.name]));
  return merged.reverse().slice(0, HANDLED_MAX).map(m => {
    const p = pkgOf(m.pkgId);
    return { at: D.fmtTime(m.at), who: m.who.join('、'), what: m.what,
      pkg: { id: p.id, courier: p.courier, waybill: p.waybill, status: p.status, canteen: canteens[p.canteen_id] || null } };
  });
}
on('GET', '/api/center/handled', req => { needCenter(req); return { days: HANDLED_DAYS, max: HANDLED_MAX, items: handled() }; });
on('GET', '/api/center/search', req => { needCenter(req); return searchPackages(new URL(req.url, 'http://x').searchParams.get('q')); });
// 核对：一次确认归属、清点结果和公开哪些照片
on('POST', '/api/center/pkg/:id/verify', (req, { id }, body) => {
  const a = needCenter(req);
  const p = pkgById(id);
  if (p.status !== '已清点') throw httpErr(409, `这个包裹现在是「${p.status}」，清点完、食堂确认后才能核对`);
  const batchId = num(body.batchId) ?? p.batch_id;
  if (!batchId || !db.get('SELECT id FROM batches WHERE id = ? AND canteen_id = ?', batchId, p.canteen_id)) throw httpErr(400, '请定这个包裹属于哪一批');
  // 包裹不再对到某条认捐上：以前关联过的照旧留着，不再改
  const regId = num(body.registrationId); const pledgeId = p.pledge_id;
  const allowed = new Set(db.all(`SELECT id FROM photos WHERE package_id = ? AND kind IN ('goods','usage')`, p.id).map(x => x.id));
  const pub = (body.publicPhotoIds || []).map(Number).filter(x => allowed.has(x));
  const conclusion = str(body.conclusion, 300);
  const keep = !!body.keepMismatch;
  if (p.flag_mismatch && !keep && !conclusion) throw httpErr(400, '数量对不上的包裹，要么留在清单里，要么写一句结论');
  return db.tx(() => verifyOne(a, p, { batchId, regId, pledgeId, pub, allowed, keep, conclusion }));
});
// 核对一件：定批次、登记，清掉标记，设照片公开，记核对，推进到「核对过」，写回执和到货清单。调用方开事务
function verifyOne(a, p, { batchId, regId, pledgeId, pub, allowed, keep, conclusion }) {
  if (batchId !== p.batch_id || p.batch_candidate) { db.run('UPDATE packages SET batch_id = ?, batch_candidate = 0 WHERE id = ?', batchId, p.id); db.audit(a, 'package', p.id, 'batch_id', p.batch_id, batchId); }
  if (regId && regId !== p.registration_id) { db.run('UPDATE packages SET registration_id = ? WHERE id = ?', regId, p.id); db.audit(a, 'package', p.id, 'registration_id', p.registration_id, regId); }
  // 没人登记的包裹：核对时中心定了归哪一批，就离开「待认领」
  D.setFlag(db, a, p, '待认领', false);
  if (!keep) D.setFlag(db, a, p, '数量对不上', false, conclusion);
  for (const ph of allowed) db.run('UPDATE photos SET is_public = ? WHERE id = ?', pub.includes(ph) ? 1 : 0, ph);
  db.run('INSERT INTO verifications (package_id, by_name, at, batch_id, registration_id, pledge_id, public_photos, keep_mismatch, conclusion) VALUES (?,?,?,?,?,?,?,?,?)',
    p.id, a.name, db.now(), batchId, regId, pledgeId, JSON.stringify(pub), keep ? 1 : 0, conclusion);
  const fresh = pkgById(p.id);
  D.advance(db, a, fresh, '核对过');
  let receipt = null;
  if (!fresh.flag_unclaimed && (fresh.registration_id || fresh.pledge_id)) {
    receipt = D.receiptText(db, fresh, BASE_URL);
    db.run('INSERT INTO drafts (batch_id, kind, ref, text, created_at) VALUES (?,?,?,?,?)', batchId, '回执', `package:${p.id}`, receipt, db.now());
  }
  return { ok: true, receipt, arrival: arrivalDrafts(p.id) };
}
// 正常件：清点完、食堂确认过，有人登记且登记写了物品，实收和登记一样，面单运单号没对不上，没有任何标记，批次已定
// 登记的每样都要写了数量（没写数量时清点填几都不算「对不上」，不能当成对得上），实收每样都对上一样登记
function isNormal(p) {
  const reg = J(p.items);
  if (p.status !== '已清点' || p.flag_unclaimed || p.flag_mismatch || p.flag_problem || p.batch_candidate || !p.batch_id || !p.registration_id || !reg.length) return false;
  if (!reg.every(e => e.name && e.qty != null && e.qty !== '' && Number.isFinite(Number(e.qty)))) return false;
  const c = db.get('SELECT items, waybill_match FROM counts WHERE package_id = ?', p.id);
  if (!c || c.waybill_match === 0) return false;
  const got = J(c.items);
  const regOf = i => reg.find(e => i.name && (e.name.includes(i.name) || i.name.includes(e.name)));
  return got.length === reg.length && got.every(i => { const e = regOf(i); return !i.mismatch && !i.reason && e && Number(i.qty) === Number(e.qty) && (!e.unit || e.unit === i.unit); });
}
// 正常件一次核对：只核对页面上列给人看过、现在仍是正常件的；照片没人逐张看过，一律先不公开，要公开进单个包裹勾
on('POST', '/api/center/batch/:id/verify-normal', (req, { id }, body) => {
  const a = needCenter(req);
  const b = db.get('SELECT * FROM batches WHERE id = ?', +id); if (!b) throw httpErr(404, '没有这一批');
  const ids = new Set((body.ids || []).map(Number));
  const pk = db.all(`SELECT * FROM packages WHERE batch_id = ? AND status = '已清点' ORDER BY id`, b.id).filter(p => ids.has(p.id) && isNormal(p));
  if (!pk.length) throw httpErr(409, '这些包裹已经核对过，或者有了新情况，刷新看看');
  return db.tx(() => {
    const rs = pk.map(p => verifyOne(a, p, { batchId: b.id, regId: p.registration_id, pledgeId: p.pledge_id, pub: [], allowed: new Set(db.all(`SELECT id FROM photos WHERE package_id = ? AND kind IN ('goods','usage')`, p.id).map(x => x.id)), keep: false, conclusion: '正常件一次核对，实收和登记一致' }));
    return { ok: true, verified: pk.length, skipped: ids.size - pk.length, receipts: rs.filter(r => r.receipt).length, arrival: rs.flatMap(r => r.arrival) };
  });
});
// 核对过的包裹改照片公开：补公开批量核对时没公开的，或者撤下照到人脸的
on('POST', '/api/center/pkg/:id/photos', (req, { id }, body) => {
  const a = needCenter(req);
  const p = pkgById(id);
  if (p.status !== '核对过') throw httpErr(409, '核对时一起选公开哪几张；核对过以后才在这里改');
  const photos = db.all(`SELECT id, is_public FROM photos WHERE package_id = ? AND kind IN ('goods','usage') ORDER BY id`, p.id);
  const pub = new Set((body.publicPhotoIds || []).map(Number));
  const before = photos.filter(x => x.is_public).map(x => x.id), after = photos.filter(x => pub.has(x.id)).map(x => x.id);
  if (before.join() === after.join()) return { ok: true, changed: false };
  db.tx(() => {
    for (const x of photos) db.run('UPDATE photos SET is_public = ? WHERE id = ?', pub.has(x.id) ? 1 : 0, x.id);
    db.audit(a, 'package', p.id, 'public_photos', JSON.stringify(before), JSON.stringify(after));
  });
  return { ok: true, changed: true };
});
// 到货清单：这个包裹所在的那趟清点，包裹全都核对过了，就按批次各写一条（每趟每批只写一次）
function arrivalDrafts(pkgId) {
  const c = db.get('SELECT trip_id FROM counts WHERE package_id = ?', pkgId);
  if (!c || !c.trip_id) return [];
  const pk = db.all('SELECT p.* FROM packages p JOIN counts c ON c.package_id = p.id WHERE c.trip_id = ?', c.trip_id);
  if (pk.some(p => p.status !== '核对过')) return [];
  const trip = db.get('SELECT * FROM trips WHERE id = ?', c.trip_id);
  const out = [];
  for (const bid of [...new Set(pk.map(p => p.batch_id))]) {
    const ref = `trip:${trip.id}:batch:${bid}`;
    if (db.get('SELECT id FROM drafts WHERE ref = ?', ref)) continue;
    const text = D.arrivalDraft(db, trip, db.get('SELECT * FROM batches WHERE id = ?', bid), pk.filter(p => p.batch_id === bid), BASE_URL);
    db.run('INSERT INTO drafts (batch_id, kind, ref, text, created_at) VALUES (?,?,?,?,?)', bid, '到货清单', ref, text, db.now());
    out.push(text);
  }
  return out;
}
// 草稿写明发给谁：回执经包裹找到登记的称呼，没有登记的用关联认捐里的称呼；发群里的写哪个群
const DRAFT_TO = { 筹物通知: '捐赠群', 到货清单: '捐赠群和食堂群', 累计公示: '捐赠群' };
function draftTo(d) {
  if (DRAFT_TO[d.kind]) return DRAFT_TO[d.kind];
  if (d.kind !== '回执' || !d.ref || !d.ref.startsWith('package:')) return null;
  const p = db.get('SELECT registration_id, pledge_id FROM packages WHERE id = ?', +d.ref.slice(8));
  if (!p) return null;
  if (p.registration_id) return D.displayName(db.get('SELECT * FROM registrations WHERE id = ?', p.registration_id));
  const pl = p.pledge_id && db.get('SELECT donor_name FROM pledges WHERE id = ?', p.pledge_id);
  return (pl && pl.donor_name) || null;
}
on('GET', '/api/center/drafts', req => {
  needCenter(req);
  return db.all('SELECT d.*, b.code FROM drafts d LEFT JOIN batches b ON b.id = d.batch_id ORDER BY d.sent_at IS NOT NULL, d.id DESC').map(d => ({ ...d, to: draftTo(d), created: D.fmtTime(d.created_at), sent: D.fmtTime(d.sent_at) }));
});
on('POST', '/api/center/draft/:id/sent', (req, { id }) => {
  const a = needCenter(req);
  const d = db.get('SELECT * FROM drafts WHERE id = ?', +id); if (!d) throw httpErr(404, '没有这条草稿');
  if (!d.sent_at) { db.run('UPDATE drafts SET sent_at = ? WHERE id = ?', db.now(), d.id); db.audit(a, 'draft', d.id, 'sent', null, '已发'); }
  return { ok: true };
});

// ---------- 导出表格（只给中心） ----------
// 待领取 = 所有还在待取的包裹；差异表 = 数量对不上、有问题的；待认领；某一批的全部包裹。不放手机号、收件人姓名、取件码
const EXPORTS = {
  waiting: { title: '待领取清单', cols: ['食堂', '批次', '快递', '运单号', '取件点', '到站日期', '到站天数', '状态', '登记的物资和数量', '捐赠人称呼', '处理情况'] },
  mismatch: { title: '差异表', cols: ['食堂', '批次', '快递', '运单号', '取件点', '到站日期', '状态', '登记的物资和数量', '实收的物资和数量', '差异说明', '捐赠人称呼', '处理情况'] },
  unclaimed: { title: '待认领清单', cols: ['食堂', '批次', '快递', '运单号', '取件点', '到站日期', '状态', '实收的物资和数量', '处理情况'] },
  packages: { title: '全部包裹', cols: ['食堂', '批次', '快递', '运单号', '取件点', '到站日期', '状态', '登记的物资和数量', '实收的物资和数量', '差异说明', '捐赠人称呼', '处理情况'] },
};
function exportRow(p, cols) {
  const cn = db.get('SELECT name FROM canteens WHERE id = ?', p.canteen_id);
  const b = p.batch_id ? db.get('SELECT code FROM batches WHERE id = ?', p.batch_id) : null;
  const c = db.get('SELECT items FROM counts WHERE package_id = ?', p.id);
  const ver = db.get('SELECT conclusion FROM verifications WHERE package_id = ?', p.id);
  const reg = p.registration_id ? db.get('SELECT display_name, anonymous FROM registrations WHERE id = ?', p.registration_id) : null;
  const pl = p.pledge_id ? db.get('SELECT donor_name, source FROM pledges WHERE id = ?', p.pledge_id) : null;
  const arr = p.arrival_at || p.waiting_at;
  const v = {
    食堂: cn ? cn.name : '', 批次: b ? b.code + (p.batch_candidate ? '（待确认）' : '') : '未定', 快递: p.courier, 运单号: p.waybill,
    取件点: p.pickup_place, 到站日期: arr ? D.fmtDay(new Date(arr)) : '', 到站天数: p.status === '待取' ? D.daysSince(arr) : '', 状态: p.status,
    登记的物资和数量: J(p.items).map(D.fmtQty).join('、'), 实收的物资和数量: c ? J(c.items).map(D.fmtQty).join('、') : '',
    差异说明: [p.mismatch_note, p.problem_note].filter(Boolean).join('；'),
    捐赠人称呼: reg ? D.displayName(reg) : pl && pl.donor_name ? `${pl.donor_name}（${pl.source === '网上认捐' ? '网上认捐' : '接龙'}）` : '',
    处理情况: [...D.flagsOf(p), ver && ver.conclusion ? `结论：${ver.conclusion}` : null].filter(Boolean).join('；') || (p.status === '核对过' ? '已核对' : ''),
  };
  return cols.map(k => v[k] ?? '');
}
on('GET', '/api/center/export/:list', (req, { list }) => {
  needCenter(req);
  const E = EXPORTS[list]; if (!E) throw httpErr(404, '没有这张清单');
  let pk; let name = E.title;
  if (list === 'waiting') pk = db.all(`SELECT * FROM packages WHERE status = '待取'`).sort((a, b) => D.daysSince(b.arrival_at || b.waiting_at) - D.daysSince(a.arrival_at || a.waiting_at));
  else if (list === 'mismatch') pk = db.all('SELECT * FROM packages WHERE flag_mismatch = 1 OR flag_problem = 1 ORDER BY id');
  else if (list === 'unclaimed') pk = db.all('SELECT * FROM packages WHERE flag_unclaimed = 1 ORDER BY id');
  else {
    const b = db.get('SELECT * FROM batches WHERE id = ?', +new URL(req.url, 'http://x').searchParams.get('batch'));
    if (!b) throw httpErr(404, '没有这一批');
    pk = db.all('SELECT * FROM packages WHERE batch_id = ? OR (batch_id IS NULL AND canteen_id = ?) ORDER BY id', b.id, b.canteen_id);
    name = `${E.title}_${b.code}`;
  }
  return { _file: { name: `${name}_${today()}.csv`, type: 'text/csv; charset=utf-8', body: D.toCsv(E.cols, pk.map(p => exportRow(p, E.cols))) } };
});

// ---------- 静态页面 ----------
function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, '没有这个页面', { 'Content-Type': 'text/plain; charset=utf-8' });
    send(res, 200, buf, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  });
}
// 页面、脚本、样式：浏览器留一份，每次问一声改过没有，没改回 304、不再下载（晚上跨境带宽窄时差得多）
function serveStatic(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, '没有这个页面', { 'Content-Type': 'text/plain; charset=utf-8' });
    const lm = st.mtime.toUTCString();
    const head = { 'Cache-Control': 'no-cache', 'Last-Modified': lm };
    if (req.headers['if-modified-since'] === lm) return send(res, 304, '', head);
    fs.readFile(file, (e, buf) => e ? send(res, 404, '') : send(res, 200, buf, { ...head, 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }));
  });
}
function page(urlPath) {
  // 根网址给捐赠人：募捐广场（/、/b、/b/）；中心只从 /c/ 进
  if (urlPath === '/c' || urlPath.startsWith('/c/')) return 'center.html';
  if (urlPath === '/' || urlPath === '/b' || /^\/b\/[\w-]*$/.test(urlPath)) return 'donor.html';
  if (/^\/v\/[\w-]+$/.test(urlPath)) return 'volunteer.html';
  if (urlPath === '/try' || urlPath === '/mine') return 'donor.html';
  return null;
}

const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(G.SECURITY_HEADERS)) res.setHeader(k, v);
  try {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    if (p.startsWith('/api/')) {
      const r = routes.find(r => r.method === req.method && r.re.test(p));
      if (!r) throw httpErr(404, '没有这个接口');
      const body = req.method === 'POST' ? await readBody(req) : {};
      const out = await r.fn(req, p.match(r.re).groups || {}, body);
      if (out && out._file) {
        return send(res, 200, out._file.body, { 'Content-Type': out._file.type, 'Content-Disposition': `attachment; filename="export.csv"; filename*=UTF-8''${encodeURIComponent(out._file.name)}` });
      }
      const cookie = out && out._cookie;
      if (cookie) delete out._cookie;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (cookie) res.setHeader('Set-Cookie', cookie);
      return send(res, 200, JSON.stringify(out));
    }
    if (p.startsWith('/photo/')) {
      const ph = db.get('SELECT * FROM photos WHERE id = ?', +p.slice(7));
      if (!ph || !canSeePhoto(req, ph)) return send(res, 404, '没有这张照片');
      return serveFile(res, path.join(DATA_DIR, 'photos', ph.file));
    }
    if (p.startsWith('/static/')) {
      const f = path.normalize(path.join(PUB, p.slice(8)));
      if (!f.startsWith(PUB + path.sep)) return send(res, 404, '');
      return serveStatic(req, res, f);
    }
    // 使用说明、Pitch、测试记录的网页版：页面在 docs/site/（tools/build-docs.js 生成），配图在 docs/img/；别的文件不给
    if (p.startsWith('/docs/')) {
      const rel = p.slice(6) || 'pitch.html';
      const img = /\.(jpg|png)$/.test(rel);
      const base = img ? path.join(DOCS, 'img') : path.join(DOCS, 'site');
      const f = path.normalize(img ? path.join(DOCS, rel) : path.join(base, rel));
      if (!/\.(html|jpg|png)$/.test(rel) || !f.startsWith(base + path.sep)) return send(res, 404, '没有这个页面', { 'Content-Type': 'text/plain; charset=utf-8' });
      return serveStatic(req, res, f);
    }
    if (p === '/healthz') return json(res, 200, { ok: true });
    if (p === '/robots.txt') return send(res, 200, G.ROBOTS, { 'Content-Type': 'text/plain; charset=utf-8' });
    if (p === '/favicon.ico') return send(res, 204, '');
    const pg = page(p);
    if (pg) return serveStatic(req, res, path.join(PUB, pg));
    send(res, 404, '没有这个页面', { 'Content-Type': 'text/plain; charset=utf-8' });
  } catch (e) {
    if (!e.status) console.error(e);
    json(res, e.status || 500, { error: e.status ? e.message : '服务器出错了', ...(e.status && e.extra) });
  }
});
server.listen(PORT, HOST, () => console.log(`canteen-demo listening on http://${HOST}:${PORT}  data=${DATA_DIR}  recognizer=${vision.configured() ? 'WorkBuddy ' + vision.model() : 'off'}  limits=${JSON.stringify(G.limits())}`));
module.exports = server;

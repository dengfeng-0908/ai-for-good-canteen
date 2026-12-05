// 冒烟测试：起一个临时服务（临时数据目录），经接口把 PRD 第 11 节 6 步走一遍，再查隐私、硬规矩、公网保护和中心的改、认领、清除。
// 看图接的是本机一个假的 WorkBuddy 网关（同样的 SSE 流式格式），不花积分；可以切成出错、超时。
// 运行：cd app && npm run smoke
// 包裹信息是照 samples/ 里的示意图写的，不读 truth.json。
'use strict';
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const G = require('./lib/guard');

const PORT = 3199, PORT_B = 3198, WB_PORT = 3197;
const BASE_A = `http://127.0.0.1:${PORT}`;
let BASE = BASE_A;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-smoke-'));
const dataDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-smoke-b-'));
// 1×1 的 JPEG，当作「压缩过的截图 / 照片」。假网关不看图的内容
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}${extra ? '  ' + extra : ''}`); }
}
let cookie = '';
// ip：经 X-Forwarded-For 冒充不同的客户端（测试连的是 127.0.0.1，服务会信这个头）
async function call(method, url, body, { token, expect = 200, ip } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (token) headers['X-Token'] = token;
  if (ip) headers['X-Forwarded-For'] = ip;
  const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const text = await res.text();
  if (res.status !== expect) throw new Error(`${method} ${url} 期望 ${expect} 实得 ${res.status}: ${text.slice(0, 200)}`);
  return { status: res.status, text, json: text ? JSON.parse(text) : null };
}
const post = (u, b, o) => call('POST', u, b, o);
const get = (u, o) => call('GET', u, null, o);

// 照 samples/ 示意图写的包裹
const S05 = [
  { courier: '韵达快递', waybill: '4320587963421', pickup_code: '12-4-3315', pickup_place: '柳溪村便民驿站', arrival_text: '昨天 16:23' },
  { courier: '申通快递', waybill: '772039584716205', pickup_code: '8-2-1093', pickup_place: '某某镇快递超市', arrival_text: '今天 14:09' },
];
const S05_ITEMS = [
  { name: '压榨一级花生油', qty: '2', unit: '桶', spec: '5L', pkg: 0 }, // 捐赠人在卡片上改了一个字段：单位补成「桶」
  { name: '东北大米', qty: '1', unit: null, spec: '10kg', pkg: 1 },
  { name: '农家土鸡蛋', qty: '1', unit: null, spec: '30枚装', pkg: 1 },
];
const S06 = [
  { courier: '申通快递', waybill: '尾号6372', pickup_code: '12-4-5021', pickup_place: '石桥村韵达快递超市', arrival_text: '12月4日 10:21' },
  { courier: '申通快递', waybill: '尾号1945', pickup_code: '12-4-5088', pickup_place: '石桥村韵达快递超市', arrival_text: '12月4日 16:47' },
];
const S07 = [
  { courier: '中通快递', waybill: null, pickup_code: '802371', pickup_place: '柳溪村村委会智能柜 3 号柜', arrival_text: '12月3日 18:05' },
  { courier: '极兔速递', waybill: '尾号4417', pickup_code: null, pickup_place: '桃源村代收点（村口小卖部）', arrival_text: '12月4日 09:40' },
];
// s04 物流详情（12-02 到站暂存）：保证不管哪天跑，都有一件到站满 3 天
const S04 = [{ courier: '中通快递', waybill: '78512063984417', pickup_code: null, pickup_place: '石桥村小卖部快递点', arrival_text: '12-02 11:08' }];
const ALL_CODES = [...S05, ...S06, ...S07, ...S04].map(p => p.pickup_code).filter(Boolean);
const FULL_WAYBILLS = ['4320587963421', '772039584716205', '78512063984417', 'JD0158729436017'];
const VOL_PHONE = '13800000000';
const DONOR_TAIL = '5678';

// ---------- 假的 WorkBuddy 网关 ----------
// 照真网关的样子：POST /.cloud/llm/chat/completions，要 x-wb-webapp-access-key，SSE 一块块回，最后一块带 usage.credit
let wbMode = 'ok'; let wbCalls = 0;
const WB_SHOT = { 包裹: S05.map(p => ({ 快递公司: p.courier, 运单号: p.waybill, 取件码: p.pickup_code, 取件地点: p.pickup_place, 时间: p.arrival_text })),
  物品: [{ 品名: '压榨一级花生油', 数量: '2', 单位: null, 规格: '5L', 包裹序号: null }], 不确定: ['包裹2.取件码'], 看不清: [] };
const WB_PLEDGE = { 认捐: [{ 捐赠人: '小鹿', 品名: '菜籽油', 数量: 2, 单位: '桶' }, { 捐赠人: '阿May', 品名: '大米', 数量: 2, 单位: '袋' }], 不确定: [], 看不清: [] };
const wb = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    wbCalls++;
    if (req.url !== '/.cloud/llm/chat/completions' || req.headers['x-wb-webapp-access-key'] !== 'fake-key') { res.writeHead(401); return res.end('{}'); }
    if (wbMode === 'error') { res.writeHead(500, { 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"boom"}}'); }
    if (wbMode === 'slow') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': waiting\n\n'); setTimeout(() => res.destroy(), 4000); return; }
    const j = JSON.parse(body);
    const text = '```json\n' + JSON.stringify(j.messages[0].content.includes('认捐') ? WB_PLEDGE : WB_SHOT) + '\n```';
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    for (let i = 0; i < text.length; i += 37) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text.slice(i, i + 37) } }], usage: null })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '' }, finish_reason: 'stop' }], usage: { credit: 0.05 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});

function startServer(port, dir, extra) {
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir, CENTER_PASSWORD: 'smoke-pass', DATA_SECRET: 'smoke-secret', PUBLIC_BASE_URL: `http://127.0.0.1:${port}`,
    WB_ENDPOINT: `http://127.0.0.1:${WB_PORT}`, WB_PUBLISHABLE_KEY: 'fake-key', WB_MODEL: 'glm-5.3-flash', ...extra };
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.log = ''; srv.stdout.on('data', d => { srv.log += d; }); srv.stderr.on('data', d => { srv.log += d; });
  return srv;
}
// 端口上已经有服务（比如上次跑到一半被掐掉留下的）就别跑，免得连到旧服务上
async function portFree(port) {
  try { await fetch(`http://127.0.0.1:${port}/healthz`); } catch { return; }
  throw new Error(`端口 ${port} 上已经有服务在跑，先停掉它（ss -ltnp 'sport = :${port}'）`);
}
async function waitUp(base) {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/healthz')).ok) return; } catch { /* 还没起来 */ } await new Promise(r => setTimeout(r, 100)); }
  throw new Error(base + ' 没起来');
}
async function uploadPublic(slug, ip, expect = 200, image = JPEG) { return post(`/api/pub/batch/${slug}/photo`, { image }, { ip, expect }); }

function privacyCheck(label, text) {
  const codes = ALL_CODES.filter(c => text.includes(c));
  check(`${label}：没有取件码`, !codes.length, codes.join(','));
  const wb = FULL_WAYBILLS.filter(w => text.includes(w));
  check(`${label}：没有完整运单号`, !wb.length, wb.join(','));
  check(`${label}：没有手机号`, !text.includes(VOL_PHONE) && !/1\d{10}/.test(text));
  check(`${label}：没有捐赠人手机尾号`, !text.includes(DONOR_TAIL));
}

async function main() {
  for (const port of [PORT, PORT_B, WB_PORT]) await portFree(port);
  await new Promise(r => wb.listen(WB_PORT, '127.0.0.1', r));
  // 服务 A：走主流程。限额调小，方便验证到了上限会拦
  const srv = startServer(PORT, dataDir, { VISION_TIMEOUT_MS: '1500', RECOG_PER_IP_HOUR: '3', UPLOAD_PER_IP_HOUR: '3', PHOTO_MAX_KB: '64', LOGIN_MAX_FAILS: '3', LOGIN_LOCK_MIN: '15' });
  let srvB = null;
  try {
    await waitUp(BASE_A);

    console.log('第 1 步：中心建一批「柳溪1201」，导入接龙');
    await get('/api/center/overview', { expect: 401 });
    await post('/api/center/login', { password: 'wrong' }, { expect: 401 });
    await post('/api/center/login', { password: 'smoke-pass' });
    const canteen = (await get('/api/center/canteens')).json[0];
    const vol = (await post('/api/center/volunteers', { canteenId: canteen.id, name: '王老师（示意）', phone: VOL_PHONE })).json;
    const volToken = vol.link.split('/v/')[1];
    const nb = (await post('/api/center/batches', { canteenId: canteen.id, collectDate: '2026-12-01', beneficiaries: '36', demand: [{ name: '油', qty: 5, unit: '桶' }, { name: '米', qty: 200, unit: '斤' }, { name: '鸡蛋', qty: 300, unit: '枚' }] })).json;
    check('编号是「柳溪1201」', nb.code === '柳溪1201', nb.code);
    const slug = nb.link.split('/b/')[1];
    const sheet = fs.readFileSync(path.join(__dirname, 'public/demo/s13_sheet.tsv'), 'utf8');
    const pv = (await post(`/api/center/batch/${nb.id}/import/preview`, { text: sheet })).json;
    check('表格按表头读出 1 组 8 行', pv.kind === 'table' && pv.groups.length === 1 && pv.groups[0].rows.length === 8);
    check('「寄送地址和收件人」那一列没有导入', !JSON.stringify(pv).includes('138****0000'));
    await post(`/api/center/batch/${nb.id}/import/commit`, { source: 'table', rows: pv.groups[0].rows, removeIds: [] });
    const pv2 = (await post(`/api/center/batch/${nb.id}/import/preview`, { text: sheet })).json;
    check('再粘一次，认出已经导入过的行', pv2.groups[0].rows.every(r => r.change === '已导入'));
    const chat = fs.readFileSync(path.join(__dirname, 'public/demo/s14_chat.txt'), 'utf8');
    const cp = (await post(`/api/center/batch/${nb.id}/import/preview`, { text: chat })).json;
    check('群里文字交 WorkBuddy 读成 2 条认捐，带积分', cp.kind === 'chat' && cp.rows.length === 2 && cp.rows[0].donor === '小鹿' && cp.rows[1].unit === '袋' && cp.credits === 0.05, JSON.stringify(cp).slice(0, 200));
    await post(`/api/center/batch/${nb.id}/import/commit`, { source: 'chat', rows: [
      { donor: '小鹿', item: '菜籽油', qty_raw: '两桶', qty: 2, unit: '桶', change: '新增' },
      { donor: '阿May', item: '大米', qty_raw: '2 袋', qty: 2, unit: '袋', change: '新增' }] });
    let bd = (await get(`/api/center/batch/${nb.id}`)).json;
    const L = n => bd.summary.lines.find(l => l.name === n);
    check('鸡蛋认捐 350 枚，超出需求 50', L('鸡蛋').pledged === 350 && L('鸡蛋').over === 50, JSON.stringify(L('鸡蛋')));
    check('油认捐 2 桶，还差 3 桶', L('油').pledged === 2 && L('油').short === 3);
    check('大米 2 袋单列「单位不同，待中心定」', L('米').otherUnits.length === 1 && L('米').pledged === 0);
    check('发布时写了筹物通知草稿', bd.drafts.some(d => d.kind === '筹物通知' && d.text.includes('【柳溪1201】')));

    console.log('第 2 步：捐赠人传 s05 订单截图，改字段，留尾号，确认');
    cookie = '';
    const ph = (await post(`/api/pub/batch/${slug}/photo`, { image: JPEG })).json.photoId;
    const rec = (await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [ph] }, { ip: '192.0.2.1' })).json;
    check('识别 s05：两个包裹、运单号对、拿不准的字段标出来', rec.card.packages.length === 2 && rec.card.packages[1].waybill === S05[1].waybill && rec.card.uncertain.includes('packages.1.pickup_code') && rec.credits === 0.05);
    wbMode = 'error';
    const recErr = await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [ph] }, { ip: '192.0.2.1', expect: 502 });
    check('识别服务出错：提示「识别没成功，请手动填写」', recErr.json.error === '识别没成功，请手动填写');
    wbMode = 'slow';
    const t0 = Date.now();
    const recSlow = await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [ph] }, { ip: '192.0.2.1', expect: 502 });
    check('识别超时（测试里设 1.5 秒）：到点就停，提示「识别没成功，请手动填写」', recSlow.json.error === '识别没成功，请手动填写' && Date.now() - t0 < 3500, `${Date.now() - t0}ms`);
    wbMode = 'ok';
    const reg = (await post(`/api/pub/batch/${slug}/register`, { photoIds: [ph], card: { packages: S05, items: S05_ITEMS }, name: '小鹿', anonymous: false, tail: DONOR_TAIL })).json;
    check('登记出 2 个包裹，都进「待取」', reg.packages.length === 2 && reg.packages.every(p => p.status === '待取'));
    privacyCheck('登记回执接口', JSON.stringify(reg));

    console.log('第 3 步：志愿者看待取件，传 s06、s07 取件短信，点「已取」');
    await get('/api/vol/me', { token: 'bad-token', expect: 401 });
    const smsPh = (await post('/api/vol/photo', { kind: 'sms', image: JPEG }, { token: volToken })).json.photoId;
    const vrec = (await post('/api/vol/recognize', { photoId: smsPh }, { token: volToken })).json;
    check('志愿者传的截图也能识别', vrec.card.packages.length === 2);
    await post('/api/vol/sms', { photoId: smsPh, packages: S06 }, { token: volToken });
    await post('/api/vol/sms', { packages: S07 }, { token: volToken });
    await post('/api/vol/sms', { packages: S04 }, { token: volToken });
    const pu = (await get('/api/vol/pickups', { token: volToken })).json;
    const allPu = pu.groups.flatMap(g => g.items);
    check('待取件按取件点归好', pu.groups.length >= 5 && allPu.length === 7, `${pu.groups.length} 组 ${allPu.length} 件`);
    check('志愿者能看到取件码（大字）', allPu.some(p => p.pickup_code === '12-4-3315'));
    const volText = JSON.stringify(pu);
    check('志愿者接口不返回手机号、尾号', !volText.includes(VOL_PHONE) && !volText.includes(DONOR_TAIL));
    const pA = allPu.find(p => p.waybill === S05[0].waybill); const pB = allPu.find(p => p.waybill === S05[1].waybill);
    await post(`/api/vol/pkg/${pA.id}/picked`, {}, { token: volToken });
    await post(`/api/vol/pkg/${pB.id}/picked`, {}, { token: volToken });
    await post(`/api/vol/pkg/${pA.id}/picked`, {}, { token: volToken, expect: 409 });
    check('已取以后不能再点、状态不能往回走', true);
    const pu2 = (await get('/api/vol/pickups', { token: volToken })).json;
    check('已取的件取件码不再显示', !JSON.stringify(pu2).includes('12-4-3315'));

    console.log('第 4 步：在食堂清点一个包裹，传 s08 面单，填实收，拍物资，食堂确认');
    let trip = (await get('/api/vol/trip', { token: volToken })).json;
    const tA = trip.packages.find(p => p.id === pA.id);
    check('提交前实收是空的（没有预填清点数）', tA && tA.count === null && trip.packages.every(p => p.count === null));
    check('品名按登记带出来，单位、规格也带（给提示，不预选）', tA.items.length === 1 && tA.items[0].name === '压榨一级花生油' && tA.items[0].unit === '桶' && tA.items[0].spec === '5L');
    // 先数后对：清点页只从「待取件」「这趟带来的」两个接口拿数据，提交实收前这两个接口里都不能有登记数、认捐数
    const noQty = list => list.every(p => (p.items || []).every(i => !('qty' in i)) && !('pledge' in p) && !('pledges' in p) && !('candidates' in p));
    check('先数后对：「这趟带来的」接口不含登记数、认捐数', noQty(trip.packages) && !JSON.stringify(trip).includes('"qty"'), JSON.stringify(trip).slice(0, 300));
    check('先数后对：「待取件」接口也不含登记数', noQty((await get('/api/vol/pickups', { token: volToken })).json.groups.flatMap(g => g.items)));
    const jsDir = path.join(__dirname, 'public/js');
    const js = Object.fromEntries(fs.readdirSync(jsDir).map(f => [f, fs.readFileSync(path.join(jsDir, f), 'utf8')]));
    check('先数后对：志愿者页面不显示登记数', !js['volunteer.js'].includes('登记写的数量'));
    const bad = Object.keys(js).filter(f => require('node:child_process').spawnSync(process.execPath, ['--input-type=module', '--check'], { input: js[f] }).status !== 0);
    check('页面脚本都能按 ES module 解析（没有语法错）', !bad.length, bad.join(','));
    const native = Object.keys(js).filter(f => /\b(confirm|prompt|alert)\(/.test(js[f]));
    check('页面里没有浏览器自带的 confirm / prompt / alert 弹窗', !native.length, native.join(','));
    await post(`/api/vol/pkg/${pA.id}/count-start`, {}, { token: volToken });
    const label = (await post('/api/vol/photo', { kind: 'label', image: JPEG, packageId: pA.id }, { token: volToken })).json.photoId;
    const goods = (await post('/api/vol/photo', { kind: 'goods', image: JPEG, packageId: pA.id }, { token: volToken })).json.photoId;
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [], items: [{ name: '压榨一级花生油', qty: 2, unit: '桶' }] }, { token: volToken, expect: 400 });
    check('没拍物资照片不能提交', true);
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: '', unit: '桶' }] }, { token: volToken, expect: 400 });
    check('数量没填不能提交', true);
    const mm = await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: 1, unit: '桶', spec: '5L' }] }, { token: volToken, expect: 400 });
    check('和登记对不上又没选原因，不能提交；告诉页面是第几项要选原因', JSON.stringify(mm.json.needReason) === '[0]', mm.text);
    check('对不上时的提示也不带登记的数', !/2\s*桶|登记.*2/.test(mm.json.error), mm.json.error);
    const cr = (await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, waybillRead: 'JD0158729436017', goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: 1, unit: '桶', spec: '5L', reason: '少了' }] }, { token: volToken })).json;
    check('故意少一桶：记成对不上；s08 面单运单号和包裹对不上', cr.mismatch === true && cr.waybillMatch === 0);
    await post('/api/vol/trip/confirm', { confirmerName: '' }, { token: volToken, expect: 400 });
    const tc = (await post('/api/vol/trip/confirm', { confirmerName: '厨房某某（示意）', dissent: {} }, { token: volToken })).json;
    check('食堂确认收到：1 个包裹', tc.packages === 1);

    console.log('第 5 步：中心三张清单，核对一个包裹，勾照片，出回执草稿');
    await post('/api/center/login', { password: 'smoke-pass' });
    const lists = (await get('/api/center/lists')).json;
    check('没人取 ≥ 1 条（到站满 3 天）', lists.noPickup.length >= 1, lists.noPickup.map(p => `${p.pickup_place} ${p.days}天`).join('；'));
    check('没人取的条目带志愿者电话和提醒草稿', lists.noPickup.every(p => p.volunteer && p.volunteer.phone === VOL_PHONE && p.reminder && !ALL_CODES.some(c => p.reminder.includes(c))));
    check('待认领 ≥ 1 条（s06 没人登记）', lists.unclaimed.some(p => p.waybill === '尾号6372'));
    check('数量对不上 ≥ 1 条', lists.mismatch.some(p => p.id === pA.id));
    const pv3 = (await get(`/api/center/pkg/${pA.id}`)).json;
    check('核对页能看到登记、清点、食堂确认、操作记录', pv3.registration && pv3.count && pv3.trip && pv3.audit.length > 3);
    check('面单照片不在可公开的照片里', pv3.photos.find(x => x.id === label).kind === 'label');
    const ver = (await post(`/api/center/pkg/${pA.id}/verify`, { batchId: nb.id, registrationId: reg.packages && pv3.pkg.registration_id, pledgeId: null, publicPhotoIds: [goods, label], keepMismatch: true, conclusion: '少一桶，在问捐赠人' })).json;
    check('核对过，写了回执草稿', ver.ok && ver.receipt && ver.receipt.includes('实收 1 桶（5L）'), ver.receipt);
    privacyCheck('回执草稿', ver.receipt);
    const drafts = (await get('/api/center/drafts')).json;
    privacyCheck('所有草稿', JSON.stringify(drafts.map(d => d.text)));
    const lists2 = (await get('/api/center/lists')).json;
    check('留着要追的，还在「数量对不上」里', lists2.mismatch.some(p => p.id === pA.id));

    console.log('中心：改字段、认领、清除「有问题」');
    const s06a = lists2.unclaimed.find(p => p.waybill === '尾号6372');
    await post(`/api/center/pkg/${s06a.id}/edit`, { fields: { pickup_place: '石桥村韵达快递超市（东门）' } });
    let pd = (await get(`/api/center/pkg/${s06a.id}`)).json;
    const ed = pd.audit.find(a => a.field === 'pickup_place' && a.how === '中心改');
    check('中心改取件点：进操作记录，有改前和改后', ed && ed.before === '石桥村韵达快递超市' && ed.after === '石桥村韵达快递超市（东门）' && pd.pkg.pickup_place === '石桥村韵达快递超市（东门）');
    const dupEdit = await post(`/api/center/pkg/${s06a.id}/edit`, { fields: { waybill: S05[0].waybill } }, { expect: 409 });
    check('改成别的包裹的运单号：拦住，提示可能是同一个包裹', dupEdit.json.error.includes('同一个包裹'));
    await post(`/api/center/pkg/${pB.id}/edit`, { fields: { pickup_code: '9-9-9999' } }, { expect: 409 });
    check('已取的包裹不能再改取件码', true);
    const pBd = (await get(`/api/center/pkg/${pB.id}`)).json;
    await post(`/api/center/pkg/${pB.id}/edit`, { fields: {}, items: pBd.pkg.items.map(i => (i.name === '东北大米' ? { ...i, qty: '2' } : i)) });
    const pBd2 = (await get(`/api/center/pkg/${pB.id}`)).json;
    const itemAudit = pBd2.audit.find(a => a.field === 'items' && a.how === '中心改');
    check('没清点的包裹能改登记的物品，记下改前改后', pBd2.pkg.items.find(i => i.name === '东北大米').qty === '2' && itemAudit && itemAudit.before.includes('"qty":"1"') && itemAudit.after.includes('"qty":"2"'));
    await post(`/api/center/pkg/${pA.id}/edit`, { fields: {}, items: [{ name: '压榨一级花生油', qty: '3' }] }, { expect: 409 });
    check('清点过的包裹，登记的物品不能再改', true);

    bd = (await get(`/api/center/batch/${nb.id}`)).json;
    const mayRice = bd.pledges.find(p => p.donor_name === '阿May' && p.item === '大米');
    check('认领可选的认捐里有这一批的每一条', pd.pledgeOptions.length === bd.pledges.length && pd.pledgeOptions.some(o => o.id === mayRice.id));
    await post(`/api/center/pkg/${s06a.id}/claim`, {}, { expect: 400 });
    await post(`/api/center/pkg/${s06a.id}/claim`, { pledgeId: mayRice.id });
    pd = (await get(`/api/center/pkg/${s06a.id}`)).json;
    check('还没清点的「待认领」包裹认领到一条认捐上', pd.pkg.status === '待取' && pd.pkg.pledge_id === mayRice.id && !pd.pkg.flags.includes('待认领'));
    check('认领进操作记录', pd.audit.some(a => a.field === 'pledge_id' && a.after === String(mayRice.id) && a.how === '中心认领') && pd.audit.some(a => a.field === '标记:待认领' && a.after === '无'));
    const lists3 = (await get('/api/center/lists')).json;
    check('认领后离开「待认领」清单', !lists3.unclaimed.some(p => p.id === s06a.id));
    await post(`/api/center/pkg/${s06a.id}/claim`, { pledgeId: mayRice.id }, { expect: 409 });
    check('不在「待认领」里的包裹不能再认领', true);

    const s07a = allPu.find(p => p.pickup_code === '802371');
    await post(`/api/vol/pkg/${s07a.id}/notfound`, { note: '柜子打不开' }, { token: volToken });
    check('志愿者报「没找到」，进「有问题」', (await get('/api/center/lists')).json.mismatch.some(p => p.id === s07a.id));
    await post(`/api/center/pkg/${s07a.id}/clear-problem`, { reason: '' }, { expect: 400 });
    check('清除「有问题」不写原因不行', true);
    await post(`/api/center/pkg/${s07a.id}/clear-problem`, { reason: '驿站重新开柜，找到了' });
    pd = (await get(`/api/center/pkg/${s07a.id}`)).json;
    check('清除「有问题」：标记没了，原因进操作记录', !pd.pkg.flags.includes('有问题') && pd.audit.some(a => a.field === '清除「有问题」的原因' && a.after === '驿站重新开柜，找到了' && a.before.includes('柜子打不开')));
    check('清除后离开「有问题」清单', !(await get('/api/center/lists')).json.mismatch.some(p => p.id === s07a.id));

    console.log('第 6 步：公开进度页；输入手机尾号找回第 2 步的包裹');
    cookie = '';
    const pub = await get(`/api/pub/batch/${slug}`);
    privacyCheck('公开进度页接口', pub.text);
    const pubA = pub.json.packages.find(p => p.id === pA.id);
    check('公开页能看到尾号、走到哪一步、核对过的清点数', pubA && pubA.tail === '3421' && pubA.status === '核对过' && pubA.counted[0].qty === 1);
    check('公开页称呼显示「小鹿」，没核对的包裹不显示清点数', pubA.who === '小鹿' && pub.json.packages.filter(p => p.status !== '核对过').every(p => !('counted' in p)));
    check('公开页「到了」只算核对过的：油 1 桶', pub.json.demand.find(d => d.name === '油').arrived === 1);
    check('公开页的认捐只给合计，不给捐赠人名称（认领到阿May认捐的包裹也不露）', !pub.text.includes('阿May') && !pub.text.includes('大橙子') && pub.json.packages.some(p => p.id === s06a.id));
    const pubPhoto = pubA.photos[0];
    check('勾了的物资照片上了公开页，面单照片没有', pubA.photos.length === 1 && pubPhoto === `/photo/${goods}`);
    check('公开照片不登录能打开', (await fetch(BASE + pubPhoto)).status === 200);
    check('面单照片不登录打不开', (await fetch(`${BASE}/photo/${label}`)).status === 404);
    check('没核对的包裹的物资照片不登录打不开', (await fetch(`${BASE}/photo/${ph}`)).status === 404);
    const rc = await post(`/api/pub/batch/${slug}/recover`, { tail: DONOR_TAIL });
    privacyCheck('找回接口', rc.text);
    check('尾号找回第 2 步的 2 个包裹，核对过的带回执', rc.json.packages.length === 2 && rc.json.packages.some(p => p.receipt && p.receipt.startsWith('您为柳溪1201')));
    const wrong = (await post(`/api/pub/batch/${slug}/recover`, { tail: '0000' })).json;
    check('别的尾号找不到', wrong.packages.length === 0);
    const mine = await post(`/api/pub/batch/${slug}/mine`, { tokens: [reg.donorToken] });
    check('同一部手机再打开，自己的包裹带回执', mine.json.packages.length === 2);
    privacyCheck('「我的包裹」接口', mine.text);
    const page = await fetch(`${BASE}/b/${slug}`);
    check('批次页面能打开', page.status === 200 && (await page.text()).includes('示意'));

    console.log('公网保护');
    check('取客户端 IP：本机来的请求信 X-Forwarded-For 的最后一段', G.clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.5' } }) === '203.0.113.5');
    check('取客户端 IP：不是本机来的，不信 X-Forwarded-For', G.clientIp({ socket: { remoteAddress: '198.51.100.77' }, headers: { 'x-forwarded-for': '203.0.113.5' } }) === '198.51.100.77');
    check('取客户端 IP：本机来的、没有这个头，就是 127.0.0.1', G.clientIp({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }) === '::ffff:127.0.0.1');
    const robots = await fetch(BASE + '/robots.txt');
    check('robots.txt 全部禁止', robots.status === 200 && /User-agent: \*\s+Disallow: \/\s*$/.test(await robots.text()));
    for (const u of ['/healthz', `/b/${slug}`, `/api/pub/batch/${slug}`, '/static/js/api.js', '/no-such-page', pubPhoto, '/robots.txt']) {
      const r = await fetch(BASE + u); const hd = k => r.headers.get(k) || '';
      check(`${u} 带 noindex、禁止被 iframe 嵌、nosniff`, hd('x-robots-tag').includes('noindex') && hd('x-frame-options') === 'DENY' && hd('content-security-policy').includes("frame-ancestors 'none'") && hd('x-content-type-options') === 'nosniff');
    }
    // 中心登录：同一 IP 连续错 3 次（测试里设的）就锁，锁着时密码对了也不放；别的 IP 不受影响
    cookie = '';
    await post('/api/center/login', { password: 'x1' }, { ip: '203.0.113.7', expect: 401 });
    await post('/api/center/login', { password: 'x2' }, { ip: '203.0.113.7', expect: 401 });
    const lk = await post('/api/center/login', { password: 'x3' }, { ip: '203.0.113.7', expect: 429 });
    check('中心密码连续输错 3 次，锁住', lk.json.error.includes('分钟后再试'));
    await post('/api/center/login', { password: 'smoke-pass' }, { ip: '203.0.113.7', expect: 429 });
    check('锁着的时候，密码对了也进不去', true);
    await post('/api/center/login', { password: 'smoke-pass' }, { ip: '203.0.113.8' });
    check('别的 IP 照常登录', true);
    cookie = '';
    await post('/api/center/login', { password: 'y' }, { ip: '203.0.113.9', expect: 401 });
    await post('/api/center/login', { password: 'y' }, { ip: '203.0.113.9', expect: 401 });
    await post('/api/center/login', { password: 'smoke-pass' }, { ip: '203.0.113.9' });
    cookie = '';
    await post('/api/center/login', { password: 'y' }, { ip: '203.0.113.9', expect: 401 });
    check('登录成功后输错次数清零', true);
    cookie = '';
    // 上传
    const PNG = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]).toString('base64');
    const TXT = 'data:image/jpeg;base64,' + Buffer.from('<html>' + 'x'.repeat(300) + '</html>').toString('base64');
    check('文件头不是 JPEG（PNG 冒充）：拒收', (await uploadPublic(slug, '198.51.100.1', 400, PNG)).json.error === '不是 JPEG 照片');
    check('文件头不是 JPEG（网页冒充）：拒收', (await uploadPublic(slug, '198.51.100.1', 400, TXT)).json.error === '不是 JPEG 照片');
    const big = 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(70 * 1024)]).toString('base64');
    check('单张超过上限（测试里设 64KB）：拒收', (await uploadPublic(slug, '198.51.100.2', 413, big)).status === 413);
    const huge = 'data:image/jpeg;base64,' + Buffer.alloc(300 * 1024).toString('base64');
    check('请求体太大：读到上限就断开', (await uploadPublic(slug, '198.51.100.2', 413, huge)).status === 413);
    for (let i = 0; i < 3; i++) await uploadPublic(slug, '198.51.100.3');
    const upLim = await uploadPublic(slug, '198.51.100.3', 429);
    check('同一 IP 每小时传照片到上限（测试里设 3 张）：拦住', upLim.json.error.includes('太多'));
    await uploadPublic(slug, '198.51.100.4');
    check('别的 IP 照常能传', true);
    for (let i = 0; i < 4; i++) await post('/api/vol/photo', { kind: 'goods', image: JPEG }, { token: volToken, ip: '198.51.100.3' });
    check('志愿者的上传额度单独算，比捐赠人宽', true);
    // 识别：同一 IP 每小时上限
    const rp = (await uploadPublic(slug, '198.51.100.5')).json.photoId;
    for (let i = 0; i < 3; i++) await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [rp] }, { ip: '198.51.100.6' });
    const rLim = await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [rp] }, { ip: '198.51.100.6', expect: 429 });
    check('同一 IP 每小时识别到上限（测试里设 3 次）：拦住，提示手动填写', rLim.json.error.includes('请手动填写'));
    await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [rp] }, { ip: '198.51.100.7' });
    check('别的 IP 照常能识别', true);
    for (let i = 0; i < 4; i++) await post('/api/vol/recognize', { photoId: smsPh }, { token: volToken, ip: '198.51.100.6' });
    check('志愿者的识别额度单独算，比捐赠人宽', true);
    await post('/api/center/login', { password: 'smoke-pass' }, { ip: '203.0.113.50' });
    const ov = (await get('/api/center/overview')).json;
    const u = ov.usage.today;
    check('中心总览：今天识别了几次、扣了多少积分（失败的也算次数）', u.count === wbCalls && u.count - u.ok === 2 && u.credits === Math.round((u.ok * 0.05) * 100) / 100, JSON.stringify(u) + ` wbCalls=${wbCalls}`);
    check('中心总览：数据目录占用和上限', ov.usage.diskMb >= 0 && ov.usage.diskMaxMb === 1024);

    // 服务 B：每天上限、存储上限
    console.log('公网保护：全站每天的识别上限、存储上限（另起一个服务）');
    BASE = `http://127.0.0.1:${PORT_B}`; cookie = '';
    srvB = startServer(PORT_B, dataDirB, { RECOG_PER_DAY: '3', RECOG_PUBLIC_PER_DAY: '2', DATA_MAX_MB: '0.01' });
    await waitUp(BASE);
    await post('/api/center/login', { password: 'smoke-pass' });
    const cB = (await get('/api/center/canteens')).json[0];
    const volB = (await post('/api/center/volunteers', { canteenId: cB.id, name: '示意', phone: '' })).json.link.split('/v/')[1];
    const nbB = (await post('/api/center/batches', { canteenId: cB.id, collectDate: '2026-12-01', demand: [{ name: '油', qty: 5, unit: '桶' }] })).json;
    const slugB = nbB.link.split('/b/')[1];
    cookie = '';
    const full = await uploadPublic(slugB, '198.51.100.30', 507);
    check('数据目录到了上限：拒收照片，提示存储满了', full.json.error.includes('存储空间满了'));
    await post('/api/vol/photo', { kind: 'goods', image: JPEG }, { token: volB, expect: 507 });
    check('志愿者传照片也拦', true);
    await post(`/api/pub/batch/${slugB}/recognize`, { photoIds: [], text: '韵达 4320587963421' }, { ip: '198.51.100.31' });
    await post(`/api/pub/batch/${slugB}/recognize`, { photoIds: [], text: '韵达 4320587963421' }, { ip: '198.51.100.32' });
    const dLim = await post(`/api/pub/batch/${slugB}/recognize`, { photoIds: [], text: '韵达' }, { ip: '198.51.100.33', expect: 429 });
    check('捐赠人全站每天识别到上限（测试里设 2 次）：关掉，提示手动填写', dLim.json.error === '今天的识别次数用完了，请手动填写');
    check('到了上限，批次页告诉前端识别关了', (await get(`/api/pub/batch/${slugB}`)).json.recognizer === false);
    check('中心、志愿者还有单独的余量', (await get('/api/vol/me', { token: volB })).json.recognizer === true);
    await post('/api/center/login', { password: 'smoke-pass' });
    const imp = (await post(`/api/center/batch/${nbB.id}/import/preview`, { text: '小鹿：我出两桶油' })).json;
    check('中心用掉最后一次', imp.rows.length === 2 && !imp.error);
    const imp2 = (await post(`/api/center/batch/${nbB.id}/import/preview`, { text: '小鹿：我出两桶油' })).json;
    check('全站每天上限（测试里设 3 次）到了：中心导入群聊也改成手动填写', imp2.error === '今天的识别次数用完了，请手动填写' && imp2.rows.length === 0);
    const meB = (await get('/api/center/me')).json;
    check('中心页提示今天的识别次数用完了', meB.recognizer === false && meB.recognizerNote.includes('用完了'));
    const ovB = (await get('/api/center/overview')).json.usage;
    check('中心总览：今天 3 次、0.15 积分；存储占用超过上限', ovB.today.count === 3 && ovB.today.credits === 0.15 && ovB.diskMb >= ovB.diskMaxMb, JSON.stringify(ovB));
    cookie = '';
    const regB = (await post(`/api/pub/batch/${slugB}/register`, { photoIds: [], card: { packages: [S05[0]], items: [] }, name: '示意', tail: '' })).json;
    check('识别关了、照片传不上，手动填写照样能登记', regB.packages.length === 1);
    BASE = BASE_A;

    console.log('其他硬规矩');
    const { DatabaseSync } = require('node:sqlite');
    const raw = new DatabaseSync(path.join(dataDir, 'canteen.db'));
    let blocked = false; try { raw.exec('UPDATE audit SET after = 1'); } catch { blocked = true; }
    check('操作记录不能改', blocked);
    blocked = false; try { raw.exec('DELETE FROM audit'); } catch { blocked = true; }
    check('操作记录不能删', blocked);
    const phoneRow = raw.prepare(`SELECT phone_enc FROM people WHERE role='volunteer'`).get();
    check('志愿者手机号加密存', phoneRow.phone_enc && !phoneRow.phone_enc.includes(VOL_PHONE));
    const tailRow = raw.prepare('SELECT tail_enc, tail_hmac FROM registrations').get();
    check('捐赠人尾号加密存', tailRow.tail_enc && !tailRow.tail_enc.includes(DONOR_TAIL) && !tailRow.tail_hmac.includes(DONOR_TAIL));
    raw.close();
  } catch (e) {
    fail++; console.log('  ✗ 出错：' + e.message);
    if (srv.log) console.log('--- 服务日志 ---\n' + srv.log.slice(-2000));
    if (srvB && srvB.log) console.log('--- 服务 B 日志 ---\n' + srvB.log.slice(-2000));
  } finally {
    srv.kill(); if (srvB) srvB.kill();
    wb.closeAllConnections(); wb.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
    fs.rmSync(dataDirB, { recursive: true, force: true });
  }
  console.log(`\n${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('✗ ' + e.message); fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(dataDirB, { recursive: true, force: true }); process.exit(1); });

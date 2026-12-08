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
const D = require('./lib/domain');

const PORT = 3199, PORT_B = 3198, WB_PORT = 3197, PORT_C = 3196;
const BASE_A = `http://127.0.0.1:${PORT}`;
let BASE = BASE_A;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-smoke-'));
const dataDirB = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-smoke-b-'));
const dataDirC = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-smoke-c-'));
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
let wbMode = 'ok'; let wbCalls = 0; let wbLastBody = '';
const WB_SHOT = { 包裹: S05.map(p => ({ 快递公司: p.courier, 运单号: p.waybill, 取件码: p.pickup_code, 取件地点: p.pickup_place, 时间: p.arrival_text })),
  // 单位写成字符串 "null"：真模型偶尔这样回（12-08 回归评测第 2 轮 s16），页面上不能显示成「null」
  物品: [{ 品名: '压榨一级花生油', 数量: '2', 单位: 'null', 规格: '5L', 包裹序号: null }], 不确定: ['包裹2.取件码'], 看不清: [] };
const WB_PLEDGE = { 认捐: [{ 捐赠人: '小鹿', 品名: '菜籽油', 数量: 2, 单位: '桶' }, { 捐赠人: '阿May', 品名: '大米', 数量: 2, 单位: '袋' }], 不确定: [], 看不清: [] };
const wb = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => {
    wbCalls++; wbLastBody = body;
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

// allow：批次公开的收件电话（中心填的、公开在批次页和筹物通知里），先去掉再查，别的手机号一个都不能有
function privacyCheck(label, text, allow = []) {
  for (const a of allow) text = text.split(a).join('');
  const codes = ALL_CODES.filter(c => text.includes(c));
  check(`${label}：没有取件码`, !codes.length, codes.join(','));
  const wb = FULL_WAYBILLS.filter(w => text.includes(w));
  check(`${label}：没有完整运单号`, !wb.length, wb.join(','));
  check(`${label}：没有手机号`, !text.includes(VOL_PHONE) && !/1\d{10}/.test(text));
  check(`${label}：没有捐赠人手机尾号`, !text.includes(DONOR_TAIL));
}

async function main() {
  for (const port of [PORT, PORT_B, WB_PORT, PORT_C]) await portFree(port);
  await new Promise(r => wb.listen(WB_PORT, '127.0.0.1', r));
  // 服务 A：走主流程。限额调小，方便验证到了上限会拦
  const srv = startServer(PORT, dataDir, { DEMO_TRY: '1', VISION_TIMEOUT_MS: '1500', RECOG_PER_IP_HOUR: '3', UPLOAD_PER_IP_HOUR: '3', PHOTO_MAX_KB: '64', LOGIN_MAX_FAILS: '3', LOGIN_LOCK_MIN: '15', PLEDGE_PER_IP_HOUR: '4' });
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
    const cp = (await post(`/api/center/batch/${nb.id}/import/preview`, { text: chat + '\n小鹿：有事打我 13912345678' })).json;
    check('群里文字发给模型前遮掉手机号', !wbLastBody.includes('13912345678') && wbLastBody.includes('[手机号]'));
    const { maskText } = require('./lib/vision');
    const masked = ['13912345678', '139 1234 5678', '139-1234-5678', '+86 139 1234 5678', '330102199001011234', '330102 19900101 123X'].map(maskText);
    const kept = ['韵达 4320587963421', '申通 772039584716205', '7720 1391 2345 678', '订单号 230512345678901234', '取件码 12-4-3315', '0571-87654321'];
    check('遮手机号、身份证号：带空格、横线、+86 的也遮；运单号、取件码、18 位订单号、座机不误遮', masked.every(x => /^\[(手机号|身份证号)\]$/.test(x)) && kept.every(x => maskText(x) === x), JSON.stringify(masked));
    check('群里文字交 WorkBuddy 读成 2 条认捐，带积分', cp.kind === 'chat' && cp.rows.length === 2 && cp.rows[0].donor === '小鹿' && cp.rows[1].unit === '袋' && cp.credits === 0.05, JSON.stringify(cp).slice(0, 200));
    await post(`/api/center/batch/${nb.id}/import/commit`, { source: 'chat', rows: [
      { donor: '小鹿', item: '菜籽油', qty_raw: '两桶', qty: 2, unit: '桶', change: '新增' },
      { donor: '阿May', item: '大米', qty_raw: '2 袋', qty: 2, unit: '袋', change: '新增' }] });
    let bd = (await get(`/api/center/batch/${nb.id}`)).json;
    const L = n => bd.summary.lines.find(l => l.name === n);
    check('鸡蛋认捐 350 枚，超出需求 50', L('鸡蛋').pledged === 350 && L('鸡蛋').over === 50, JSON.stringify(L('鸡蛋')));
    check('油认捐 2 桶，还差 3 桶', L('油').pledged === 2 && L('油').short === 3);
    check('大米 2 袋单列「单位不同，待中心定」', L('米').otherUnits.length === 1 && L('米').pledged === 0);
    check('大米 2 袋没写每袋多少斤：不给换算建议', !L('米').otherUnits[0].suggest);
    const dm = [{ name: '油' }, { name: '酱油' }, { name: '米' }, { name: '鸡蛋' }];
    check('品名对需求：「油」对上油不对上酱油，花生油归油，大米归米，蛋归鸡蛋', D.matchDemand('油', dm) === 0 && D.matchDemand('酱油', dm) === 1 && D.matchDemand('花生油', dm) === 0 && D.matchDemand('大米', dm) === 2 && D.matchDemand('蛋', dm) === 3);
    check('发布时写了筹物通知草稿', bd.drafts.some(d => d.kind === '筹物通知' && d.text.includes('【柳溪1201】')));
    check('第一批的收件信息默认用这家食堂志愿者的称呼、电话和食堂地址', bd.batch.recv_name === '王老师（示意）' && bd.batch.recv_phone === VOL_PHONE && bd.batch.recv_address === canteen.address, JSON.stringify([bd.batch.recv_name, bd.batch.recv_phone, bd.batch.recv_address]));
    check('筹物通知带上收件信息（一行）', bd.drafts.some(d => d.kind === '筹物通知' && d.text.includes(`寄到：王老师（示意） ${VOL_PHONE} ${canteen.address}`)));

    console.log('第 2 步：捐赠人传 s05 订单截图，改字段，留尾号，确认');
    cookie = '';
    const ph = (await post(`/api/pub/batch/${slug}/photo`, { image: JPEG })).json.photoId;
    const rec = (await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [ph] }, { ip: '192.0.2.1' })).json;
    check('识别 s05：两个包裹、运单号对、拿不准的字段标出来', rec.card.packages.length === 2 && rec.card.packages[1].waybill === S05[1].waybill && rec.card.uncertain.includes('packages.1.pickup_code') && rec.credits === 0.05);
    check('模型把没写的单位回成字符串 "null"：当成没读到，不显示「null」', rec.card.items[0].unit === null, JSON.stringify(rec.card.items[0]));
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
    const noFx = ['donor', 'volunteer', 'center'].filter(f => !fs.readFileSync(path.join(__dirname, `public/${f}.html`), 'utf8').includes('src="/static/js/fx.js"'));
    check('三个页面都引入了特效层 fx.js', !noFx.length, noFx.join(','));
    const darkable = ['donor', 'volunteer', 'center'].filter(f => !fs.readFileSync(path.join(__dirname, `public/${f}.html`), 'utf8').includes('<meta name="color-scheme" content="light">'));
    check('三个页面都声明只用浅色（微信深色模式不把白卡反色）', !darkable.length, darkable.join(','));
    const online = ['fx.js', 'icons.js'].filter(f => /https?:\/\//.test(js[f] || 'http://缺文件'));
    check('fx.js、icons.js 里没有 http:// 或 https://（不联网加载）', !online.length, online.join(','));
    const st1 = await fetch(`${BASE}/static/js/ui.js`); const lm = st1.headers.get('last-modified');
    const st2 = await fetch(`${BASE}/static/js/ui.js`, { headers: { 'If-Modified-Since': lm } });
    check('脚本没改过：浏览器再问时回 304，不重新下载', st1.status === 200 && lm && st2.status === 304 && (await st2.text()) === '', `${st1.status} ${lm} ${st2.status}`);
    const noLogin = await fetch(`${BASE}/api/center/lists`);
    check('中心接口没登录回 401（页面靠它转去登录）', noLogin.status === 401 && (await noLogin.json()).error === '请先登录');
    await post(`/api/vol/pkg/${pA.id}/count-start`, {}, { token: volToken });
    const label = (await post('/api/vol/photo', { kind: 'label', image: JPEG, packageId: pA.id }, { token: volToken })).json.photoId;
    const goods = (await post('/api/vol/photo', { kind: 'goods', image: JPEG, packageId: pA.id }, { token: volToken })).json.photoId;
    const callsBefore = wbCalls;
    await post('/api/vol/recognize', { photoId: goods }, { token: volToken, expect: 400 });
    check('物资照片不发给模型：志愿者拿物资照片去识别被拒，模型一次没调', wbCalls === callsBefore);
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [], items: [{ name: '压榨一级花生油', qty: 2, unit: '桶' }] }, { token: volToken, expect: 400 });
    check('没拍物资照片不能提交', true);
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: '', unit: '桶' }] }, { token: volToken, expect: 400 });
    check('数量没填不能提交', true);
    const mm = await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: 1, unit: '桶', spec: '5L' }] }, { token: volToken, expect: 400 });
    check('和登记对不上又没选原因，不能提交；告诉页面是第几项要选原因', JSON.stringify(mm.json.needReason) === '[0]', mm.text);
    check('对不上时的提示也不带登记的数', !/2\s*桶|登记.*2/.test(mm.json.error), mm.json.error);
    const mu = await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: 2, unit: '箱', spec: '5L' }] }, { token: volToken, expect: 400 });
    check('数量一样、单位不同（登记 2 桶、清点 2 箱）也算对不上，要选原因', JSON.stringify(mu.json.needReason) === '[0]', mu.text);
    check('清点原因里有「单位不同」（换算留给中心）', trip.reasons.includes('单位不同') && !trip.reasons.includes('找不到对应的认捐'), trip.reasons.join(','));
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
    check('这趟清点的包裹都核对过了：出到货清单，用实收数（1 桶），不用登记数（2 桶）', ver.arrival.length === 1 && ver.arrival[0].includes('柳溪村长辈食堂收到：压榨一级花生油 1 桶（5L）') && !ver.arrival[0].includes('2 桶') && ver.arrival[0].includes('感谢小鹿'), JSON.stringify(ver.arrival));
    const sum1 = (await post(`/api/center/batch/${nb.id}/summary-draft`)).json;
    check('累计公示：需要、认捐、实收（只算核对过的），差的写还在查', sum1.text.startsWith('柳溪1201 截至') && sum1.text.includes('油需要 5 桶，认捐 2 桶，实收 1 桶，差的 1 桶还在查') && sum1.text.includes('鸡蛋需要 300 枚，认捐 350 枚，实收 0 枚') && !sum1.updated, sum1.text);
    check('累计公示：认捐多出实收的不当成没到的（认捐只是意向）；在路上的只数已登记、没核对的包裹', sum1.text.includes('鸡蛋需要 300 枚，认捐 350 枚，实收 0 枚，还有 1 个包裹已登记、在路上或等清点。') && !sum1.text.includes('350 枚在路上') && (sum1.text.match(/还在查/g) || []).length === 1 && sum1.text.includes('认捐是大家报的意向'), sum1.text);
    const sum2 = (await post(`/api/center/batch/${nb.id}/summary-draft`)).json;
    let drafts = (await get('/api/center/drafts')).json;
    check('再点一次累计公示：更新没发的那条，不另写一条', sum2.updated && sum2.id === sum1.id && drafts.filter(d => d.kind === '累计公示' && !d.sent_at).length === 1);
    check('到货清单、累计公示都进待发消息，写明发给哪个群', drafts.some(d => d.kind === '到货清单' && d.to === '捐赠群和食堂群') && drafts.some(d => d.kind === '累计公示' && d.to === '捐赠群'));
    privacyCheck('所有草稿', JSON.stringify(drafts.map(d => d.text)), [VOL_PHONE]);
    const lists2 = (await get('/api/center/lists')).json;
    check('留着要追的，还在「数量对不上」里', lists2.mismatch.some(p => p.id === pA.id));

    console.log('中心：改字段、认领、清除「有问题」');
    const s06a = lists2.unclaimed.find(p => p.waybill === '尾号6372');
    await post(`/api/center/pkg/${s06a.id}/edit`, { fields: { pickup_place: '石桥村韵达快递超市（东门）' } });
    let pd = (await get(`/api/center/pkg/${s06a.id}`)).json;
    const ed = pd.audit.find(a => a.field === 'pickup_place' && a.how === '中心改');
    check('中心改取件点：进操作记录，有改前和改后', ed && ed.before === '石桥村韵达快递超市' && ed.after === '石桥村韵达快递超市（东门）' && pd.pkg.pickup_place === '石桥村韵达快递超市（东门）');
    check('操作记录给人看：写「取件点」，谁是「中心」不重复', ed.label === '取件点' && ed.who === '中心' && ed.afterText === '石桥村韵达快递超市（东门）', JSON.stringify(ed));
    const dupEdit = await post(`/api/center/pkg/${s06a.id}/edit`, { fields: { waybill: S05[0].waybill } }, { expect: 409 });
    check('改成别的包裹的运单号：拦住，提示可能是同一个包裹', dupEdit.json.error.includes('同一个包裹'));
    await post(`/api/center/pkg/${pB.id}/edit`, { fields: { pickup_code: '9-9-9999' } }, { expect: 409 });
    check('已取的包裹不能再改取件码', true);
    const pBd = (await get(`/api/center/pkg/${pB.id}`)).json;
    await post(`/api/center/pkg/${pB.id}/edit`, { fields: {}, items: pBd.pkg.items.map(i => (i.name === '东北大米' ? { ...i, qty: '2' } : i)) });
    const pBd2 = (await get(`/api/center/pkg/${pB.id}`)).json;
    const itemAudit = pBd2.audit.find(a => a.field === 'items' && a.how === '中心改');
    check('没清点的包裹能改登记的物品，记下改前改后', pBd2.pkg.items.find(i => i.name === '东北大米').qty === '2' && itemAudit && itemAudit.before.includes('"qty":"1"') && itemAudit.after.includes('"qty":"2"'));
    check('操作记录里物品写成「东北大米 2 袋」，不是原始数据', itemAudit.label === '登记的物品' && itemAudit.afterText.includes('东北大米 2') && !itemAudit.afterText.includes('{'), itemAudit.afterText);
    check('操作记录没有英文字段名，也没有推算出的到站日期单列', [pd, pBd2].every(x => x.audit.every(a => a.label && !/[a-z_]{3,}/.test(a.label) && a.field !== 'arrival_at' && !/\d{4}-\d\d-\d\dT/.test(a.afterText))), JSON.stringify(pBd2.audit.map(a => [a.label, a.afterText])));
    await post(`/api/center/pkg/${pA.id}/edit`, { fields: {}, items: [{ name: '压榨一级花生油', qty: '3' }] }, { expect: 409 });
    check('清点过的包裹，登记的物品不能再改', true);

    bd = (await get(`/api/center/batch/${nb.id}`)).json;
    check('待认领的包裹：候选是这家食堂在筹的批次，写还差什么；不再推认捐', pd.candidates.length && pd.candidates[0].id === nb.id && /还差/.test(pd.candidates[0].why) && !('pledgeOptions' in pd) && lists2.unclaimed.find(p => p.id === s06a.id).candidates[0].id === nb.id, JSON.stringify(pd.candidates));
    await post(`/api/center/pkg/${s06a.id}/claim`, {}, { expect: 400 });
    await post(`/api/center/pkg/${s06a.id}/claim`, { batchId: nb.id });
    pd = (await get(`/api/center/pkg/${s06a.id}`)).json;
    check('还没清点的「待认领」包裹认领到一批，不关联认捐', pd.pkg.status === '待取' && pd.pkg.batch_id === nb.id && !pd.pkg.batch_candidate && pd.pkg.pledge_id == null && !pd.pkg.flags.includes('待认领'));
    check('认领进操作记录', pd.audit.some(a => a.field === 'batch_id' && a.afterText === bd.batch.code && a.how === '中心认领') && pd.audit.some(a => a.field === '标记:待认领' && a.after === '无'));
    const lists3 = (await get('/api/center/lists')).json;
    check('认领后离开「待认领」清单', !lists3.unclaimed.some(p => p.id === s06a.id));
    check('「处理过的」写「认领到 某批」', (await get('/api/center/handled')).json.items.some(x => x.pkg.id === s06a.id && x.what.includes(`认领到 ${bd.batch.code}`)));
    await post(`/api/center/pkg/${s06a.id}/claim`, { batchId: nb.id }, { expect: 409 });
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

    console.log('中心代标「已取走」；「处理过的」');
    const lists4 = (await get('/api/center/lists')).json;
    const np = lists4.noPickup.find(p => p.waybill === '尾号1945'); // s06 第二件：12-04 到站
    const npVol = lists4.noPickup.find(p => p.waybill === '尾号4417'); // s07 桃源村那件：留给志愿者自己取
    const savedCookie = cookie; cookie = '';
    const noLoginPick = await post(`/api/center/pkg/${np.id}/picked`, {}, { expect: 401 });
    check('没登录不能代标已取走', noLoginPick.json.error === '请先登录');
    await post(`/api/center/pkg/${np.id}/picked`, {}, { token: volToken, expect: 401 });
    check('志愿者的链接也调不了中心代标', true);
    cookie = savedCookie;
    await post(`/api/center/pkg/${np.id}/picked`);
    const npd = (await get(`/api/center/pkg/${np.id}`)).json;
    const npAudit = npd.audit.find(a => a.field === 'status' && a.after === '已取');
    check('中心代标后状态是「已取」，取件码不再显示', npd.pkg.status === '已取' && !npd.pkg.pickup_code && !npd.pkg.pickup_code_any);
    check('操作记录写着中心代标：谁「中心」、状态 待取 → 已取、怎么来的「中心代标」', npAudit && npAudit.who === '中心' && npAudit.label === '状态' && npAudit.beforeText === '待取' && npAudit.how === '中心代标', JSON.stringify(npAudit));
    check('代标后离开「没人取」', !(await get('/api/center/lists')).json.noPickup.some(p => p.id === np.id));
    const tripNp = (await get('/api/vol/trip', { token: volToken })).json;
    check('志愿者「在食堂清点」里有这件，实收空着、不带登记数', tripNp.packages.some(p => p.id === np.id && p.count === null) && noQty(tripNp.packages));
    const dupPick = await post(`/api/center/pkg/${np.id}/picked`, {}, { expect: 409 });
    check('已取的不能再代标，回一句白话', dupPick.json.error.includes('只有「待取」的才能标为已取走'), dupPick.json.error);
    await post(`/api/center/pkg/${pA.id}/picked`, {}, { expect: 409 });
    check('核对过的包裹也标不了', true);
    // 志愿者自己取走一件到站满 3 天的：也算「处理过的」
    if (npVol) await post(`/api/vol/pkg/${npVol.id}/picked`, {}, { token: volToken });
    const hd = await get('/api/center/handled');
    const hItems = hd.json.items;
    const hOf = id => hItems.filter(x => x.pkg.id === id).flatMap(x => x.what);
    check('处理过的：有中心认领，写成「认领到 柳溪1201」', hOf(s06a.id).some(w => w === '认领到 柳溪1201'), JSON.stringify(hOf(s06a.id)));
    check('处理过的：有核对，选了先留在「对不上」的也写上', hOf(pA.id).some(w => w.startsWith('核对并公开，先留在「对不上」里继续跟进：少一桶')), JSON.stringify(hOf(pA.id)));
    check('处理过的：有清除「有问题」，带原因', hOf(s07a.id).includes('清除「有问题」：驿站重新开柜，找到了'), JSON.stringify(hOf(s07a.id)));
    check('处理过的：有中心代标已取走', hOf(np.id).some(w => w.startsWith('代标已取走')), JSON.stringify(hOf(np.id)));
    check('处理过的：志愿者取走到站满 3 天的也在，到站不满 3 天的取件不算', (!npVol || hOf(npVol.id).some(w => w.startsWith('取走了'))) && !hOf(pA.id).some(w => w.startsWith('取走了')), JSON.stringify(npVol && hOf(npVol.id)));
    check('处理过的：新的在前，每条有时间、谁、包裹', hItems.length >= 5 && hItems[0].pkg.id === (npVol ? npVol.id : np.id) && hItems.every(x => x.at && x.who && x.what.length && x.pkg.id), JSON.stringify(hItems.slice(0, 2)));
    check('处理过的：没有手机号、取件码、尾号', !hd.text.includes(VOL_PHONE) && !hd.text.includes(DONOR_TAIL) && !ALL_CODES.some(c => hd.text.includes(c)) && !/phone/i.test(hd.text));
    // 查找包裹：不限时间；运单号尾号、登记留的手机尾号、物品、核对结论都找得到
    const sr = async q => (await get(`/api/center/search?q=${encodeURIComponent(q)}`)).json;
    const pAw = (await get(`/api/center/pkg/${pA.id}`)).json.pkg.waybill;
    const byTail = await sr(pAw.slice(-4));
    check('查找：运单号最后 4 位找得到，写明找到的地方', byTail.items.some(x => x.id === pA.id && x.why.includes('运单号') && x.batch_code && x.canteen), JSON.stringify(byTail.items.map(x => [x.id, x.why])));
    check('查找：登记留的手机尾号找得到', (await sr(DONOR_TAIL)).items.some(x => x.why.includes('手机尾号')));
    check('查找：核对结论里的字也找得到', (await sr('少一桶')).items.some(x => x.id === pA.id && x.why.includes('清点或核对的记录')));
    check('查找：物品名找得到，带上登记的和实收的', (await sr('油')).items.some(x => x.id === pA.id && x.why.includes('物品') && x.counted));
    check('查找：数字太短只回一句提示', !!(await sr('12')).hint);
    cookie = '';
    check('处理过的：没登录拿不到', (await get('/api/center/handled', { expect: 401 })).status === 401);
    check('查找：没登录拿不到', (await get('/api/center/search?q=1234', { expect: 401 })).status === 401);
    cookie = savedCookie;

    console.log('到货清单、累计公示只算核对过的实收');
    await post(`/api/vol/pkg/${s07a.id}/picked`, {}, { token: volToken });
    for (const [pk, items] of [[pB, [{ name: '东北大米', qty: 2, unit: '袋', spec: '10kg' }, { name: '农家土鸡蛋', qty: 1, unit: '盒', spec: '30枚装' }]], [s07a, [{ name: '鸡蛋', qty: 30, unit: '枚' }]]]) {
      const g = (await post('/api/vol/photo', { kind: 'goods', image: JPEG, packageId: pk.id }, { token: volToken })).json.photoId;
      await post(`/api/vol/pkg/${pk.id}/count`, { goodsPhotoIds: [g], items }, { token: volToken });
    }
    await post('/api/vol/trip/confirm', { confirmerName: '厨房某某（示意）', dissent: {} }, { token: volToken });
    cookie = ''; await post('/api/center/login', { password: 'smoke-pass' });
    const sum3 = (await post(`/api/center/batch/${nb.id}/summary-draft`)).json.text;
    check('清点了、还没核对的不算进累计公示的实收', sum3.includes('鸡蛋需要 300 枚，认捐 350 枚，实收 0 枚'), sum3);
    // 正常件一次核对：大米鸡蛋那件有人登记、实收和登记一样 → 正常件；鸡蛋那件没人登记（待认领过）→ 不算，还得一件一件看
    const bdN = (await get(`/api/center/batch/${nb.id}`)).json;
    const nOf = id => bdN.packages.find(p => p.id === id).normal;
    check('正常件：有人登记、实收和登记一样、没有标记的才算；没人登记的不算', nOf(pB.id) === true && nOf(s07a.id) === false && bdN.packages.filter(p => p.normal).every(p => p.status === '已清点' && !p.flags.length), JSON.stringify(bdN.packages.filter(p => p.normal).map(p => p.id)));
    const ckN = cookie; cookie = '';
    await post(`/api/center/batch/${nb.id}/verify-normal`, { ids: [pB.id] }, { expect: 401 });
    cookie = ckN;
    const vB = (await post(`/api/center/batch/${nb.id}/verify-normal`, { ids: [pB.id, s07a.id] })).json;
    check('一次核对：只核对页面列出来、现在仍是正常件的；不是正常件的跳过', vB.verified === 1 && vB.skipped === 1 && vB.receipts === 1 && (await get(`/api/center/pkg/${s07a.id}`)).json.pkg.status === '已清点', JSON.stringify(vB));
    const pBv = (await get(`/api/center/pkg/${pB.id}`)).json;
    check('一次核对：状态核对过，登记不变，回执写好，照片一张都不公开', pBv.pkg.status === '核对过' && pBv.pkg.registration_id && pBv.receipt && pBv.photos.filter(x => x.kind === 'goods').every(x => !x.is_public), JSON.stringify(pBv.photos));
    check('再点一次：已经核对过了，回一句白话', (await post(`/api/center/batch/${nb.id}/verify-normal`, { ids: [pB.id] }, { expect: 409 })).json.error.includes('刷新看看'));
    const pubB = async () => (await get(`/api/pub/batch/${bdN.batch.slug}`)).text;
    const gB = pBv.photos.find(x => x.kind === 'goods');
    check('一次核对的包裹，照片不出现在公开进度页', !(await pubB()).includes(`/photo/${gB.id}`));
    await post(`/api/center/pkg/${s07a.id}/photos`, { publicPhotoIds: [] }, { expect: 409 });
    const ph1 = (await post(`/api/center/pkg/${pB.id}/photos`, { publicPhotoIds: [gB.id] })).json;
    check('核对过以后补公开照片：公开进度页看得到，操作记录写「公开的照片」', ph1.changed && (await pubB()).includes(`/photo/${gB.id}`) && (await get(`/api/center/pkg/${pB.id}`)).json.audit.some(a => a.label === '公开的照片' && a.beforeText === '不公开' && a.afterText === '1 张'));
    await post(`/api/center/pkg/${pB.id}/photos`, { publicPhotoIds: [] });
    check('照到人脸的可以撤下：撤了以后公开进度页看不到', !(await pubB()).includes(`/photo/${gB.id}`));
    check('一趟里还有没核对的包裹：先不出到货清单', vB.arrival.length === 0);
    const eggPledge = bd.pledges.find(x => x.item && x.item.includes('鸡蛋'));
    const d7 = (await get(`/api/center/pkg/${s07a.id}`)).json;
    check('没人登记、清点过的鸡蛋包裹：候选批次按鸡蛋筹没筹满说（柳溪鸡蛋认捐已满）', d7.pkg.flags.includes('待认领') && d7.candidates.length && d7.candidates.find(c => c.id === nb.id).why === '这几样已经筹满' && d7.candidates.find(c => c.id === nb.id).full, JSON.stringify(d7.candidates));
    const v7 = (await post(`/api/center/pkg/${s07a.id}/verify`, { batchId: nb.id, pledgeId: eggPledge.id, publicPhotoIds: [] })).json;
    const d7b = (await get(`/api/center/pkg/${s07a.id}`)).json;
    check('待认领的包裹：核对时定了批次就能核对，离开待认领；传来的认捐不关联', d7b.pkg.status === '核对过' && !d7b.pkg.flags.includes('待认领') && d7b.pkg.pledge_id == null && !v7.receipt, JSON.stringify(d7b.pkg.flags));
    check('这趟都核对过了：到货清单把两个包裹的实收合在一起，致谢只写登记了的人', v7.arrival.length === 1 && v7.arrival[0].includes('东北大米 2 袋（10kg）') && v7.arrival[0].includes('鸡蛋 30 枚') && v7.arrival[0].includes('感谢小鹿。'), JSON.stringify(v7.arrival));
    const sum4 = (await post(`/api/center/batch/${nb.id}/summary-draft`)).json;
    check('核对以后累计公示的实收跟着变；单位不同的另列，不硬换算', sum4.text.includes('实收 30 枚，另收到 1 盒（30枚装）') && sum4.id === sum1.id, sum4.text);
    check('都核对过了：不写「在路上」；认捐 350 枚、实收 30 枚也不说差的在查（认捐只是意向）', !sum4.text.includes('在路上') && sum4.text.includes('鸡蛋需要 300 枚，认捐 350 枚，实收 30 枚，另收到 1 盒（30枚装）。') && sum4.text.includes('另认捐 2 袋，实收 0 斤，另收到 2 袋（10kg）；'), sum4.text);
    drafts = (await get('/api/center/drafts')).json;
    const r7 = drafts.find(d => d.kind === '回执' && d.ref === `package:${s07a.id}`);
    check('没人登记的包裹核对后不写回执（不知道发给谁）', !r7, JSON.stringify(r7));
    check('每趟只出一条到货清单', drafts.filter(d => d.kind === '到货清单').length === 2);

    console.log('第 6 步：公开进度页；输入手机尾号找回第 2 步的包裹');
    cookie = '';
    const pub = await get(`/api/pub/batch/${slug}`);
    check('公开接口有收件人、电话、地址三项', JSON.stringify(pub.json.recipient) === JSON.stringify({ name: '王老师（示意）', phone: VOL_PHONE, address: canteen.address }), JSON.stringify(pub.json.recipient));
    check('公开接口只多了收件信息、任务信息（日常 / 特殊、标题、缘由、能不能认捐），没有别的字段', JSON.stringify(Object.keys(pub.json).sort()) === JSON.stringify(['arriveWindow', 'beneficiaries', 'canteen', 'code', 'deadline', 'demand', 'kind', 'packages', 'pledgeClosed', 'pledgeStatus', 'recipient', 'recognizer', 'round', 'story', 'title', 'unclaimed']), Object.keys(pub.json).join(','));
    const { recipient: _r, ...pubRest } = pub.json;
    check('收件信息以外，公开接口里没有志愿者的称呼、电话和链接', !JSON.stringify(pubRest).includes('王老师') && !pub.text.includes(volToken));
    privacyCheck('公开进度页接口（除了公开的收件电话）', pub.text, [VOL_PHONE]);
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

    console.log('收件信息：中心改、下一批默认带上');
    await post('/api/center/login', { password: 'smoke-pass' });
    await post(`/api/center/batch/${nb.id}/recv`, { name: '王老师（示意）', phone: 'abc', address: 'x' }, { expect: 400 });
    await post(`/api/center/batch/${nb.id}/recv`, { name: '王老师（示意）', phone: VOL_PHONE, address: '' }, { expect: 400 });
    check('收件电话不是数字、地址空着：不收', true);
    const NEW_ADDR = '某某县某某镇柳溪村便民服务站（示意）';
    const rv = (await post(`/api/center/batch/${nb.id}/recv`, { name: '王老师（示意）', phone: VOL_PHONE, address: NEW_ADDR })).json;
    bd = (await get(`/api/center/batch/${nb.id}`)).json;
    check('中心改收件地址：只改了一项，没发的筹物通知跟着改', rv.changed === 1 && bd.batch.recv_address === NEW_ADDR && bd.drafts.find(d => d.kind === '筹物通知').text.includes(NEW_ADDR));
    check('公开页的收件地址跟着变', (await get(`/api/pub/batch/${slug}`)).json.recipient.address === NEW_ADDR);

    console.log('筹满：登记照常，推荐别家；各食堂累计');
    const qs = (await post('/api/center/canteens', { name: '青山村长辈食堂', short: '青山', village: '青山村', address: '某某县某某镇青山村便民服务点（示意）' })).json;
    await post('/api/center/canteens', { name: '青山村长辈食堂', short: '青山2', village: '青山村', address: 'x' }, { expect: 409 });
    const cs2 = (await get('/api/center/canteens')).json;
    const qsC = cs2.find(c => c.id === qs.id);
    check('新加的食堂还没有志愿者：收件默认只有食堂地址', qsC.recvDefault.address === '某某县某某镇青山村便民服务点（示意）' && !qsC.recvDefault.name && !qsC.recvDefault.phone);
    check('柳溪的下一批默认带上这一批改过的收件信息', cs2.find(c => c.id === canteen.id).recvDefault.address === NEW_ADDR);
    const qb = (await post('/api/center/batches', { canteenId: qs.id, collectDate: '2026-12-05', deadline: '2099-12-10', demand: [{ name: '鸡蛋', qty: 240, unit: '枚' }, { name: '米', qty: 100, unit: '斤' }] })).json;
    const qn = (await get(`/api/center/batch/${qb.id}`)).json.drafts.find(d => d.kind === '筹物通知');
    check('筹物通知里的截止日期写成「12月10日」', qn && qn.text.includes('接龙截止：12月10日。') && !qn.text.includes('2099-12-10'), qn && qn.text);
    await post(`/api/center/batch/${qb.id}/import/commit`, { source: 'chat', rows: [{ donor: '小周', item: '大米', qty_raw: '2袋（10斤装）', qty: 2, unit: '袋', spec: '10斤装', change: '新增' }] });
    const qMi = (await get(`/api/center/batch/${qb.id}`)).json.summary.lines.find(l => l.name === '米');
    check('认捐写「2 袋（10斤装）」、需求按斤：按规格给建议 1 袋 = 10 斤、共 20 斤，没点之前不算进去', qMi.pledged === 0 && qMi.otherUnits[0].suggest && qMi.otherUnits[0].suggest.n === 10 && qMi.otherUnits[0].suggest.text.includes('共 20 斤'), JSON.stringify(qMi.otherUnits));
    cookie = '';
    const ew = await get(`/api/pub/batch/${slug}/elsewhere`);
    const egg = ew.json.items.find(i => i.name === '鸡蛋');
    check('鸡蛋筹满了：列出别的在筹批次还差多少鸡蛋', egg && egg.batches.length === 1 && egg.batches[0].canteen === '青山村长辈食堂' && egg.batches[0].short === 240 && egg.batches[0].unit === '枚' && egg.batches[0].slug === qb.link.split('/b/')[1], ew.text);
    check('没满的（油）不推荐别家', !ew.json.items.some(i => i.name === '油'));
    check('推荐接口只有食堂名、批次、还差多少', egg && Object.keys(egg.batches[0]).sort().join(',') === 'canteen,code,name,short,slug,unit');
    privacyCheck('推荐接口', ew.text);
    const late = await post(`/api/pub/batch/${slug}/register`, { photoIds: [], card: { packages: [{ courier: '圆通速递', waybill: 'YT0000000001', pickup_code: '9-9-0001', pickup_place: '柳溪村便民驿站', arrival_text: '今天 10:00' }], items: [{ name: '鸡蛋', qty: '30', unit: '枚', pkg: 0 }] }, name: '=HYPERLINK("x")', anonymous: false, tail: '' });
    check('鸡蛋已经筹满，寄了鸡蛋照常能登记', late.json.packages.length === 1);
    await post('/api/center/login', { password: 'smoke-pass' });
    const ovT = (await get('/api/center/overview')).json.canteenTotals;
    const lx = ovT.find(c => c.canteen === '柳溪村长辈食堂'), qsT = ovT.find(c => c.canteen === '青山村长辈食堂');
    check('各食堂累计：柳溪 1 批、核对过 3 个包裹，实收按需求名归（花生油归到「油」），单位不同的分开', lx.batches === 1 && lx.verified === 3 && lx.items.some(i => i.name === '油' && i.qty === 1 && i.unit === '桶') && lx.items.some(i => i.name === '鸡蛋' && i.unit === '枚' && i.qty === 30) && lx.items.some(i => i.name === '鸡蛋' && i.unit === '盒') && lx.lastDate === '2026-12-01', JSON.stringify(lx));
    check('各食堂累计：青山 1 批、还没有实收', qsT.batches === 1 && qsT.verified === 0 && qsT.items.length === 0);

    console.log('导出表格');
    const dl = async (u, withCookie = true) => { const r = await fetch(BASE + u, { headers: withCookie ? { Cookie: cookie } : {} }); return { r, buf: Buffer.from(await r.arrayBuffer()) }; };
    check('没登录下载不了表格', (await dl('/api/center/export/waiting', false)).r.status === 401);
    const wt = await dl('/api/center/export/waiting');
    const wtText = wt.buf.toString('utf8');
    check('表格是 CSV、UTF-8 带 BOM，文件名带清单名和日期', wt.r.status === 200 && wt.r.headers.get('content-type').startsWith('text/csv') && wt.buf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) && decodeURIComponent(wt.r.headers.get('content-disposition')).includes('待领取清单_20'), wt.r.headers.get('content-disposition'));
    const wRows = wtText.slice(1).trim().split('\r\n').map(l => l.slice(1, -1).split('","'));
    const waitingNow = (await get('/api/center/lists')).json.noPickup.length;
    const dayCol = wRows[0].indexOf('到站天数');
    check('待领取 = 所有还在待取的（不只满 3 天的），按到站天数倒序', wRows[0][0] === '食堂' && wRows.length - 1 > waitingNow && wRows.slice(1).every((r, i, a) => i === 0 || +a[i - 1][dayCol] >= +r[dayCol]), `${wRows.length - 1} 行，满 3 天的 ${waitingNow}`);
    check('待领取表里有运单号，长数字前加了制表符（不变成科学计数法）', wtText.includes('"\t78512063984417"'));
    const allPk = (await dl(`/api/center/export/packages?batch=${nb.id}`)).buf.toString('utf8');
    check('全部包裹：捐赠人自己填的称呼以 = 开头，前面加了 \'，不会被当成公式', allPk.includes('"\'=HYPERLINK(""x"")"') && !allPk.includes('",=') && !allPk.includes('"=HYPERLINK'));
    const mmCsv = (await dl('/api/center/export/mismatch')).buf.toString('utf8');
    check('差异表有登记、实收和差异说明', mmCsv.includes('差异说明') && mmCsv.includes('压榨一级花生油 1 桶（5L）') && mmCsv.includes('少了'));
    const ucCsv = (await dl('/api/center/export/unclaimed')).buf.toString('utf8');
    check('待认领清单能下载', ucCsv.startsWith('\uFEFF"食堂"'));
    const allCsv = wtText + allPk + mmCsv + ucCsv;
    check('表格里没有手机号、取件码、收件人', !allCsv.includes(VOL_PHONE) && ![...ALL_CODES, '9-9-0001'].some(c => allCsv.includes(c)) && !allCsv.includes('收件') && !allCsv.includes(DONOR_TAIL));
    check('不认识的清单、全部包裹不带批次：404', (await dl('/api/center/export/xx')).r.status === 404 && (await dl('/api/center/export/packages')).r.status === 404);
    cookie = '';

    console.log('公网保护');
    check('取客户端 IP：本机来的请求信 X-Forwarded-For 的最后一段', G.clientIp({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.5' } }) === '203.0.113.5');
    check('取客户端 IP：不是本机来的，不信 X-Forwarded-For', G.clientIp({ socket: { remoteAddress: '198.51.100.77' }, headers: { 'x-forwarded-for': '203.0.113.5' } }) === '198.51.100.77');
    check('取客户端 IP：本机来的、没有这个头，就是 127.0.0.1', G.clientIp({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }) === '::ffff:127.0.0.1');
    const robots = await fetch(BASE + '/robots.txt');
    check('robots.txt 全部禁止', robots.status === 200 && /User-agent: \*\s+Disallow: \/\s*$/.test(await robots.text()));
    // 使用说明、Pitch、测试记录的网页版：页面和配图能打开，Markdown 原文、仓库里别的文件拿不到
    const docPage = await fetch(BASE + '/docs/pitch.html'), docImg = await fetch(BASE + '/docs/img/cover.jpg');
    check('网页版 Pitch 和配图能打开', docPage.status === 200 && (await docPage.text()).includes('href="usage.html"') && docImg.status === 200 && docImg.headers.get('content-type') === 'image/jpeg');
    const docBad = await Promise.all(['/docs/pitch.md', '/docs/%2e%2e/app/server.js', '/docs/%2e%2e/materials/x.png', '/docs/%2e%2e%2fREADME.md'].map(u => fetch(BASE + u).then(r => r.status)));
    check('/docs/ 下只给网页和图：Markdown 原文、跳出 docs 的路径都是 404', docBad.every(x => x === 404), JSON.stringify(docBad));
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

    console.log('募捐广场和网上认捐');
    cookie = '';
    const pageOf = async u => { const r = await fetch(BASE + u); return { status: r.status, text: await r.text() }; };
    const rootPg = await pageOf('/');
    check('根网址打开募捐广场（捐赠人页面），/b、/b/ 也是', rootPg.status === 200 && rootPg.text.includes('/static/js/donor.js') &&
      (await pageOf('/b')).text.includes('/static/js/donor.js') && (await pageOf('/b/')).text.includes('/static/js/donor.js'));
    const cPg = await pageOf('/c/');
    check('中心还是从 /c/ 进', cPg.status === 200 && cPg.text.includes('/static/js/center.js') && !rootPg.text.includes('center.js'));
    await post('/api/center/login', { password: 'smoke-pass' });
    const FUT = '2099-12-20';
    await post('/api/center/batches', { canteenId: canteen.id, collectDate: '2026-12-08', kind: '特殊', title: '', deadline: FUT, demand: [{ name: '米', qty: 1, unit: '斤' }] }, { expect: 400 });
    await post('/api/center/batches', { canteenId: canteen.id, collectDate: '2026-12-08', kind: '特殊', title: '新食堂开业', deadline: '', demand: [{ name: '米', qty: 1, unit: '斤' }] }, { expect: 400 });
    check('特殊任务没写标题、没选截止日期：不收', true);
    const sp = (await post('/api/center/batches', { canteenId: canteen.id, collectDate: '2026-12-08', kind: '特殊', title: '新食堂开业：先备齐调料和大米', story: '22 位长辈下周起在村里吃上热饭（示意）', deadline: FUT,
      demand: [{ name: '米', qty: 100, unit: '斤' }, { name: '鸡蛋', qty: 60, unit: '枚' }, { name: '酱油', qty: 6, unit: '瓶' }] })).json;
    const spSlug = sp.link.split('/b/')[1];
    let spd = (await get(`/api/center/batch/${sp.id}`)).json;
    const spNotice = spd.drafts.find(d => d.kind === '筹物通知').text;
    check('特殊任务的筹物通知：第一行写标题和缘由，带「直接认捐」', spNotice.split('\n')[0] === `【${sp.code}】新食堂开业：先备齐调料和大米——22 位长辈下周起在村里吃上热饭（示意）` && spNotice.includes('可以直接认捐'), spNotice);
    const past = (await post('/api/center/batches', { canteenId: qs.id, collectDate: '2026-11-01', deadline: '2026-11-05', demand: [{ name: '油', qty: 3, unit: '桶' }] })).json;
    const pastSlug = past.link.split('/b/')[1];
    cookie = '';
    let plz = await get('/api/pub/plaza');
    check('广场：特殊任务排在最前，日常的在后', plz.json.open[0].slug === spSlug && plz.json.open[0].kind === '特殊' && plz.json.open[0].title === '新食堂开业：先备齐调料和大米' && plz.json.open.slice(1).every(b => b.kind === '日常'), plz.text.slice(0, 300));
    check('广场：截止了的、筹满的不在首屏，收在「已经筹满或截止」里', plz.json.done.some(b => b.slug === pastSlug && b.state === '已截止') && !plz.json.open.some(b => b.slug === pastSlug));
    check('广场接口每批只有公开的字段', plz.json.open.concat(plz.json.done).every(b => Object.keys(b).sort().join(',') === 'canteen,code,deadline,deadlineDay,demand,kind,slug,state,story,title') &&
      plz.json.open[0].demand.every(d => Object.keys(d).sort().join(',') === 'name,pledged,qty,short,unit'));
    check('广场接口没有捐赠人称呼、收件人、志愿者、链接令牌', !['小鹿', '阿May', '大橙子', '王老师', canteen.address, NEW_ADDR, volToken, '"recipient"', 'recv'].some(x => plz.text.includes(x)));
    privacyCheck('广场接口', plz.text);
    // 网上认捐
    const spPub = (await get(`/api/pub/batch/${spSlug}`)).json;
    check('特殊任务的批次页带标题、缘由，能认捐', spPub.kind === '特殊' && spPub.title === '新食堂开业：先备齐调料和大米' && spPub.story.includes('22 位') && spPub.pledgeClosed === null);
    const wp = (await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 30, name: '阿May' }, { ip: '198.51.100.70' })).json;
    check('网上认捐成功：回收件信息，告诉还差多少', wp.ok && wp.item === '米' && wp.qty === 30 && wp.unit === '斤' && wp.short === 70 && wp.recipient && wp.recipient.address === NEW_ADDR);
    await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 1, qty: 10, name: '晚风' }, { ip: '198.51.100.71' });
    await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 2, qty: 2, name: '' }, { ip: '198.51.100.71' });
    plz = await get('/api/pub/plaza');
    const spPl = plz.json.open.find(b => b.slug === spSlug);
    check('网上认捐马上算进广场：米还差 70 斤、鸡蛋还差 50 枚', spPl.demand[0].pledged === 30 && spPl.demand[0].short === 70 && spPl.demand[1].short === 50, JSON.stringify(spPl.demand));
    const ovr = await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 71, name: '多认的' }, { ip: '198.51.100.72', expect: 409 });
    check('认捐超过还差的：不收，说只差多少，推荐别家还缺米的', ovr.json.error === '这一样只差 70 斤了' && ovr.json.short === 70 && ovr.json.elsewhere.some(o => o.slug === qb.link.split('/b/')[1] && o.short === 100), ovr.text);
    privacyCheck('认捐超了的推荐', ovr.text);
    await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 9, qty: 1 }, { ip: '198.51.100.72', expect: 400 });
    await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 0 }, { ip: '198.51.100.72', expect: 400 });
    check('没选哪一样、数量是 0：不收', true);
    const egFull = await post(`/api/pub/batch/${slug}/pledge`, { demandIdx: 2, qty: 1 }, { ip: '198.51.100.72', expect: 409 });
    check('已经够了的那一样：回「暂时不需要这么多」', egFull.json.error.includes('暂时不需要这么多') && egFull.json.short === 0, egFull.text);
    const closedP = await post(`/api/pub/batch/${pastSlug}/pledge`, { demandIdx: 0, qty: 1 }, { ip: '198.51.100.73', expect: 409 });
    check('过了截止日期：不能认捐，说一句白话', closedP.json.error.includes('已经截止了') && (await get(`/api/pub/batch/${pastSlug}`)).json.pledgeClosed.includes('已经截止了'), closedP.text);
    const lateReg = await post(`/api/pub/batch/${pastSlug}/register`, { photoIds: [], card: { packages: [{ courier: '圆通速递', waybill: 'YT0000000777' }], items: [] }, name: '示意', tail: '' });
    check('截止以后，寄出的照常能登记', lateReg.json.packages.length === 1);
    for (let i = 0; i < 4; i++) await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 1 }, { ip: '198.51.100.74' });
    const rl = await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 1 }, { ip: '198.51.100.74', expect: 429 });
    check('网上认捐按 IP 限次（测试里设每小时 4 次）', rl.json.error.includes('太多'), rl.text);
    check('别的 IP 不受影响', (await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 1 }, { ip: '198.51.100.75' })).json.ok);
    // 中心：认捐列表、作废、导入标重复
    await post('/api/center/login', { password: 'smoke-pass' });
    spd = (await get(`/api/center/batch/${sp.id}`)).json;
    const webPl = spd.pledges.filter(p => p.source === '网上认捐');
    check('中心认捐列表里能看出网上认捐；不填称呼的记成「一位爱心人士」，单位和需求一样', webPl.length === 8 && webPl.every(p => p.confirmed === 1) && webPl.some(p => p.donor_name === '一位爱心人士' && p.unit === '瓶') && webPl.find(p => p.donor_name === '阿May').unit === '斤');
    const before = spd.summary.lines[0].pledged;
    const mayId = webPl.find(p => p.donor_name === '阿May').id;
    await post(`/api/center/pledge/${mayId}/void`, {}, { expect: 200 });
    spd = (await get(`/api/center/batch/${sp.id}`)).json;
    check('中心作废一条网上认捐：进度回落', spd.summary.lines[0].pledged === before - 30 && !spd.pledges.some(p => p.id === mayId), `${before} → ${spd.summary.lines[0].pledged}`);
    await post(`/api/center/pledge/${mayId}/void`, {}, { expect: 404 });
    const tablePl = bd.pledges.find(p => p.source === 'table');
    await post(`/api/center/pledge/${tablePl.id}/void`, {}, { expect: 409 });
    check('接龙导入的认捐不能在这里作废', true);
    cookie = ''; await post(`/api/center/pledge/${mayId}/void`, {}, { expect: 401 }); await post('/api/center/login', { password: 'smoke-pass' });
    await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 0, qty: 5, name: '阿May' }, { ip: '198.51.100.76' });
    const dupT = (await post(`/api/center/batch/${sp.id}/import/preview`, { text: sheet })).json;
    const dupRows = dupT.groups[0].rows.filter(r => r.dupWeb);
    check('导入表格预览：同称呼、同物资的网上认捐标「可能重复」（晚风 鸡蛋），别的不标', dupRows.length === 1 && dupRows[0].donor === '晚风', JSON.stringify(dupRows.map(r => r.donor)));
    const dupC = (await post(`/api/center/batch/${sp.id}/import/preview`, { text: chat })).json;
    check('导入群聊预览：阿May 的大米对上她网上认捐的米，标「可能重复」；小鹿的菜籽油不标', dupC.rows.find(r => r.donor === '阿May').dupWeb === true && dupC.rows.find(r => r.donor === '小鹿').dupWeb === false, JSON.stringify(dupC.rows));
    // 改任务信息：改标题，没发的筹物通知跟着改
    await post(`/api/center/batch/${sp.id}/meta`, { kind: '特殊', title: '', deadline: FUT }, { expect: 400 });
    const mt = (await post(`/api/center/batch/${sp.id}/meta`, { kind: '特殊', title: '新食堂开业（示意）', story: '', deadline: FUT })).json;
    spd = (await get(`/api/center/batch/${sp.id}`)).json;
    check('中心改任务标题、去掉缘由：改了两项，没发的筹物通知第一行跟着改', mt.changed === 2 && spd.batch.title === '新食堂开业（示意）' && spd.batch.story === null && spd.drafts.find(d => d.kind === '筹物通知').text.startsWith(`【${sp.code}】新食堂开业（示意）\n`));
    await post(`/api/center/batch/${sp.id}/meta`, { kind: '日常', title: '新食堂开业（示意）', deadline: FUT });
    check('改回日常：标题不留，广场上排到日常里', (await get(`/api/center/batch/${sp.id}`)).json.batch.title === null && (await get('/api/pub/plaza')).json.open.find(b => b.slug === spSlug).kind === '日常');
    {
      const { DatabaseSync: DSa } = require('node:sqlite');
      const adb = new DSa(path.join(dataDir, 'canteen.db'), { readOnly: true });
      const ar = adb.prepare(`SELECT * FROM audit WHERE entity = 'pledge' AND entity_id = ? ORDER BY id`).all(mayId);
      adb.close();
      check('操作记录：网上认捐一条、中心作废一条', ar.length === 2 && ar[0].how === '网上认捐' && ar[0].role === '捐赠人' && ar[1].how === '中心作废' && ar[1].field === 'deleted', JSON.stringify(ar.map(a => [a.role, a.how, a.field])));
    }

    // 没认捐、直接买了寄来的：登记时说一声，登记的东西算进认捐进度（认捐只是意向，包裹不再对到某条认捐上）
    {
      cookie = '';
      const mi = async () => (await get(`/api/pub/batch/${spSlug}`)).json.demand.find(d => d.name === '米').pledged;
      const m0 = await mi();
      const regOf = (waybill, items, pledgedBefore) => post(`/api/pub/batch/${spSlug}/register`, { photoIds: [], card: { packages: [{ courier: '中通快递', waybill }], items }, name: '小麦', tail: '', pledgedBefore }, { ip: '198.51.100.80' });
      const dr = (await regOf('ZT0000000101', [{ name: '东北大米', qty: '20', unit: '斤', pkg: 0 }, { name: '鸡蛋', qty: '', unit: '枚', pkg: 0 }, { name: '毛巾', qty: '2', unit: '条', pkg: 0 }], false)).json;
      check('登记时选「没认捐过，直接买的」：米 20 斤马上算进进度；没写数量的、这一批没要的不算，并说出来', await mi() === m0 + 20 && JSON.stringify(dr.counted) === JSON.stringify(['米 20 斤']) && JSON.stringify(dr.notCounted) === JSON.stringify(['鸡蛋', '毛巾']), JSON.stringify([m0, dr.counted, dr.notCounted]));
      const ag = (await regOf('ZT0000000101', [{ name: '东北大米', qty: '20', unit: '斤', pkg: 0 }], false)).json;
      const cv = (await regOf('ZT0000000104', [{ name: '大米', qty: '1', unit: '袋', pkg: 0 }], false)).json;
      check('单位和需求不同的（需求按斤、登记写袋）：记下，但说清要中心折算以后才算进进度', await mi() === m0 + 20 && JSON.stringify(cv.toConvert) === JSON.stringify(['米 1 袋']) && !cv.counted.length, JSON.stringify(cv));
      check('同一个包裹再登记一次：不重复算，告诉捐赠人', await mi() === m0 + 20 && ag.again === 1 && !ag.counted.length);
      await regOf('ZT0000000102', [{ name: '东北大米', qty: '10', unit: '斤', pkg: 0 }], true);
      await regOf('ZT0000000103', [{ name: '东北大米', qty: '10', unit: '斤', pkg: 0 }]);
      check('选「认捐过」的、没问的（老调用方）：不再算一遍', await mi() === m0 + 20);
      await post('/api/center/login', { password: 'smoke-pass' });
      const dp = (await get(`/api/center/batch/${sp.id}`)).json.pledges.filter(p => p.source === '直接登记');
      check('中心认捐明细里看得到「直接登记」的，记了是哪次登记', dp.length === 2 && dp[0].donor_name === '小麦' && dp[0].qty === 20 && dp[0].unit === '斤' && dp[0].registration_id, JSON.stringify(dp));
      await post(`/api/center/pledge/${dp[0].id}/void`, {}, { expect: 200 });
      cookie = '';
      check('乱填的「直接登记」中心能作废，进度回落', await mi() === m0);
      await post('/api/center/login', { password: 'smoke-pass' });
    }

    // 我的捐赠：这部手机认捐过、登记过的，跨批次列出来；换手机凭登记时留的尾号找回登记过的包裹（网上认捐找不回）
    {
      cookie = '';
      const T1 = 'smokedevice00000000000001', MY_TAIL = '4321';
      check('我的捐赠：没认捐、没登记过的手机，什么都没有', (await post('/api/pub/mine', { tokens: [] })).json.batches.length === 0 && (await post('/api/pub/mine', { tokens: ['smokedevice-nobody-000001'] })).json.batches.length === 0);
      await post(`/api/pub/batch/${spSlug}/pledge`, { demandIdx: 1, qty: 1, name: '小克', donorToken: T1 }, { ip: '198.51.100.90' });
      await post(`/api/pub/batch/${slug}/register`, { photoIds: [], card: { packages: [{ courier: '中通快递', waybill: 'ZT0000000201' }], items: [{ name: '大米', qty: '1', unit: '袋', pkg: 0 }] }, name: '小克', tail: MY_TAIL, pledgedBefore: true, donorToken: T1 }, { ip: '198.51.100.91' });
      const my = await post('/api/pub/mine', { tokens: [T1] });
      const mSp = my.json.batches.find(b => b.slug === spSlug), mLx = my.json.batches.find(b => b.slug === slug);
      check('我的捐赠：跨批次列出这部手机的网上认捐和登记的包裹', my.json.batches.length === 2 && mSp && mSp.pledges.length === 1 && mSp.pledges[0].item === '鸡蛋' && mSp.pledges[0].qty === 1 && !mSp.packages.length && mLx && mLx.packages.length === 1 && mLx.packages[0].tail === '0201' && !mLx.pledges.length, my.text.slice(0, 400));
      check('我的捐赠：不带尾号、捐赠人称呼以外的个人信息', !my.text.includes(MY_TAIL) && !('donor_token' in mSp.pledges[0]) && !('donor_name' in mSp.pledges[0]));
      privacyCheck('我的捐赠', my.text);
      const rec = (await post('/api/pub/mine', { tokens: [], tail: MY_TAIL })).json;
      check('换了手机凭尾号找回：登记过的包裹回来了，网上认捐不回来', rec.batches.length === 1 && rec.batches[0].slug === slug && rec.batches[0].packages.some(p => p.tail === '0201') && !rec.batches.some(b => b.pledges.length), JSON.stringify(rec.batches.map(b => [b.code, b.packages.length, b.pledges.length])));
      await post('/api/pub/mine', { tokens: [], tail: '12a4' }, { expect: 400 });
      check('尾号不是 4 位数字：拒', true);
      const mp = await fetch(BASE + '/mine');
      check('「我的捐赠」页能打开', mp.status === 200 && (await mp.text()).includes('donor.js'));
      await post('/api/center/login', { password: 'smoke-pass' });
    }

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
    check('没开体验入口：/api/pub/try 只说没开', (await get('/api/pub/try')).json.on === false);
    await post('/api/pub/try/center', {}, { expect: 404 });
    check('没开体验入口：不用密码进中心的接口不存在', true);
    BASE = BASE_A;

    // 服务 C：老库（批次表没有收件三列）自动加列，原有数据还在
    console.log('老库自动加列');
    const { DatabaseSync: DS } = require('node:sqlite');
    const old = new DS(path.join(dataDirC, 'canteen.db'));
    old.exec(`CREATE TABLE canteens (id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL, village TEXT NOT NULL, address TEXT NOT NULL, phone_enc TEXT, conversions TEXT NOT NULL DEFAULT '[]');
      CREATE TABLE batches (id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, code TEXT NOT NULL, canteen_id INTEGER NOT NULL, round INTEGER NOT NULL DEFAULT 1, collect_date TEXT NOT NULL, beneficiaries TEXT,
        demand TEXT NOT NULL, arrive_window TEXT, deadline TEXT, pledge_status TEXT NOT NULL DEFAULT '进行中', status TEXT NOT NULL DEFAULT '进行中', published_at TEXT NOT NULL);
      INSERT INTO canteens (name, short, village, address) VALUES ('柳溪村长辈食堂', '柳溪', '柳溪村', '某某县某某镇柳溪村村委会');
      INSERT INTO batches (slug, code, canteen_id, collect_date, beneficiaries, demand, published_at) VALUES ('oldbatch01', '柳溪1120', 1, '2026-11-20', '30', '[{"name":"油","qty":3,"unit":"桶"}]', '2026-11-20T02:00:00.000Z');`);
    old.close();
    for (let round = 1; round <= 2; round++) {
      BASE = `http://127.0.0.1:${PORT_C}`; cookie = '';
      const srvC = startServer(PORT_C, dataDirC, {});
      try {
        await waitUp(BASE);
        const ob = (await get('/api/pub/batch/oldbatch01')).json;
        check(`老库第 ${round} 次启动：原来的批次还在，公开接口正常，${round === 1 ? '收件信息空着' : '补填的收件信息也还在'}`, ob.code === '柳溪1120' && ob.beneficiaries === '30' && ob.demand[0].qty === 3 &&
          (round === 1 ? ob.recipient === null : ob.recipient.address === '某某镇示意服务点') && ob.kind === '日常' && ob.title === null, JSON.stringify(ob).slice(0, 200));
        if (round === 1) {
          await post('/api/center/login', { password: 'smoke-pass' });
          await post('/api/center/batch/1/recv', { name: '示意', phone: '13800000000', address: '某某镇示意服务点' });
          check('老批次补填收件信息后公开页能看到', (await get('/api/pub/batch/oldbatch01')).json.recipient.address === '某某镇示意服务点');
        }
      } finally { srvC.kill(); await new Promise(r => srvC.on('exit', r)); }
    }
    const cdb = new DS(path.join(dataDirC, 'canteen.db'));
    const cols = cdb.prepare('PRAGMA table_info(batches)').all().map(c => c.name);
    check('老库的批次表加上了收件三列和任务三列（日常 / 特殊、标题、缘由），原来的列都在', ['recv_name', 'recv_phone', 'recv_address', 'kind', 'title', 'story', 'slug', 'demand', 'published_at'].every(c => cols.includes(c)) && cdb.prepare('SELECT COUNT(*) n FROM batches').get().n === 1);
    check('老库原来的批次算日常筹物', cdb.prepare('SELECT kind FROM batches').get().kind === '日常');
    cdb.close();
    BASE = BASE_A;

    console.log('体验入口（演示版开着）和查重');
    cookie = '';
    const tr = (await get('/api/pub/try')).json;
    check('体验入口给出一位志愿者的链接，链接能用', tr.on && tr.volunteer && /^\/v\/[\w-]+$/.test(tr.volunteer.path) && (await get('/api/vol/me', { token: tr.volunteer.path.slice(3) })).status === 200, JSON.stringify(tr));
    await get('/api/center/overview', { expect: 401 });
    await post('/api/pub/try/center', {});
    check('体验入口：不用密码进中心', (await get('/api/center/overview')).status === 200);
    cookie = '';
    const again = (await post(`/api/pub/batch/${slug}/register`, { photoIds: [], card: { packages: [{ ...S05[0], waybill: '4320587963420' }], items: [] }, name: '示意', tail: '' }, { ip: '198.51.100.60' })).json;
    check('同一驿站同一取件码、运单号不一样：算新包裹进「待取」，不并进已取的旧包裹', again.packages.length === 1 && again.packages[0].id !== pA.id && again.packages[0].status === '待取', JSON.stringify(again.packages));
    const same = (await post(`/api/pub/batch/${slug}/register`, { photoIds: [], card: { packages: [{ ...S05[0], waybill: null }], items: [] }, name: '示意', tail: '' }, { ip: '198.51.100.61' })).json;
    check('只有取件码和取件点、没写运单号：照旧认成同一个包裹', same.packages[0].id === pA.id, JSON.stringify(same.packages));

    console.log('正常件：登记没写数量的不算');
    const nq = (await post(`/api/pub/batch/${slug}/register`, { photoIds: [], card: { packages: [{ courier: '圆通速递', waybill: 'YT0000000888', pickup_code: '9-9-0888', pickup_place: '柳溪村便民驿站', arrival_text: '今天 10:00' }], items: [{ name: '挂面', qty: '', unit: '箱' }] }, name: '示意', tail: '' }, { ip: '198.51.100.62' })).json.packages[0];
    await post(`/api/vol/pkg/${nq.id}/picked`, {}, { token: volToken });
    const gq = (await post('/api/vol/photo', { kind: 'goods', image: JPEG, packageId: nq.id }, { token: volToken })).json.photoId;
    await post(`/api/vol/pkg/${nq.id}/count`, { goodsPhotoIds: [gq], items: [{ name: '挂面', qty: 3, unit: '箱' }] }, { token: volToken });
    await post('/api/vol/trip/confirm', { confirmerName: '厨房某某（示意）', dissent: {} }, { token: volToken });
    await post('/api/pub/try/center', {});
    const nqd = (await get(`/api/center/batch/${nb.id}`)).json.packages.find(p => p.id === nq.id);
    check('登记没写数量：清点填几都不标「对不上」，但也不算正常件，不进一次核对', nqd.status === '已清点' && !nqd.flags.length && nqd.normal === false, JSON.stringify(nqd));
    check('硬塞进一次核对也会被挡回', (await post(`/api/center/batch/${nb.id}/verify-normal`, { ids: [nq.id] }, { expect: 409 })).status === 409);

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
    fs.rmSync(dataDirC, { recursive: true, force: true });
  }
  console.log(`\n${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.log('✗ ' + e.message); for (const d of [dataDir, dataDirB, dataDirC]) fs.rmSync(d, { recursive: true, force: true }); process.exit(1); });

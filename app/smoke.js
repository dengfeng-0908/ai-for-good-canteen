// 冒烟测试：起一个临时服务（临时数据目录、不配智谱密钥），经接口把 PRD 第 11 节 6 步走一遍，再查隐私和硬规矩。
// 运行：cd app && npm run smoke
// 包裹信息是照 samples/ 里的示意图「手动填写」的（没配识别服务时的路），不读 truth.json。
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-smoke-'));
// 1×1 的 JPEG，当作「压缩过的截图 / 照片」。识别服务没配，图的内容用不上
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

let pass = 0, fail = 0;
function check(name, ok, extra) {
  if (ok) { pass++; console.log(`  ✓ ${name}`); } else { fail++; console.log(`  ✗ ${name}${extra ? '  ' + extra : ''}`); }
}
let cookie = '';
async function call(method, url, body, { token, expect = 200 } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (token) headers['X-Token'] = token;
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

function privacyCheck(label, text) {
  const codes = ALL_CODES.filter(c => text.includes(c));
  check(`${label}：没有取件码`, !codes.length, codes.join(','));
  const wb = FULL_WAYBILLS.filter(w => text.includes(w));
  check(`${label}：没有完整运单号`, !wb.length, wb.join(','));
  check(`${label}：没有手机号`, !text.includes(VOL_PHONE) && !/1\d{10}/.test(text));
  check(`${label}：没有捐赠人手机尾号`, !text.includes(DONOR_TAIL));
}

async function main() {
  const env = { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, CENTER_PASSWORD: 'smoke-pass', DATA_SECRET: 'smoke-secret', PUBLIC_BASE_URL: BASE };
  delete env.ZHIPU_API_KEY;
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  try {
    for (let i = 0; i < 50; i++) { try { await get('/healthz'); break; } catch { await new Promise(r => setTimeout(r, 100)); } }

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
    check('群里文字：没配识别服务时提示手动填写', cp.kind === 'chat' && cp.error === '识别服务未配置，请手动填写');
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
    const rec = await post(`/api/pub/batch/${slug}/recognize`, { photoIds: [ph] }, { expect: 503 });
    check('没配密钥：识别按钮提示「识别服务未配置，请手动填写」', rec.json.error === '识别服务未配置，请手动填写');
    const reg = (await post(`/api/pub/batch/${slug}/register`, { photoIds: [ph], card: { packages: S05, items: S05_ITEMS }, name: '小鹿', anonymous: false, tail: DONOR_TAIL })).json;
    check('登记出 2 个包裹，都进「待取」', reg.packages.length === 2 && reg.packages.every(p => p.status === '待取'));
    privacyCheck('登记回执接口', JSON.stringify(reg));

    console.log('第 3 步：志愿者看待取件，传 s06、s07 取件短信，点「已取」');
    await get('/api/vol/me', { token: 'bad-token', expect: 401 });
    const smsPh = (await post('/api/vol/photo', { kind: 'sms', image: JPEG }, { token: volToken })).json.photoId;
    await post('/api/vol/recognize', { photoId: smsPh }, { token: volToken, expect: 503 });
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
    check('品名按登记带出来', tA.items.length === 1 && tA.items[0].name === '压榨一级花生油');
    await post(`/api/vol/pkg/${pA.id}/count-start`, {}, { token: volToken });
    const label = (await post('/api/vol/photo', { kind: 'label', image: JPEG, packageId: pA.id }, { token: volToken })).json.photoId;
    const goods = (await post('/api/vol/photo', { kind: 'goods', image: JPEG, packageId: pA.id }, { token: volToken })).json.photoId;
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [], items: [{ name: '压榨一级花生油', qty: 2, unit: '桶' }] }, { token: volToken, expect: 400 });
    check('没拍物资照片不能提交', true);
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: '', unit: '桶' }] }, { token: volToken, expect: 400 });
    check('数量没填不能提交', true);
    await post(`/api/vol/pkg/${pA.id}/count`, { labelPhotoId: label, goodsPhotoIds: [goods], items: [{ name: '压榨一级花生油', qty: 1, unit: '桶', spec: '5L' }] }, { token: volToken, expect: 400 });
    check('和登记对不上又没选原因，不能提交', true);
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

    console.log('第 6 步：公开进度页；输入手机尾号找回第 2 步的包裹');
    cookie = '';
    const pub = await get(`/api/pub/batch/${slug}`);
    privacyCheck('公开进度页接口', pub.text);
    const pubA = pub.json.packages.find(p => p.id === pA.id);
    check('公开页能看到尾号、走到哪一步、核对过的清点数', pubA && pubA.tail === '3421' && pubA.status === '核对过' && pubA.counted[0].qty === 1);
    check('公开页称呼显示「小鹿」，没核对的包裹不显示清点数', pubA.who === '小鹿' && pub.json.packages.filter(p => p.status !== '核对过').every(p => !('counted' in p)));
    check('公开页「到了」只算核对过的：油 1 桶', pub.json.demand.find(d => d.name === '油').arrived === 1);
    check('公开页的认捐只给合计，不给捐赠人名称', !pub.text.includes('阿May') && !pub.text.includes('大橙子'));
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
    if (log) console.log('--- 服务日志 ---\n' + log.slice(-2000));
  } finally {
    srv.kill();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\n${pass} 项通过，${fail} 项失败`);
  process.exit(fail ? 1 : 0);
}
main();

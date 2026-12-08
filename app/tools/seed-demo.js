// 造演示数据：往一个「空的」实例里经接口造出一批「柳溪1201」，各种情况都有，供演示和截图用。
// 另加两家示意食堂：青山（正缺柳溪已经筹满的鸡蛋，演示「去看看别家」）、云岭（一批已经核对完的历史，演示各食堂累计和到货清单；网上认捐筹满）。
// 再加一家松坪（造的村名）发一批特殊任务「新食堂开业」，带一条网上认捐：募捐广场首屏有特殊任务、有日常，底下收着筹满、截止的。
// 食堂经中心的「加一家食堂」接口加，和别的数据一样只走接口，不直接写库（种子也可能对着别的机器上的实例跑）。
// 数据只用 samples/ 里的示意图和文字（包裹信息照 samples/truth.json 手抄，脚本不读它）。
//
// 用法（先另起一个临时实例：另开端口、临时数据目录）：
//   node tools/seed-demo.js --base http://127.0.0.1:3120 --password <中心密码>
//   也可以用环境变量 SEED_BASE、CENTER_PASSWORD。
// 实例里已经有批次就不造，免得写进在用的数据。
// 照片：samples/ 里是 PNG，服务只收 JPEG，脚本用 sips（macOS 自带）或 ImageMagick 转；都没有就停。
// 取件短信上的到站时间写的是「12月3日」这类日期，「到站超过 3 天」按 2026-12 演示期算；别的日子跑，天数会不同。
// 物资照片：samples/ 里没有拆箱照片，用 s10、s11（到货清单截图）代替，都标着「示意」。
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const BASE = (arg('--base') || process.env.SEED_BASE || '').replace(/\/$/, '');
const PASSWORD = arg('--password') || process.env.CENTER_PASSWORD;
if (!BASE || !PASSWORD) { console.error('用法：node tools/seed-demo.js --base http://127.0.0.1:3120 --password <中心密码>'); process.exit(1); }
const SAMPLES = path.join(__dirname, '..', '..', 'samples');
const APP_PUBLIC = path.join(__dirname, '..', 'public');

// ---------- 图片：PNG 转 JPEG（长边不超过 1600，和手机上压缩的一样） ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-seed-'));
const has = cmd => { try { execFileSync('which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };
const CONVERT = has('sips') ? 'sips' : has('magick') ? 'magick' : has('convert') ? 'convert' : null;
function jpeg(name) {
  if (!CONVERT) throw new Error('没有 sips 或 ImageMagick，转不了示意图（在 Mac 上跑，或装 ImageMagick）');
  const src = path.join(SAMPLES, 'images', `${name}.png`); const out = path.join(tmp, `${name}.jpg`);
  if (CONVERT === 'sips') execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '75', '-Z', '1600', src, '--out', out], { stdio: 'ignore' });
  else execFileSync(CONVERT, [src, '-resize', '1600x1600>', '-quality', '75', out], { stdio: 'ignore' });
  return 'data:image/jpeg;base64,' + fs.readFileSync(out).toString('base64');
}

// ---------- 接口 ----------
// 中心和捐赠人分开带 cookie：捐赠人的请求不能带中心的登录，不然会记成「中心转入」
const jar = { center: '', donor: '' };
async function call(method, url, body, { who = 'center', token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (who !== 'vol' && jar[who]) headers.Cookie = jar[who];
  if (token) headers['X-Token'] = token;
  const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc && who !== 'vol') jar[who] = sc.split(';')[0];
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}
const C = { get: u => call('GET', u), post: (u, b) => call('POST', u, b) };
const P = { get: u => call('GET', u, null, { who: 'donor' }), post: (u, b) => call('POST', u, b, { who: 'donor' }) };
const VV = t => ({ get: u => call('GET', u, null, { who: 'vol', token: t }), post: (u, b) => call('POST', u, b, { who: 'vol', token: t }) });
let VT = '';
const V = { get: u => VV(VT).get(u), post: (u, b) => VV(VT).post(u, b) };

// ---------- 照 samples/ 示意图写的包裹 ----------
// s05 订单列表：小鹿寄的两个包裹
const S05 = [
  { courier: '韵达快递', waybill: '4320587963421', pickup_code: '12-4-3315', pickup_place: '柳溪村便民驿站', arrival_text: '昨天 16:23' },
  { courier: '申通快递', waybill: '772039584716205', pickup_code: '8-2-1093', pickup_place: '某某镇快递超市', arrival_text: '今天 14:09' },
];
const S05_ITEMS = [
  { name: '压榨一级花生油', qty: '2', unit: '桶', spec: '5L', pkg: 0 },
  { name: '东北大米', qty: '1', unit: '袋', spec: '10kg', pkg: 1 },
  { name: '农家土鸡蛋', qty: '1', unit: '盒', spec: '30枚装', pkg: 1 },
];
// s02 驿站通知：九月寄的两个包裹（只有取件码，没有运单号）
const S02 = [
  { courier: '韵达快递', waybill: null, pickup_code: '12-4-2081', pickup_place: '某某镇便民驿站', arrival_text: null },
  { courier: '申通快递', waybill: null, pickup_code: 'A12-3-015', pickup_place: '石桥村智能快递柜', arrival_text: '今天 09:12' },
];
const S02_ITEMS = [
  { name: '压榨菜籽油', qty: '2', unit: '桶', spec: '5L', pkg: 0 },
  { name: '农家土鸡蛋', qty: '1', unit: '盒', spec: '30枚', pkg: 1 },
];
// s01 驿站通知：匿名捐赠人寄的大米
const S01 = [{ courier: '中通快递', waybill: null, pickup_code: '12-3-0417', pickup_place: '某某镇便民驿站', arrival_text: null }];
const S01_ITEMS = [{ name: '东北珍珠大米', qty: '1', unit: '袋', spec: '10kg', pkg: 0 }];
// s15 物流详情：还在路上（只填了快递公司和运单号），收货地写的是桃源村 → 批次待定
const S15 = [{ courier: '极兔速递', waybill: 'JT5203817466250', dest: '桃源村长辈食堂' }];
const S15_ITEMS = [{ name: '农家土鸡蛋', qty: '2', unit: '盒', spec: '30枚装', pkg: 0 }];
// s04 物流详情：大橙子先登记了运单号（在路上），志愿者后来传的到站信息并进来，12-02 到站，没人取
const S04_REG = [{ courier: '中通快递', waybill: '78512063984417' }];
const S04_ITEMS = [{ name: '挂面', qty: '2', unit: '箱', spec: '每箱6斤', pkg: 0 }];
const S04_SMS = [{ courier: '中通快递', waybill: '78512063984417', pickup_code: null, pickup_place: '石桥村小卖部快递点', arrival_text: '12-02 11:08' }];
// s06、s07 取件短信：志愿者传的，没人登记 → 待认领
const S06 = [
  { courier: '申通快递', waybill: '尾号6372', pickup_code: '12-4-5021', pickup_place: '石桥村韵达快递超市', arrival_text: '12月4日 10:21' },
  { courier: '申通快递', waybill: '尾号1945', pickup_code: '12-4-5088', pickup_place: '石桥村韵达快递超市', arrival_text: '12月4日 16:47' },
];
const S07 = [
  { courier: '中通快递', waybill: null, pickup_code: '802371', pickup_place: '柳溪村村委会智能柜 3 号柜', arrival_text: '12月3日 18:05' },
  { courier: '极兔速递', waybill: '尾号4417', pickup_code: null, pickup_place: '桃源村代收点（村口小卖部）', arrival_text: '12月4日 09:40' },
];

async function register(slug, shot, card, who) {
  const photoIds = shot ? [(await P.post(`/api/pub/batch/${slug}/photo`, { image: jpeg(shot) })).photoId] : [];
  return P.post(`/api/pub/batch/${slug}/register`, { photoIds, card, ...who });
}

async function main() {
  console.log(`往 ${BASE} 造演示数据（照片转换：${CONVERT || '没有'}）`);
  if (!CONVERT) throw new Error('没有 sips 或 ImageMagick，转不了示意图');
  await C.post('/api/center/login', { password: PASSWORD });
  if ((await C.get('/api/center/overview')).batches.length) throw new Error('这个实例里已经有批次了。种子脚本只往空实例里造，请另起一个临时实例');
  const canteen = (await C.get('/api/center/canteens'))[0];

  // 中心：志愿者链接、发布一批、导入接龙（表格 + 群里文字）
  const vol = await C.post('/api/center/volunteers', { canteenId: canteen.id, name: '王老师（示意）', phone: '13800000000' });
  VT = vol.link.split('/v/')[1];
  // 收件信息：示意的服务点地址、全零号码
  const nb = await C.post('/api/center/batches', { canteenId: canteen.id, collectDate: '2026-12-01', beneficiaries: '36', arriveWindow: '12月3日—12月8日', deadline: '12月5日',
    recv: { name: '王老师（示意）', phone: '13800000000', address: '某某县某某镇柳溪村便民服务站（示意）' },
    demand: [{ name: '油', qty: 5, unit: '桶' }, { name: '米', qty: 200, unit: '斤' }, { name: '鸡蛋', qty: 300, unit: '枚' }] });
  const slug = nb.link.split('/b/')[1];
  const sheet = fs.readFileSync(path.join(APP_PUBLIC, 'demo/s13_sheet.tsv'), 'utf8');
  const pv = await C.post(`/api/center/batch/${nb.id}/import/preview`, { text: sheet });
  const g = pv.groups.find(x => x.matchesBatch);
  await C.post(`/api/center/batch/${nb.id}/import/commit`, { source: 'table', rows: g.rows, removeIds: [], newDemand: g.newDemand });
  // s14 群聊：识别服务不一定开着，这里直接按 s14 的原话写成确认过的两条
  await C.post(`/api/center/batch/${nb.id}/import/commit`, { source: 'chat', rows: [
    { donor: '小鹿', item: '菜籽油', qty_raw: '两桶', qty: 2, unit: '桶', change: '新增', raw_line: '小鹿：已买两桶菜籽油 @长辈食堂中心' },
    { donor: '阿May', item: '大米', qty_raw: '2 袋', qty: 2, unit: '袋', change: '新增', raw_line: '阿May：我下单了大米 2 袋，寄柳溪村的' }] });
  // 筹物通知已经发到群里
  const notice = (await C.get('/api/center/drafts')).find(d => d.kind === '筹物通知');
  await C.post(`/api/center/draft/${notice.id}/sent`, {});
  console.log(`  发布 ${nb.code}，导入认捐`);

  // 捐赠人登记：接龙表里有的人选「认捐过」；匿名寄大米的那位没接龙，选「没有，直接买的」，登记的 1 袋大米算进认捐进度
  const xiaolu = await register(slug, 's05_orders_pending', { packages: S05, items: S05_ITEMS }, { name: '小鹿', anonymous: false, tail: '5678', pledgedBefore: true });
  const jiuyue = await register(slug, 's02_station_list', { packages: S02, items: S02_ITEMS }, { name: '九月', anonymous: false, tail: '2468', pledgedBefore: true });
  const anon = await register(slug, 's01_station_card', { packages: S01, items: S01_ITEMS }, { name: '', anonymous: true, tail: '', pledgedBefore: false });
  await register(slug, 's15_logistics_signed', { packages: S15, items: S15_ITEMS }, { name: '', anonymous: true, tail: '', note: '两盒鸡蛋，30 枚一盒', pledgedBefore: true });
  await register(slug, null, { packages: S04_REG, items: S04_ITEMS }, { name: '大橙子', anonymous: false, tail: '', pledgedBefore: true });
  console.log('  5 位捐赠人登记了 7 个包裹');

  // 志愿者：传取件短信（s06、s07、s04），到驿站取件
  const sms = await V.post('/api/vol/photo', { kind: 'sms', image: jpeg('s06_sms_pickup_code') });
  await V.post('/api/vol/sms', { photoId: sms.photoId, packages: S06 });
  const sms7 = await V.post('/api/vol/photo', { kind: 'sms', image: jpeg('s07_sms_locker_tail') });
  await V.post('/api/vol/sms', { photoId: sms7.photoId, packages: S07 });
  await V.post('/api/vol/sms', { packages: S04_SMS });
  const all = (await V.get('/api/vol/pickups')).groups.flatMap(x => x.items);
  const byCode = c => all.find(p => p.pickup_code === c);
  const [pA, pB] = [byCode(S05[0].pickup_code), byCode(S05[1].pickup_code)];
  for (const p of [pA, pB, byCode(S02[0].pickup_code), byCode(S01[0].pickup_code)]) await V.post(`/api/vol/pkg/${p.id}/picked`, {});
  await V.post(`/api/vol/pkg/${byCode(S06[1].pickup_code).id}/notfound`, { note: '驿站说没看到这个件' });
  console.log('  志愿者传了 3 张取件短信，取了 4 个包裹，报了 1 个没找到');

  // 在食堂清点 s05 的两个包裹：花生油少一桶；食堂确认
  async function count(p, label, goodsShot, items) {
    await V.post(`/api/vol/pkg/${p.id}/count-start`, {});
    const lb = await V.post('/api/vol/photo', { kind: 'label', image: jpeg(label), packageId: p.id });
    const gd = await V.post('/api/vol/photo', { kind: 'goods', image: jpeg(goodsShot), packageId: p.id });
    await V.post(`/api/vol/pkg/${p.id}/count`, { labelPhotoId: lb.photoId, waybillRead: p.waybill, goodsPhotoIds: [gd.photoId], items });
    return gd.photoId;
  }
  await count(pA, 's08_label_flat', 's11_arrival_list_messy', [{ name: '压榨一级花生油', qty: 1, unit: '桶', spec: '5L', reason: '少了', reasonNote: '箱子里只有一桶' }]);
  const goodsB = await count(pB, 's09_label_handwriting', 's10_arrival_list', [{ name: '东北大米', qty: 1, unit: '袋', spec: '10kg' }, { name: '农家土鸡蛋', qty: 1, unit: '盒', spec: '30枚装' }]);
  await V.post('/api/vol/trip/confirm', { confirmerName: '厨房某某（示意）', dissent: {} });
  console.log('  清点 2 个包裹（花生油少一桶），食堂确认');

  // 中心核对 s05 的第二个包裹，勾物资照片公开 → 回执草稿
  const d = await C.get(`/api/center/pkg/${pB.id}`);
  await C.post(`/api/center/pkg/${pB.id}/verify`, { batchId: nb.id, registrationId: d.pkg.registration_id, publicPhotoIds: [goodsB], keepMismatch: false, conclusion: '' });
  console.log('  中心核对 1 个包裹，出了回执草稿');

  // 另两家示意食堂
  const cs = await C.get('/api/center/canteens');
  const ensureCanteen = async c => (cs.find(x => x.name === c.name) || await C.post('/api/center/canteens', c)).id;
  // 青山：在筹，正缺鸡蛋（柳溪那批鸡蛋已经筹满）
  const qs = await ensureCanteen({ name: '青山村长辈食堂', short: '青山', village: '青山村', address: '某某县某某镇青山村便民服务点（示意）' });
  await C.post('/api/center/volunteers', { canteenId: qs, name: '李老师（示意）', phone: '13900000000' });
  const qb = await C.post('/api/center/batches', { canteenId: qs, collectDate: '2026-12-05', beneficiaries: '40', arriveWindow: '12月8日—12月12日', deadline: '12月9日',
    demand: [{ name: '鸡蛋', qty: 240, unit: '枚' }, { name: '米', qty: 150, unit: '斤' }] });
  // 云岭：11 月的一批，两个包裹都清点、核对过了（自动出到货清单）
  const yl = await ensureCanteen({ name: '云岭村长辈食堂', short: '云岭', village: '云岭村', address: '某某县某某镇云岭村便民服务点（示意）' });
  const ylVol = await C.post('/api/center/volunteers', { canteenId: yl, name: '赵老师（示意）', phone: '13700000000' });
  const YV = VV(ylVol.link.split('/v/')[1]);
  const yb = await C.post('/api/center/batches', { canteenId: yl, collectDate: '2026-11-20', beneficiaries: '28', demand: [{ name: '油', qty: 4, unit: '桶' }, { name: '米', qty: 4, unit: '袋' }] });
  const ys = yb.link.split('/b/')[1];
  for (const d of (await C.get('/api/center/drafts')).filter(x => x.kind === '筹物通知' && !x.sent_at && x.code === yb.code)) await C.post(`/api/center/draft/${d.id}/sent`, {});
  const shan = await register(ys, null, { packages: [
    { courier: '中通快递', waybill: 'ZT0000000101', pickup_code: '11-2-0101', pickup_place: '云岭村便民驿站', arrival_text: '11月22日 10:30' },
    { courier: '韵达快递', waybill: 'YD0000000102', pickup_code: '11-2-0102', pickup_place: '云岭村便民驿站', arrival_text: '11月22日 15:10' }],
  items: [{ name: '菜籽油', qty: '2', unit: '桶', spec: '5L', pkg: 0 }, { name: '大米', qty: '2', unit: '袋', spec: '10kg', pkg: 1 }] }, { name: '山茶', anonymous: false, tail: '' });
  const ylItems = [[{ name: '菜籽油', qty: 2, unit: '桶', spec: '5L' }], [{ name: '大米', qty: 2, unit: '袋', spec: '10kg' }]];
  const ylGoods = [];
  for (const [i, p] of shan.packages.entries()) {
    await YV.post(`/api/vol/pkg/${p.id}/picked`, {});
    const gd = await YV.post('/api/vol/photo', { kind: 'goods', image: jpeg('s10_arrival_list'), packageId: p.id });
    await YV.post(`/api/vol/pkg/${p.id}/count`, { goodsPhotoIds: [gd.photoId], items: ylItems[i] });
    ylGoods.push(gd.photoId);
  }
  await YV.post('/api/vol/trip/confirm', { confirmerName: '云岭厨房（示意）', dissent: {} });
  for (const [i, p] of shan.packages.entries()) {
    const d2 = await C.get(`/api/center/pkg/${p.id}`);
    await C.post(`/api/center/pkg/${p.id}/verify`, { batchId: yb.id, registrationId: d2.pkg.registration_id, publicPhotoIds: [ylGoods[i]] });
  }
  // 云岭那批由网上认捐筹满（广场上收进「已经筹满」）
  await P.post(`/api/pub/batch/${ys}/pledge`, { demandIdx: 0, qty: 4, name: '山茶' });
  await P.post(`/api/pub/batch/${ys}/pledge`, { demandIdx: 1, qty: 4, name: '山茶' });
  // 上个月办完的一批：认满以后补上过去的截止日期，免得占广场首屏（先补的话上面两笔认捐会被拒）
  await C.post(`/api/center/batch/${yb.id}/meta`, { kind: '日常', deadline: '2026-11-25' });
  console.log(`  另加两家示意食堂：${qb.code}（缺鸡蛋），${yb.code}（2 个包裹已核对，出了到货清单，网上认捐筹满）`);

  // 松坪：特殊任务，截止日期按跑的这天往后 10 天（北京时间），广场上排最前
  const sp = await ensureCanteen({ name: '松坪村长辈食堂', short: '松坪', village: '松坪村', address: '某某县某某镇松坪村便民服务点（示意）' });
  const day = n => new Date(Date.now() + 8 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
  const spb = await C.post('/api/center/batches', { canteenId: sp, collectDate: day(0), beneficiaries: '22', arriveWindow: '下周内', deadline: day(10),
    kind: '特殊', title: '新食堂开业：先备齐调料和大米', story: '松坪村 22 位长辈下周起在村里吃上热饭，厨房还缺调料和米。',
    recv: { name: '周老师（示意）', phone: '13600000000', address: '某某县某某镇松坪村便民服务点（示意）' },
    demand: [{ name: '米', qty: 100, unit: '斤' }, { name: '食用油', qty: 4, unit: '桶' }, { name: '酱油', qty: 6, unit: '瓶' }, { name: '盐', qty: 10, unit: '袋' }] });
  const sps = spb.link.split('/b/')[1];
  await P.post(`/api/pub/batch/${sps}/pledge`, { demandIdx: 2, qty: 2, name: '小麦' });
  console.log(`  特殊任务 ${spb.code}「新食堂开业」，网上认捐 1 条`);

  const o = await C.get('/api/center/overview');
  console.log(`\n清单：没人取 ${o.lists.noPickup}，待认领 ${o.lists.unclaimed}，数量对不上 ${o.lists.mismatch}`);
  console.log(`中心：${BASE}/c/`);
  console.log(`志愿者：${vol.link}`);
  console.log(`捐赠人（批次页）：${nb.link}`);
  console.log(`捐赠人「我登记的包裹」：在批次页的 localStorage 里放 canteen.tokens.${slug} = ${JSON.stringify([xiaolu.donorToken])}；或用尾号 5678 找回`);
  console.log(JSON.stringify({ volToken: VT, slug, batchId: nb.id, qsSlug: qb.link.split('/b/')[1], ylSlug: ys, ylBatchId: yb.id, spSlug: sps, spBatchId: spb.id, donorToken: xiaolu.donorToken, jiuyueToken: jiuyue.donorToken, anonToken: anon.donorToken, pkgA: pA.id, pkgB: pB.id }));
}

main().catch(e => { console.error('✗ ' + e.message); process.exitCode = 1; }).finally(() => fs.rmSync(tmp, { recursive: true, force: true }));

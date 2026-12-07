// 验收自查：抽 10 笔对账、合规扫描、三份改写样例（入库单 / 回执 / 累计公示）。
// 对应机构讲解 PPT 的硬指标「抽 10 笔对账，公示数和实收数对得上，对不上的要能指出差在哪一笔」，
// 以及交付物里的「合规扫描」「三份改写样例」。
// 做法：起一个临时实例（临时端口、临时数据目录），用 tools/seed-demo.js 造和线上同一套示意数据，
// 再照下面的示意剧本把柳溪1201 剩下的包裹取件、清点、核对；然后抽 10 笔逐笔对，
// 把累计公示里的数和逐笔加总比，把对外的文字、公开接口和导出表格扫一遍。结果写成 Markdown。
// 运行（在 Mac 上，造数据要 sips）：cd app && node tools/acceptance.js --out ../docs/test/acceptance-YYYYMMDD.md
'use strict';
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const OUT = arg('--out');
const PORT = 3189, BASE = `http://127.0.0.1:${PORT}`, PW = 'acceptance-pass';
const PUBLIC = 'https://canteen-demo.duckdns.org';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'canteen-acc-'));

// 物资照片：用 samples/ 里的示意图转 JPEG（服务只收 JPEG），和造数据脚本一样用 sips
function sampleJpeg(name) {
  const out = path.join(dataDir, `${name}.jpg`);
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '-Z', '800', path.join(__dirname, '../../samples/images', `${name}.png`), '--out', out], { stdio: 'ignore' });
  return 'data:image/jpeg;base64,' + fs.readFileSync(out).toString('base64');
}

// ---------- 接口（中心、捐赠人分开带 cookie；志愿者带令牌） ----------
const jar = { center: '', donor: '' };
async function call(method, url, body, { who = 'center', token, raw = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (who !== 'vol' && jar[who]) headers.Cookie = jar[who];
  if (token) headers['X-Token'] = token;
  const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const sc = res.headers.get('set-cookie'); if (sc && who !== 'vol') jar[who] = sc.split(';')[0];
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status} ${text.slice(0, 200)}`);
  return raw ? text : text ? JSON.parse(text) : null;
}
const C = { get: u => call('GET', u), post: (u, b) => call('POST', u, b || {}), text: u => call('GET', u, null, { raw: true }) };
const P = { get: u => call('GET', u, null, { who: 'donor' }), post: (u, b) => call('POST', u, b || {}, { who: 'donor' }) };
let VT = '';
const V = { get: u => call('GET', u, null, { who: 'vol', token: VT }), post: (u, b) => call('POST', u, b || {}, { who: 'vol', token: VT }) };

// ---------- 记结果 ----------
const checks = [];
const check = (name, ok, extra = '') => { checks.push({ name, ok: !!ok, extra }); console.log(`  ${ok ? '✓' : '✗'} ${name}${!ok && extra ? '  ' + extra : ''}`); };
const fmt = it => `${it.name} ${it.qty ?? '?'} ${it.unit || ''}${it.spec ? `（${it.spec}）` : ''}`.replace(/\s+/g, ' ').trim();
const fmtList = items => (items && items.length ? items.map(fmt).join('、') : '—');
// 品名归到需求行：自己写一份，不用系统里的匹配函数，好拿来对系统算的数
function demandOf(name, demand) {
  const n = String(name || '');
  const want = /酱油/.test(n) ? '酱油' : /油/.test(n) ? '油' : /米/.test(n) ? '米' : /蛋/.test(n) ? '鸡蛋' : null;
  return want ? demand.findIndex(d => d.name === want || (want === '油' && d.name === '食用油')) : -1;
}

async function main() {
  console.log(`起临时实例 ${BASE}（数据目录 ${dataDir}）`);
  const srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, CENTER_PASSWORD: PW, DATA_SECRET: 'acceptance-secret', PUBLIC_BASE_URL: PUBLIC, WB_ENDPOINT: '', WB_PUBLISHABLE_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => { log += d; }); srv.stderr.on('data', d => { log += d; });
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(BASE + '/healthz')).ok) break; } catch { /* 还没起来 */ } await new Promise(r => setTimeout(r, 200)); }
    const seedOut = execFileSync(process.execPath, [path.join(__dirname, 'seed-demo.js'), '--base', BASE, '--password', PW], { encoding: 'utf8' });
    const S = JSON.parse(seedOut.trim().split('\n').pop());
    VT = S.volToken;
    await C.post('/api/center/login', { password: PW });
    const IMG = sampleJpeg('s10_arrival_list');

    // ---------- 未取包裹进清单（造完数据、还没开始取件时查） ----------
    // 机构目标：未取包裹进入清单的比例 100%。到站满 3 天还「待取」的都要在「没人取」清单里，所有「待取」的都要在待领取清单表格里
    console.log('未取包裹进清单');
    const allPk = [...new Map((await Promise.all((await C.get('/api/center/overview')).batches.map(b => C.get(`/api/center/batch/${b.id}`)))).flatMap(d => d.packages).map(p => [p.id, p])).values()];
    const waitingPk = allPk.filter(p => p.status === '待取'), duePk = waitingPk.filter(p => p.days >= 3);
    const noPick = (await C.get('/api/center/lists')).noPickup;
    const wRows = (await C.text('/api/center/export/waiting')).replace(/^\uFEFF/, '').trim().split('\n').length - 1;
    const sources = [...new Set(waitingPk.map(p => p.source))];
    check(`到站满 3 天还没人取的 ${duePk.length} 件，全部进「没人取」清单，清单里也没有别的`, duePk.length > 0 && duePk.every(p => noPick.some(x => x.id === p.id)) && noPick.length === duePk.length, `${noPick.length} / ${duePk.length}`);
    check(`「待取」的 ${waitingPk.length} 件全部进待领取清单表格`, wRows === waitingPk.length, `${wRows} / ${waitingPk.length}`);

    // ---------- 示意剧本：柳溪1201 剩下的包裹 ----------
    const lxBatch = await C.get(`/api/center/batch/${S.batchId}`);
    const all = lxBatch.packages;
    const find = (what, f) => { const p = all.find(f); if (!p) throw new Error(`种子数据里找不到：${what}`); return p; };
    const PK = {
      s05a: find('小鹿 花生油', p => p.waybill === '4320587963421'),
      s05b: find('小鹿 大米和鸡蛋', p => p.waybill === '772039584716205'),
      s02a: find('九月 菜籽油', p => (p.items || []).some(i => i.name === '压榨菜籽油')),
      s02b: find('九月 鸡蛋', p => p.pickup_place === '石桥村智能快递柜'),
      s01: find('匿名 大米', p => (p.items || []).some(i => i.name === '东北珍珠大米')),
      s04: find('大橙子 挂面', p => p.waybill === '78512063984417'),
      s07a: find('智能柜里没人登记的件', p => p.pickup_place === '柳溪村村委会智能柜 3 号柜'),
      s06a: find('驿站里没人登记的件', p => p.tail === '6372'),
    };
    // 志愿者去驿站取件（造数据时已经取了 s05 两件、s02a、s01）
    for (const k of ['s02b', 's04', 's07a', 's06a']) await V.post(`/api/vol/pkg/${PK[k].id}/picked`);
    // 第一趟在食堂清点：数出来的和登记的一样，只有挂面少一箱
    async function count(p, items) {
      await V.post(`/api/vol/pkg/${p.id}/count-start`);
      const gd = await V.post('/api/vol/photo', { kind: 'goods', image: IMG, packageId: p.id });
      await V.post(`/api/vol/pkg/${p.id}/count`, { goodsPhotoIds: [gd.photoId], items });
    }
    await count(PK.s02a, [{ name: '压榨菜籽油', qty: 2, unit: '桶', spec: '5L' }]);
    await count(PK.s01, [{ name: '东北珍珠大米', qty: 1, unit: '袋', spec: '10kg' }]);
    await count(PK.s02b, [{ name: '农家土鸡蛋', qty: 1, unit: '盒', spec: '30枚' }]);
    await count(PK.s04, [{ name: '挂面', qty: 1, unit: '箱', spec: '每箱6斤', reason: '少了', reasonNote: '只到了一箱（示意）' }]);
    await count(PK.s07a, [{ name: '食用油', qty: 1, unit: '桶', spec: '5L' }]);
    await V.post('/api/vol/trip/confirm', { confirmerName: '厨房某某（示意）', dissent: {} });
    // 第二趟：一桶油，没人登记，留在「待认领」（油是这一批要的东西：清点了、没核对，公示里不能算进去）
    await count(PK.s06a, [{ name: '食用油', qty: 1, unit: '桶', spec: '5L' }]);
    await V.post('/api/vol/trip/confirm', { confirmerName: '厨房某某（示意）', dissent: {} });

    // 中心核对：有系统推荐的认捐就「用这条」；智能柜那件认领到一条油的认捐；花生油少一桶留在清单里跟进；挂面写结论
    const verify = async (p, extra = {}) => {
      const d = await C.get(`/api/center/pkg/${p.id}`);
      // 有人登记的：推荐里称呼也一样才点「用这条」（像真人那样看一眼）；没人登记的按品类认领，在下面单独传
      const cand = (d.candidates || []).find(c => d.registration && c.donor === d.registration.rawName);
      return C.post(`/api/center/pkg/${p.id}/verify`, { batchId: S.batchId, registrationId: d.pkg.registration_id, pledgeId: cand ? cand.id : undefined, publicPhotoIds: [], keepMismatch: false, conclusion: '', ...extra });
    };
    await verify(PK.s05a, { keepMismatch: true });
    await verify(PK.s02a); await verify(PK.s01); await verify(PK.s02b);
    await verify(PK.s04, { conclusion: '捐赠人回复另一箱分开寄，到了再单独登记（示意）' });
    const d7 = await C.get(`/api/center/pkg/${PK.s07a.id}`);
    const oil = (d7.candidates || [])[0] || d7.pledgeOptions.find(o => o.code === lxBatch.batch.code && /油/.test(o.item) && !/酱油/.test(o.item));
    await verify(PK.s07a, { pledgeId: oil.id });

    // ---------- 1. 抽 10 笔逐笔对 ----------
    console.log('抽 10 笔对账');
    const ylBatch = await C.get(`/api/center/batch/${S.ylBatchId}`);
    const sample = [...['s05a', 's05b', 's02a', 's01', 's02b', 's04', 's07a', 's06a'].map(k => PK[k].id), ...ylBatch.packages.filter(p => p.batch_id === S.ylBatchId).map(p => p.id)];
    check('抽到 10 笔包裹（柳溪1201 八笔、云岭1120 两笔）', sample.length === 10, String(sample.length));
    const rows = [];
    for (const id of sample) {
      const d = await C.get(`/api/center/pkg/${id}`);
      const p = d.pkg, reg = p.items || [], got = d.count ? d.count.items : [];
      const pl = p.pledge_id ? d.pledgeOptions.find(o => o.id === p.pledge_id) : null;
      const diffs = got.map(g => {
        const r = reg.find(x => x.name && (x.name.includes(g.name) || g.name.includes(x.name)));
        if (!r) return null;
        const n = Number(g.qty) - Number(r.qty);
        return n || g.unit !== r.unit ? `${g.name}${n < 0 ? ` 少 ${-n}` : n > 0 ? ` 多 ${n}` : ''} ${g.unit}${g.unit !== r.unit ? '（单位不同）' : ''}` : null;
      }).filter(Boolean);
      const why = [...got.filter(g => g.reason).map(g => `清点：${g.reason}${g.reasonNote ? '，' + g.reasonNote : ''}`),
        d.verification && d.verification.conclusion ? `中心结论：${d.verification.conclusion}` : null,
        d.verification && d.verification.keep_mismatch ? '中心留在「对不上」清单继续跟进' : null,
        p.flags.includes('待认领') ? '对不上任何登记和认捐，进「待认领」' : null].filter(Boolean);
      const inPublic = p.status === '核对过';
      rows.push({ id, code: (await C.get(`/api/center/batch/${p.batch_id}`)).batch.code, label: `${p.courier || '快递'}${p.waybill ? ` 尾号 ${p.tail}` : '（没有运单号）'}`,
        who: p.who || (pl ? `${pl.donor}（认捐）` : '没人登记'), reg: reg.length ? fmtList(reg) : '—', pledge: pl ? `${pl.donor} ${pl.item} ${pl.qty ?? ''} ${pl.unit || ''}`.trim() : '—',
        got: fmtList(got), diff: !got.length ? '—' : diffs.length ? diffs.join('；') : reg.length ? '一致' : '没有登记可比', why: why.join('；') || '—',
        status: p.status, inPublic, unclaimed: p.flags.includes('待认领'), got_items: got, batch_id: p.batch_id, reg_items: reg });
    }
    check('每一笔都清点过、能追到谁寄的（登记或认捐）；追不到的挂在「待认领」、不计入公示', rows.every(r => r.got !== '—' && (r.who !== '没人登记' || (r.unclaimed && !r.inPublic))), JSON.stringify(rows.map(r => [r.label, r.who, r.got])));
    check('差异都写了原因：清点时选了原因，核对时写了结论或留在清单里跟进', rows.filter(r => r.diff !== '一致' && r.diff !== '没有登记可比' && r.diff !== '—').every(r => r.why !== '—'));

    // 累计公示里的数，和逐笔加总比
    const pubChecks = [], notYet = [];
    for (const bid of [S.batchId, S.ylBatchId]) {
      const bd = await C.get(`/api/center/batch/${bid}`);
      const demand = bd.summary.lines.map(l => ({ name: l.name, qty: l.qty, unit: l.unit }));
      const sum = demand.map(() => new Map());
      const short = demand.map(() => []), pending = demand.map(() => []);
      for (const p of bd.packages.filter(x => x.batch_id === bid)) {
        const d = await C.get(`/api/center/pkg/${p.id}`);
        if (p.status === '核对过') {
          for (const g of d.count.items) {
            const i = demandOf(g.name, demand); if (i < 0) continue;
            sum[i].set(g.unit, (sum[i].get(g.unit) || 0) + Number(g.qty));
            const r = (p.items || []).find(x => x.name && (x.name.includes(g.name) || g.name.includes(x.name)));
            if (r && Number(r.qty) > Number(g.qty)) short[i].push(`${p.courier}${p.waybill ? ' 尾号 ' + p.tail : ''}（${p.who || '没人登记'}，${g.name} 少 ${Number(r.qty) - Number(g.qty)} ${g.unit}）`);
          }
        } else {
          for (const r of p.items || []) { const i = demandOf(r.name, demand); if (i >= 0) pending[i].push(`${p.courier}${p.waybill ? ' 尾号 ' + p.tail : ''}（${p.status}，${fmt(r)}）`); }
          // 清点了、还没核对的：记下属于需求品类的实收，下面查公示没把它算进去
          if (p.status === '已清点') for (const g of (await C.get(`/api/center/pkg/${p.id}`)).count.items) {
            const i = demandOf(g.name, demand); if (i >= 0 && g.unit === demand[i].unit) notYet.push({ code: bd.batch.code, i, label: `${p.courier}${p.waybill ? ' 尾号 ' + p.tail : ''} ${g.name} ${g.qty} ${g.unit}`, qty: Number(g.qty) });
          }
        }
      }
      const draft = await C.post(`/api/center/batch/${bid}/summary-draft`);
      const text = (await C.get('/api/center/drafts')).find(x => x.kind === '累计公示' && x.code === bd.batch.code && !x.sent_at).text;
      const segs = text.split('；');
      demand.forEach((L, i) => {
        const seg = segs.find(s => s.includes(`${L.name}需要`)) || '';
        const main = sum[i].get(L.unit) || 0;
        const others = [...sum[i]].filter(([u]) => u !== L.unit);
        // 「另收到」逐件列（单位和需求不同的，不硬换算）：按单位加起来再比
        const got = new Map();
        for (const part of ((/另收到 ([^，]*)/.exec(seg) || [])[1] || '').split('、').filter(Boolean)) {
          const m = /^([\d.]+) ?([^（\s]+)/.exec(part); if (m) got.set(m[2], (got.get(m[2]) || 0) + Number(m[1]));
        }
        const ok = seg.includes(`实收 ${main} ${L.unit}`) && others.length === got.size && others.every(([u, n]) => got.get(u) === n) && bd.summary.lines[i].arrived === main;
        pubChecks.push({ code: bd.batch.code, name: L.name, need: `${L.qty} ${L.unit}`, pledged: `${bd.summary.lines[i].pledged} ${L.unit}`,
          sum: [`${main} ${L.unit}`, ...others.map(([u, n]) => `${n} ${u}`)].join(' + '), seg: seg.replace(/^.*?(实收)/, '$1'), ok,
          where: [...short[i].map(s => '核对后少了：' + s), ...pending[i].map(s => '还没核对：' + s)].join('<br>') || '—' });
        check(`${bd.batch.code} ${L.name}：累计公示写的实收和逐笔加总一致`, ok, `${seg} / 逐笔 ${main} ${L.unit}`);
        for (const x of notYet.filter(x => x.code === bd.batch.code && x.i === i)) Object.assign(x, { main, arrived: bd.summary.lines[i].arrived, inText: seg.includes(`实收 ${main + x.qty} ${L.unit}`) });
      });
      if (draft && draft.id == null) { /* 接口只回 ok */ }
    }
    check('清点了、还没核对的件（属于需求品类）不算进公示：公示的实收只加核对过的', notYet.length > 0 && notYet.every(x => x.arrived === x.main && !x.inText), JSON.stringify(notYet));

    // ---------- 2. 合规扫描 ----------
    console.log('合规扫描');
    const batches = (await C.get('/api/center/overview')).batches;
    const slugs = []; const recvPhones = new Set();
    for (const b of batches) { const bd = await C.get(`/api/center/batch/${b.id}`); slugs.push(bd.batch.slug); if (bd.batch.recv_phone) recvPhones.add(bd.batch.recv_phone); }
    const pub = [['募捐广场', await P.get('/api/pub/plaza')]];
    for (const s of slugs) {
      pub.push([`批次页 ${s}`, await P.get(`/api/pub/batch/${s}`)]);
      pub.push([`筹满推荐 ${s}`, await P.get(`/api/pub/batch/${s}/elsewhere`)]);
    }
    pub.push(['我登记的包裹（小鹿）', await P.post(`/api/pub/batch/${S.slug}/mine`, { tokens: [S.donorToken] })]);
    pub.push(['尾号找回（5678）', await P.post(`/api/pub/batch/${S.slug}/recover`, { tail: '5678' })]);
    const drafts = (await C.get('/api/center/drafts')).map(d => [`草稿：${d.kind}（${d.code || ''}）`, d.text]);
    const exportsList = [];
    for (const l of ['waiting', 'mismatch', 'unclaimed']) exportsList.push([`导出：${l}`, await C.text(`/api/center/export/${l}`)]);
    for (const b of batches) exportsList.push([`导出：全部包裹 ${b.code}`, await C.text(`/api/center/export/packages?batch=${b.id}`)]);
    const PICKUP = ['12-4-3315', '8-2-1093', '12-4-2081', 'A12-3-015', '12-3-0417', '12-4-5021', '12-4-5088', '802371', '11-2-0101', '11-2-0102'];
    const WAYBILL = ['4320587963421', '772039584716205', '78512063984417', 'JT5203817466250', 'ZT0000000101', 'YD0000000102'];
    const TAILS = ['5678', '2468'];
    const PROMISE = ['保证', '承诺', '一定会', '全年', '保障', '确保'];
    const phonesIn = t => (String(t).match(/(?<!\d)1[3-9]\d{9}(?!\d)/g) || []).filter(x => !recvPhones.has(x));
    const scan = (label, list, test) => { const hits = list.flatMap(([n, v]) => { const t = typeof v === 'string' ? v : JSON.stringify(v); const h = test(t); return h.length ? [`${n}：${[...new Set(h)].join('、')}`] : []; }); check(label, !hits.length, hits.join(' | ')); return { label, n: list.length, hits }; };
    const scans = [
      scan('公开接口和对外草稿里没有手机号（批次主动公开的收件电话除外）', [...pub, ...drafts], phonesIn),
      scan('公开接口和对外草稿里没有取件码', [...pub, ...drafts], t => PICKUP.filter(c => t.includes(c))),
      scan('公开接口和对外草稿里没有完整运单号（只露后 4 位）', [...pub, ...drafts], t => WAYBILL.filter(w => t.includes(w))),
      scan('公开接口和对外草稿里没有捐赠人手机尾号', [...pub, ...drafts], t => TAILS.filter(x => t.includes(x))),
      scan('导出的表格里没有手机号、手机尾号、取件码', exportsList, t => [...(t.match(/(?<!\d)1[3-9]\d{9}(?!\d)/g) || []), ...TAILS.filter(x => t.includes(x)), ...PICKUP.filter(c => t.includes(c))]),
      scan('对外草稿里没有替机构许诺的话（保证、承诺、一定会、全年、保障、确保）', drafts, t => PROMISE.filter(w => t.includes(w))),
    ];

    // ---------- 3. 三份改写样例 ----------
    const allDrafts = await C.get('/api/center/drafts');
    const pick = (kind, code) => allDrafts.find(d => d.kind === kind && (!code || d.code === code));
    const receipt = allDrafts.find(d => d.kind === '回执' && d.text.includes(`尾号 ${PK.s05b.tail}`)) || pick('回执', lxBatch.batch.code);
    const samples = [['到货清单（入库单）', pick('到货清单', lxBatch.batch.code) || pick('到货清单')], ['回执', receipt], ['累计公示', pick('累计公示', lxBatch.batch.code)]];
    check('回执里没有「（无）」这类占位字（没记运单号的包裹不写尾号）', allDrafts.filter(d => d.kind === '回执').every(d => !d.text.includes('（无）')));
    check('三份改写样例都由系统写成草稿（到货清单、回执、累计公示）', samples.every(([, d]) => d && d.text));

    // ---------- 写记录 ----------
    const commit = (() => { try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return '?'; } })();
    const failed = checks.filter(c => !c.ok);
    const esc = s => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
    const md = [
      `# 验收自查：抽 10 笔对账、合规扫描、未取包裹进清单、三份改写样例`, '',
      `由 \`app/tools/acceptance.js\` 生成（代码 \`demo\` 分支 ${commit}，${new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 16).replace('T', ' ')} 北京时间）。` +
      '在临时实例上用 `tools/seed-demo.js` 造和线上同一套示意数据，再照脚本里的示意剧本把柳溪1201 剩下的包裹取件、清点、核对。数据全部是编的示意样例；草稿里的链接指向那个临时实例，线上打不开。', '',
      `结果：${checks.length} 项检查，${failed.length ? `${failed.length} 项没通过` : '全部通过'}。`, '',
      '## 1. 抽 10 笔对账', '',
      '机构的验收口径：抽 10 笔，公示数和实收数对得上；对不上的要能指出差在哪一笔。这 10 笔是挑的，不是随机抽的：柳溪1201 照剧本走完的 8 件加云岭1120 的 2 件，有意覆盖一致、少了、没人登记后认领到认捐、留在待认领几种情况。下表每一行是一个包裹，「计入公示」只算中心核对过的。', '',
      ...(notYet.length ? [`清点了、还没核对的：${notYet.map(x => `${x.code} ${x.label}`).join('；')}。它属于需求品类，但没算进下面的公示实收。`, ''] : []),
      '| 批次 | 包裹 | 谁寄的 | 登记的 | 关联的认捐 | 实收 | 差异 | 原因和处理 | 状态 | 计入公示 |', '|---|---|---|---|---|---|---|---|---|---|',
      ...rows.map(r => `| ${[r.code, r.label, r.who, r.reg, r.pledge, r.got, r.diff, r.why, r.status, r.inPublic ? '计入' : '不计入'].map(esc).join(' | ')} |`), '',
      '累计公示里写的数，和上面逐笔加总（只加核对过的）比：', '',
      '| 批次 | 物资 | 需要 | 认捐 | 逐笔加总的实收 | 累计公示里写的 | 对得上 | 认捐和实收差在哪几笔 |', '|---|---|---|---|---|---|---|---|',
      ...pubChecks.map(c => `| ${[c.code, c.name, c.need, c.pledged, c.sum, c.seg, c.ok ? '是' : '否', c.where].map(esc).join(' | ')} |`), '',
      '## 2. 合规扫描', '',
      '把对外的东西都扫一遍：公开接口（募捐广场、每一批的批次页和筹满推荐、「我登记的包裹」、尾号找回）、中心「待发消息」里的全部草稿、中心能下载的全部表格。', '',
      ...scans.map(s => `- ${s.label}：扫了 ${s.n} 份，${s.hits.length ? '命中：' + s.hits.join('；') : '没有命中'}。`), '',
      '这些规矩在 `npm run smoke` 里也有逐条断言（见测试记录第 2 节）；这里是在整套示意数据走完以后再总扫一遍。', '',
      '## 3. 未取包裹进清单', '',
      `机构目标：未取包裹进入清单的比例 100%。这套示意数据里「待取」的包裹 ${waitingPk.length} 件，来自${sources.join('、')}；其中到站满 3 天的 ${duePk.length} 件。`,
      `结果：到站满 3 天的 ${duePk.length} 件全部在中心「到站满 3 天没人取」清单里（清单共 ${noPick.length} 件，没有多出来的）；待领取清单表格 ${wRows} 行，对上「待取」的 ${waitingPk.length} 件。`,
      '只算已经登记进系统的包裹（捐赠人登记、志愿者传取件短信、驿站补录）；没人登记、也没人传短信的包裹，系统不知道它存在，这一条做不到。', '',
      '## 4. 三份改写样例', '',
      '都是系统按记录写好的草稿，放在中心「待发消息」里，中心看过、改好再自己复制发出去；系统不自动往群里发。草稿用固定模板拼出来，不交给模型写，所以不会冒出替机构许诺的话。', '',
      ...samples.flatMap(([n, d]) => [`### ${n}`, '', '```text', d ? d.text : '（没有生成）', '```', '']),
      failed.length ? ['## 没通过的检查', '', ...failed.map(c => `- ${c.name}：${c.extra}`), ''].join('\n') : '',
    ].join('\n');
    if (OUT) { fs.writeFileSync(path.resolve(OUT), md.trimEnd() + '\n'); console.log(`记录写到 ${OUT}`); }
    console.log(`\n${checks.length} 项检查，${failed.length} 项没通过`);
    if (failed.length) process.exitCode = 1;
  } catch (e) {
    console.error('✗ ' + e.message); if (log) console.error('--- 服务日志 ---\n' + log.slice(-1500)); process.exitCode = 1;
  } finally {
    srv.kill(); await new Promise(r => srv.on('exit', r));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
main();

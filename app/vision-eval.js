// 看图评测：拿 samples/ 里的示意图走一遍 lib/vision.js（和线上同一套提示词、同一个模型），对照 samples/truth.json 逐字段比对。
// 只有这个脚本读 truth.json，服务本身不读。会真的调 WorkBuddy、扣积分（glm-5.3-flash 每张约 0.05）。
// 运行：cd app && set -a && . ~/.config/canteen-demo/env && set +a && node vision-eval.js [--json 本轮结果.json] [--baseline 基线.json] [s05 s06 ...]
// 默认跑产品会识别的全部 13 份：截图 s01–s07、s15、s16，面单 s08、s09，群聊文字 s14（送 public/demo/s14_chat.txt），接龙表 s13（走表格解析，不调模型）。
// s10、s11 是到货清单照片，s12 是系统自己写的筹物通知，产品不识别，不跑。
// 回归：好坏标准写在 PASS 里（机构的两条目标）；给了 --baseline 就逐字段比，上次对、这次错的算「变差」。不及格或有变差时退出码为 1。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vision = require('./lib/vision');
const D = require('./lib/domain');

const SAMPLES = path.join(__dirname, '..', 'samples');
const truth = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(SAMPLES, 'truth.json'), 'utf8')).map(t => [t['图'], t]));
const KIND = { s01: 'shot', s02: 'shot', s03: 'shot', s04: 'shot', s05: 'shot', s06: 'shot', s07: 'shot', s15: 'shot', s16: 'shot', s08: 'label', s09: 'label', s14: 'pledge', s13: 'table' };
const ALL = ['s01', 's02', 's03', 's04', 's05', 's06', 's07', 's15', 's16', 's08', 's09', 's14', 's13'];
// 好坏标准：面单关键字段（快递公司、运单号、件数）≥ 95%，接龙（群聊文字 + 在线表）≥ 90%；截图没有机构目标，只报数
const PASS = [
  { name: '面单关键字段（快递公司、运单号、件数）', want: 0.95, pick: r => r.kind === '面单' && /\.(快递公司|运单号|件数)$/.test(r.field) },
  { name: '接龙（群聊文字 + 在线表）', want: 0.90, pick: r => r.kind === '群聊文字' || r.kind === '表格解析（不调模型）' },
];

const norm = v => (v == null || v === '' ? null : String(v).replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').replace(/×/g, 'x').toLowerCase());
const same = (a, b) => norm(a) === norm(b);

function scorePackages(tp, got, fields) {
  const rows = [];
  tp.forEach((t, i) => {
    const g = got[i] || {};
    for (const [tk, gk, eq] of fields) rows.push({ field: `包裹${i + 1}.${tk}`, key: `packages.${i}.${gk}`, want: t[tk], got: g[gk], ok: (eq || same)(t[tk], g[gk], t) });
  });
  if (got.length > tp.length) rows.push({ field: '多读出的包裹', want: tp.length, got: got.length, ok: false });
  return rows;
}
function scoreItems(ti, got) {
  const rows = [];
  ti.forEach((t, i) => {
    let j = got.findIndex(x => x.name && t['品名'] && (norm(x.name).includes(norm(t['品名'])) || norm(t['品名']).includes(norm(x.name))));
    if (j < 0) j = i;
    const g = got[j] || {};
    rows.push({ field: `物品${i + 1}.品名`, key: `items.${j}.name`, want: t['品名'], got: g.name, ok: same(t['品名'], g.name) });
    for (const [tk, gk] of [['数量', 'qty'], ['单位', 'unit'], ['规格', 'spec']]) rows.push({ field: `物品${i + 1}.${tk}`, key: `items.${j}.${gk}`, want: t[tk], got: g[gk], ok: same(t[tk], g[gk]) });
  });
  if (got.length > ti.length) rows.push({ field: '多读出的物品', want: ti.length, got: got.length, ok: false });
  return rows;
}

const SHOT = [['快递公司', 'courier'], ['运单号', 'waybill'], ['取件码', 'pickup_code'], ['取件地点', 'pickup_place'], ['时间', 'arrival_text']];
// 面单：「送至」提示词只要村和食堂一级，含有标准答案里的村名和「长辈食堂」就算对；「件数」在标准答案的备注里
const LABEL = [['快递公司', 'courier'], ['运单号', 'waybill'],
  ['送至', 'dest', (w, g) => { const v = /[^某镇\s]+?村/.exec(w || ''); return !!v && !!g && g.includes(v[0]) && g.includes('长辈食堂'); }],
  ['件数', 'piece', (t, g, row) => same((row['备注'] || '').replace(/^件数[:：]/, ''), g)]];

async function one(id) {
  const t = truth[id]; const kind = KIND[id];
  if (kind === 'table') {
    const t0 = Date.now();
    const g = D.parseSheet(fs.readFileSync(path.join(__dirname, 'public/demo/s13_sheet.tsv'), 'utf8'))[0];
    const rows = t['认捐'].map((x, i) => {
      const r = g.rows[i] || {};
      return [{ field: `认捐${i + 1}.捐赠人`, want: x['捐赠人'], got: r.donor, ok: same(x['捐赠人'], r.donor) },
        { field: `认捐${i + 1}.物品`, want: x['物品'], got: r.item, ok: same(x['物品'], r.item) },
        { field: `认捐${i + 1}.数量`, want: x['数量'], got: r.qty, ok: Number(x['数量']) === r.qty }];
    }).flat();
    return { id, kind: '表格解析（不调模型）', ms: Date.now() - t0, credits: 0, rows };
  }
  if (kind === 'pledge') {
    const r = await vision.call('pledge', { text: fs.readFileSync(path.join(__dirname, 'public/demo/s14_chat.txt'), 'utf8') });
    const rows = t['认捐'].map((x, i) => {
      const g = r.result.pledges[i] || {};
      const q = D.parseQty(x['数量']);
      const wantQty = q.qty ?? D.cnNum(String(x['数量']).replace(/\D+$/, ''));
      const wantUnit = q.unit || String(x['数量']).replace(/^[\d\s零一二两三四五六七八九十半]+/, '') || null;
      return [{ field: `认捐${i + 1}.捐赠人`, key: `pledges.${i}.donor`, want: x['捐赠人'], got: g.donor, ok: same(x['捐赠人'], g.donor) },
        { field: `认捐${i + 1}.物品`, key: `pledges.${i}.item`, want: x['物品'], got: g.item, ok: same(x['物品'], g.item) },
        { field: `认捐${i + 1}.数量`, key: `pledges.${i}.qty`, want: wantQty, got: g.qty, ok: Number(g.qty) === wantQty },
        { field: `认捐${i + 1}.单位`, key: `pledges.${i}.unit`, want: wantUnit, got: g.unit, ok: same(wantUnit, g.unit) }];
    }).flat();
    if (r.result.pledges.length > t['认捐'].length) rows.push({ field: '多读出的认捐', want: t['认捐'].length, got: r.result.pledges.length, ok: false });
    return { id, kind: '群聊文字', ms: r.ms, credits: r.credits, rows: flag(rows, r.result), raw: r.result };
  }
  const file = fs.readdirSync(path.join(SAMPLES, 'images')).find(f => f.startsWith(id + '_'));
  const r = await vision.call(kind, { imagePath: path.join(SAMPLES, 'images', file) });
  const rows = [...scorePackages(t['包裹'], r.result.packages, kind === 'label' ? LABEL : SHOT), ...scoreItems(t['物品'], r.result.items)];
  return { id, kind: kind === 'label' ? '面单' : '截图', ms: r.ms, credits: r.credits, rows: flag(rows, r.result), raw: r.result };
}
// 读错的字段有没有标橙（模型说拿不准、或者没读出来）：标了的人会看到，没标的才是「悄悄读错」
function flag(rows, result) {
  const unc = new Set(result.uncertain || []);
  return rows.map(x => (x.ok ? x : { ...x, flagged: !!x.key && unc.has(x.key) }));
}

const arg = k => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
(async () => {
  if (!vision.configured()) { console.error('先加载 ~/.config/canteen-demo/env（要有 WB_ENDPOINT、WB_PUBLISHABLE_KEY）'); process.exit(1); }
  const named = process.argv.slice(2).filter((x, i, a) => !x.startsWith('--') && !(a[i - 1] || '').startsWith('--'));
  const ids = named.length ? named : ALL;
  let credAll = 0, msAll = 0;
  const results = [];
  for (const id of ids) {
    let r;
    try { r = await one(id); } catch (e) { console.log(`\n## ${id}  失败：${e.message}${e.ms ? `（${(e.ms / 1000).toFixed(1)} 秒）` : ''}`); results.push({ id, failed: e.message, rows: [] }); continue; }
    const ok = r.rows.filter(x => x.ok).length;
    credAll += r.credits || 0; msAll += r.ms;
    results.push({ id: r.id, kind: r.kind, ms: r.ms, credits: r.credits, rows: r.rows.map(({ field, want, got, ok, flagged }) => ({ field, want, got, ok, flagged })) });
    console.log(`\n## ${id}（${r.kind}）  ${ok}/${r.rows.length} 对  ${(r.ms / 1000).toFixed(1)} 秒  ${r.credits ?? '?'} 积分`);
    for (const x of r.rows) console.log(`  ${x.ok ? '✓' : x.flagged ? '△' : '✗'} ${x.field}：${x.ok ? JSON.stringify(x.got) : `应为 ${JSON.stringify(x.want)}，读成 ${JSON.stringify(x.got)}${x.flagged ? '（标橙了）' : '（没标橙）'}`}`);
    if (process.env.EVAL_RAW) console.log(JSON.stringify(r.raw));
  }
  const rows = results.flatMap(r => r.rows.map(x => ({ ...x, id: r.id, kind: r.kind })));
  const okAll = rows.filter(x => x.ok).length, wrong = rows.filter(x => !x.ok);
  console.log(`\n合计 ${okAll}/${rows.length} 对，${Math.round(credAll * 100) / 100} 积分，${(msAll / 1000).toFixed(1)} 秒`);
  console.log(`读错 ${wrong.length} 处：标橙了 ${wrong.filter(x => x.flagged).length} 处，没标橙 ${wrong.filter(x => !x.flagged).length} 处`);
  let bad = results.some(r => r.failed);
  for (const p of PASS) {
    const sel = rows.filter(p.pick), n = sel.filter(x => x.ok).length, rate = sel.length ? n / sel.length : 0;
    if (!sel.length) { console.log(`没跑：${p.name}`); continue; }
    const pass = rate >= p.want; if (!pass) bad = true;
    console.log(`${pass ? '及格' : '不及格'}：${p.name} ${n}/${sel.length}（${(rate * 100).toFixed(1)}%，要求 ≥ ${p.want * 100}%）`);
  }
  const basePath = arg('--baseline');
  if (basePath) {
    const base = JSON.parse(fs.readFileSync(basePath, 'utf8'));
    const was = new Map(base.results.flatMap(r => r.rows.map(x => [`${r.id} ${x.field}`, x.ok])));
    const worse = rows.filter(x => !x.ok && was.get(`${x.id} ${x.field}`) === true), better = rows.filter(x => x.ok && was.get(`${x.id} ${x.field}`) === false);
    if (worse.length) bad = true;
    console.log(`和基线（${base.date}，${base.model}）比：变差 ${worse.length} 处${worse.length ? '：' + worse.map(x => `${x.id} ${x.field}`).join('、') : ''}；变好 ${better.length} 处${better.length ? '：' + better.map(x => `${x.id} ${x.field}`).join('、') : ''}`);
  }
  const jsonPath = arg('--json');
  if (jsonPath) fs.writeFileSync(jsonPath, JSON.stringify({ date: new Date().toISOString(), model: vision.model(), results }, null, 1) + '\n');
  if (bad) process.exitCode = 1;
})();

// 看图评测：拿 samples/ 里的示意图走一遍 lib/vision.js（和线上同一套提示词、同一个模型），对照 samples/truth.json 逐字段比对。
// 只有这个脚本读 truth.json，服务本身不读。会真的调 WorkBuddy、扣积分（glm-5.3-flash 每张约 0.05）。
// 运行：cd app && set -a && . ~/.config/canteen-demo/env && set +a && node vision-eval.js [s05 s06 ...]
// 默认跑 demo 用到的 s05 s06 s07 s08（看图）、s14（群聊文字，送的是 public/demo/s14_chat.txt）、s13（接龙表，走表格解析，不调模型）。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vision = require('./lib/vision');
const D = require('./lib/domain');

const SAMPLES = path.join(__dirname, '..', 'samples');
const truth = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(SAMPLES, 'truth.json'), 'utf8')).map(t => [t['图'], t]));
const KIND = { s05: 'shot', s06: 'shot', s07: 'shot', s08: 'label', s14: 'pledge', s13: 'table' };

const norm = v => (v == null || v === '' ? null : String(v).replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').replace(/×/g, 'x').toLowerCase());
const same = (a, b) => norm(a) === norm(b);

function scorePackages(tp, got, fields) {
  const rows = [];
  tp.forEach((t, i) => {
    const g = got[i] || {};
    for (const [tk, gk, eq] of fields) rows.push({ field: `包裹${i + 1}.${tk}`, want: typeof tk === 'function' ? null : t[tk], got: g[gk], ok: (eq || same)(t[tk], g[gk], t) });
  });
  if (got.length > tp.length) rows.push({ field: '多读出的包裹', want: tp.length, got: got.length, ok: false });
  return rows;
}
function scoreItems(ti, got) {
  const rows = [];
  ti.forEach((t, i) => {
    const g = got.find(x => x.name && t['品名'] && (norm(x.name).includes(norm(t['品名'])) || norm(t['品名']).includes(norm(x.name)))) || got[i] || {};
    rows.push({ field: `物品${i + 1}.品名`, want: t['品名'], got: g.name, ok: same(t['品名'], g.name) });
    for (const [tk, gk] of [['数量', 'qty'], ['单位', 'unit'], ['规格', 'spec']]) rows.push({ field: `物品${i + 1}.${tk}`, want: t[tk], got: g[gk], ok: same(t[tk], g[gk]) });
  });
  if (got.length > ti.length) rows.push({ field: '多读出的物品', want: ti.length, got: got.length, ok: false });
  return rows;
}

const SHOT = [['快递公司', 'courier'], ['运单号', 'waybill'], ['取件码', 'pickup_code'], ['取件地点', 'pickup_place'], ['时间', 'arrival_text']];
// 面单：「送至」提示词只要村和食堂一级，含有标准答案里的村名和「长辈食堂」就算对；「件数」在标准答案的备注里
const LABEL = [['快递公司', 'courier'], ['运单号', 'waybill'],
  ['送至', 'dest', (t, g) => !!g && /桃源村/.test(g) && /长辈食堂/.test(g)],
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
      return [{ field: `认捐${i + 1}.捐赠人`, want: x['捐赠人'], got: g.donor, ok: same(x['捐赠人'], g.donor) },
        { field: `认捐${i + 1}.物品`, want: x['物品'], got: g.item, ok: same(x['物品'], g.item) },
        { field: `认捐${i + 1}.数量`, want: wantQty, got: g.qty, ok: Number(g.qty) === wantQty },
        { field: `认捐${i + 1}.单位`, want: wantUnit, got: g.unit, ok: same(wantUnit, g.unit) }];
    }).flat();
    if (r.result.pledges.length > t['认捐'].length) rows.push({ field: '多读出的认捐', want: t['认捐'].length, got: r.result.pledges.length, ok: false });
    return { id, kind: '群聊文字', ms: r.ms, credits: r.credits, rows, raw: r.result };
  }
  const file = fs.readdirSync(path.join(SAMPLES, 'images')).find(f => f.startsWith(id + '_'));
  const r = await vision.call(kind, { imagePath: path.join(SAMPLES, 'images', file) });
  const rows = [...scorePackages(t['包裹'], r.result.packages, kind === 'label' ? LABEL : SHOT), ...scoreItems(t['物品'], r.result.items)];
  return { id, kind: kind === 'label' ? '面单' : '截图', ms: r.ms, credits: r.credits, rows, raw: r.result };
}

(async () => {
  if (!vision.configured()) { console.error('先加载 ~/.config/canteen-demo/env（要有 WB_ENDPOINT、WB_PUBLISHABLE_KEY）'); process.exit(1); }
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['s05', 's06', 's07', 's08', 's14', 's13'];
  let okAll = 0, nAll = 0, credAll = 0;
  for (const id of ids) {
    let r;
    try { r = await one(id); } catch (e) { console.log(`\n## ${id}  失败：${e.message}${e.ms ? `（${(e.ms / 1000).toFixed(1)} 秒）` : ''}`); continue; }
    const ok = r.rows.filter(x => x.ok).length;
    okAll += ok; nAll += r.rows.length; credAll += r.credits || 0;
    console.log(`\n## ${id}（${r.kind}）  ${ok}/${r.rows.length} 对  ${(r.ms / 1000).toFixed(1)} 秒  ${r.credits ?? '?'} 积分`);
    for (const x of r.rows) console.log(`  ${x.ok ? '✓' : '✗'} ${x.field}：${x.ok ? JSON.stringify(x.got) : `应为 ${JSON.stringify(x.want)}，读成 ${JSON.stringify(x.got)}`}`);
    if (process.env.EVAL_RAW) console.log(JSON.stringify(r.raw));
  }
  console.log(`\n合计 ${okAll}/${nAll} 对，${Math.round(credAll * 100) / 100} 积分`);
})();

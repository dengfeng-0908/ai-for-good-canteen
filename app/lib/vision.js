// 看图模型：服务器这一侧调 WorkBuddy 的模型网关（费用记在 WorkBuddy 积分上）。
// 接口：POST {WB_ENDPOINT}/.cloud/llm/chat/completions，请求头 x-wb-webapp-access-key: {WB_PUBLISHABLE_KEY}，只支持流式（SSE）返回。
// 最后一块里的 usage.credit 是这次扣的积分。模型默认 glm-5.3-flash，可用 WB_MODEL 换（别用 auto：慢、贵）。
// 直接用 Node 自带的 fetch 发请求，不装 SDK。
// 模型只给候选：输出排成卡片，由人改、由人确认；不判实收、不改状态。
'use strict';
const fs = require('node:fs');
const { httpErr } = require('./domain');

const NOT_CONFIGURED = '识别服务未配置，请手动填写';
const FAILED = '识别没成功，请手动填写';

const COMMON = `你是长辈食堂物资登记的读图助手。只抄图里或文字里写着的内容，不推测、不补全、不换算。
看不清或拿不准的字段：能读出一部分就照读，并把字段路径写进「不确定」；完全读不出就填 null，并在「看不清」里写一句。
姓名、手机号、门牌地址一律不要输出（图里已打码的也不要抄）。只输出一个 JSON 对象，键名用下面给的中文，不要其他文字。`;

const PROMPTS = {
  shot: `${COMMON}
这是一张下单截图、物流详情、驿站通知或取件短信。输出：
{"包裹":[{"快递公司":..,"运单号":..,"取件码":..,"取件地点":..,"状态":..,"时间":..,"送至":..,"件数":..}],
 "物品":[{"品名":..,"数量":..,"单位":..,"规格":..,"包裹序号":..}],
 "不确定":["包裹1.运单号", "物品2.数量"], "看不清":[".."]}
规则：
- 一张图里有几个包裹就列几个，按图上从上到下的顺序。
- 「快递公司」写全称，如「韵达快递」「申通快递」「中通快递」「极兔速递」。短信里的快递公司以短信开头【】里的署名为准，取件点名字里带的快递公司不算。
- 运单号逐位照抄；只看到尾号的写成「尾号1234」；完全没写运单号就填 null，不要拿取件码当运单号。
- 「取件码」只写取件码本身（如「12-4-3315」「802371」）；写着「凭运单尾号取件」、没有取件码的填 null。
- 「取件地点」照原文抄全，包括村名、柜号，如「柳溪村村委会智能柜 3 号柜」。
- 「时间」照图上原样抄到站或入柜时间（如「昨天 16:23」「12月4日 10:21」）。短信截图里，每条短信气泡上方居中的灰色收信时间就是这个包裹的到站时间，要抄；正文里「请于……前取件」「营业至……」不是到站时间。
- 「送至」只写到村和食堂一级；图上没有就填 null。
- 「物品」只列图上的商品；「品名」用商品标题里最主要的那个名字（如「压榨一级花生油」「东北大米」「农家土鸡蛋」），不带品牌和规格。
- 「数量」照原文写数字（「×2」写 2）；「单位」只在原文写了「桶」「袋」「箱」这类量词时填，否则 null；「规格」写「5L」「10kg」「30枚装」这类。
- 「包裹序号」写这件物品属于第几个包裹（从 1 开始），图上看不出就填 null。图上没有商品就输出空数组。`,
  label: `${COMMON}
这是一张快递面单照片。输出：
{"包裹":[{"快递公司":..,"运单号":..,"送至":..,"件数":..}],"物品":[{"品名":..,"数量":..,"单位":..,"规格":..}],"不确定":[..],"看不清":[..]}
运单号以条码下方印的号码为准，逐位核对，字母也要抄；「快递公司」写全称，如「京东快递」；「送至」只写到村和食堂一级（如「桃源村长辈食堂」），不写门牌；「件数」如「1/1」「2/3」；
「物品」只抄面单上「品名」「物品」「托寄物」一栏写的，没写数量、规格就填 null；面单上的「重量」是整个包裹称的重量，不是物品规格，不要填进「规格」。`,
  pledge: `${COMMON}
这是从捐赠群里复制的几句聊天文字，里面有人口头认捐物资。把每一条认捐读成一行，中心的回复、闲聊不要。输出：
{"认捐":[{"捐赠人":..,"品名":..,"数量":..,"单位":..,"规格":..,"方式":..}],"不确定":["认捐1.数量"],"看不清":[..]}
「捐赠人」用说话人的群昵称；「数量」写阿拉伯数字（「两桶」写数量 2、单位 桶）；「方式」只在原文写了时填「直送」或「自取」，否则 null。`,
};

function configured() { return !!(process.env.WB_ENDPOINT && process.env.WB_PUBLISHABLE_KEY); }
function model() { return process.env.WB_MODEL || 'glm-5.3-flash'; }
function timeoutMs() { return +(process.env.VISION_TIMEOUT_MS || 30000); }

// 按文件头定类型。存下来的照片都是 JPEG；评测脚本直接送 samples/ 里的 PNG
function dataUrl(buf) {
  const mime = buf[0] === 0x89 && buf[1] === 0x50 ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

// 读 SSE：每个事件以空行分隔，取 data: 行。返回拼好的正文和最后一块里的 usage
async function readStream(res) {
  const dec = new TextDecoder();
  let buf = '', out = '', usage = null, done = false;
  const handle = block => {
    let event = null; const data = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    const d = data.join('\n');
    if (!d) return;
    if (event === 'error') throw new Error('stream error: ' + d.slice(0, 200));
    if (d === '[DONE]') { done = true; return; }
    const j = JSON.parse(d);
    if (j.error) throw new Error('stream error: ' + JSON.stringify(j.error).slice(0, 200));
    const c = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
    if (c) out += c;
    if (j.usage) usage = j.usage;
  };
  for await (const chunk of res.body) {
    buf += dec.decode(chunk, { stream: true }).replace(/\r\n?/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 2); }
  }
  if (buf.trim()) handle(buf);
  if (!done) throw new Error('stream ended without [DONE]');
  return { out, usage };
}

// 文字发给模型前遮掉手机号、身份证号（图片靠上传的人在页面上涂黑）
// 手机号：连写、按 3-4-4 带空格或横线、前面带 86 / +86 都遮；身份证号：18 位（6-8-4 可带空格），中间得是像样的出生日期，免得把 18 位订单号当成身份证号
const ID_RE = /(?<![\dA-Za-z])\d{6}[\s-]?(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])[\s-]?\d{3}[\dXx](?![\dA-Za-z])/g;
const PHONE_RE = /(?<!\d)(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}(?!\d)/g;
function maskText(t) {
  return String(t).replace(ID_RE, '[身份证号]').replace(PHONE_RE, '[手机号]');
}
// 返回 { result, model, ms, credits }。失败（连不上、出错、超时、读不懂）抛 502，提示手动填写；
// err.credits 带上已知扣掉的积分（超时时不知道，为 null）
async function call(kind, { imagePath, imageBuf, text }) {
  if (!configured()) throw httpErr(503, NOT_CONFIGURED);
  const content = [];
  const img = imageBuf || (imagePath ? fs.readFileSync(imagePath) : null);
  if (img) content.push({ type: 'image_url', image_url: { url: dataUrl(img) } });
  content.push({ type: 'text', text: text ? `${img ? '补充文字' : '聊天文字'}：\n${maskText(text)}` : '请读这张图。' });
  const body = {
    model: model(), stream: true, stream_options: { include_usage: true }, reasoning_effort: 'low',
    messages: [{ role: 'system', content: PROMPTS[kind] }, { role: 'user', content }],
  };
  const t0 = Date.now();
  let usage = null;
  const fail = (why, e) => {
    console.error(`vision ${kind} failed after ${Date.now() - t0}ms: ${why}`, e ? String(e.message || e).slice(0, 300) : '');
    const err = httpErr(502, FAILED); err.credits = usage ? usage.credit ?? null : null; err.ms = Date.now() - t0;
    return err;
  };
  let raw;
  try {
    const res = await fetch(`${process.env.WB_ENDPOINT.replace(/\/$/, '')}/.cloud/llm/chat/completions`, {
      method: 'POST',
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json', 'x-wb-webapp-access-key': process.env.WB_PUBLISHABLE_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs()),
    });
    if (!res.ok) throw fail(`HTTP ${res.status}`, { message: (await res.text().catch(() => '')).slice(0, 300) });
    const r = await readStream(res);
    usage = r.usage; raw = r.out;
  } catch (e) {
    if (e.status) throw e;
    throw fail(e.name === 'TimeoutError' ? 'timeout' : 'request', e);
  }
  let out;
  try {
    const m = raw.match(/\{[\s\S]*\}/);
    out = JSON.parse(m ? m[0] : raw);
  } catch (e) {
    throw fail('unparseable output', { message: raw.slice(0, 300) });
  }
  return { result: normalize(kind, out), model: model(), ms: Date.now() - t0, credits: usage ? usage.credit ?? null : null };
}

// 模型偶尔把「没有」写成字符串 "null"，当成没读到
const s = v => (v == null || /^(|null|none|undefined)$/i.test(String(v).trim()) ? null : String(v).trim());
// 统一成页面用的字段；不确定的字段路径换成页面字段名
function normalize(kind, o) {
  const unc = new Set();
  for (const p of o['不确定'] || []) {
    const m = String(p).match(/(包裹|物品|认捐)\s*(\d+)\s*[.．]\s*(.+)/);
    if (!m) continue;
    let f = FIELD[m[3].trim()] || m[3].trim();
    if (m[1] === '认捐' && f === 'name') f = 'item';
    unc.add(`${{ 包裹: 'packages', 物品: 'items', 认捐: 'pledges' }[m[1]]}.${+m[2] - 1}.${f}`);
  }
  const packages = (o['包裹'] || []).map(p => ({
    courier: s(p['快递公司']), waybill: s(p['运单号']), pickup_code: s(p['取件码']), pickup_place: s(p['取件地点']),
    status_text: s(p['状态']), arrival_text: s(p['时间']), dest: s(p['送至']), piece: s(p['件数'])
  }));
  const items = (o['物品'] || []).map(i => ({
    name: s(i['品名']), qty: s(i['数量']), unit: s(i['单位']), spec: s(i['规格']),
    pkg: i['包裹序号'] == null || isNaN(Number(i['包裹序号'])) ? null : Number(i['包裹序号']) - 1,
  }));
  const pledges = (o['认捐'] || []).map(i => ({
    donor: s(i['捐赠人']), item: s(i['品名'] ?? i['物品']), qty: s(i['数量']), unit: s(i['单位']), spec: s(i['规格']), delivery: s(i['方式'])
  }));
  // 读不出来（null）的关键字段也标出来
  packages.forEach((p, i) => { for (const k of ['courier', 'waybill']) if (!p[k]) unc.add(`packages.${i}.${k}`); });
  items.forEach((it, i) => { for (const k of ['name', 'qty']) if (!it[k]) unc.add(`items.${i}.${k}`); if (it.pkg == null) unc.add(`items.${i}.pkg`); });
  pledges.forEach((it, i) => { for (const k of ['donor', 'item', 'qty', 'unit']) if (!it[k]) unc.add(`pledges.${i}.${k}`); });
  const r = { uncertain: [...unc], unreadable: (o['看不清'] || []).map(String) };
  if (kind === 'pledge') r.pledges = pledges; else { r.packages = packages; r.items = items; }
  return r;
}
const FIELD = { 快递公司: 'courier', 运单号: 'waybill', 取件码: 'pickup_code', 取件地点: 'pickup_place', 状态: 'status_text', 时间: 'arrival_text', 送至: 'dest', 件数: 'piece', 品名: 'name', 数量: 'qty', 单位: 'unit', 规格: 'spec', 包裹序号: 'pkg', 捐赠人: 'donor', 方式: 'delivery' };

module.exports = { call, configured, model, maskText, NOT_CONFIGURED, FAILED };

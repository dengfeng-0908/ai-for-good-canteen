// 看图模型：服务器这一侧调智谱开放平台的对话补全接口。
// 接口：POST https://open.bigmodel.cn/api/paas/v4/chat/completions（Bearer 鉴权）
// 模型：默认 glm-5.3-flash（官方文档 https://docs.bigmodel.cn/cn/guide/models/vlm/glm-5.3-flash ），可用 ZHIPU_MODEL 换。
// 模型只给候选：输出排成卡片，由人改、由人确认；不判实收、不改状态。
'use strict';
const fs = require('node:fs');
const { httpErr } = require('./domain');

const ENDPOINT = 'https://open.bigmodel.cn/api/paas/v4/chat/completions';
const NOT_CONFIGURED = '识别服务未配置，请手动填写';

const COMMON = `你是长辈食堂物资登记的读图助手。只抄图里或文字里写着的内容，不推测、不补全、不换算。
看不清或拿不准的字段：能读出一部分就照读，并把字段路径写进「不确定」；完全读不出就填 null，并在「看不清」里写一句。
姓名、手机号、门牌地址一律不要输出（图里已打码的也不要抄）。只输出一个 JSON 对象，不要其他文字。`;

const PROMPTS = {
  shot: `${COMMON}
这是一张下单截图、物流详情、驿站通知或取件短信。输出：
{"包裹":[{"快递公司":..,"运单号":..,"取件码":..,"取件地点":..,"状态":..,"时间":..,"送至":..,"件数":..}],
 "物品":[{"品名":..,"数量":..,"单位":..,"规格":..,"包裹序号":..}],
 "不确定":["包裹1.运单号", "物品2.数量"], "看不清":[".."]}
规则：一张图里有几个包裹就列几个。运单号只看到尾号的写成「尾号1234」。「时间」照图上原样抄（如「昨天 16:23」「12月4日 10:21」），表示到站或入柜时间。
「送至」只写到村和食堂一级。「包裹序号」写这件物品属于第几个包裹（从 1 开始），图上看不出就填 null。数量、单位照原文，不换算；「5L×2」写成数量 2、规格 5L。`,
  label: `${COMMON}
这是一张快递面单照片。输出：
{"包裹":[{"快递公司":..,"运单号":..,"送至":..,"件数":..}],"物品":[{"品名":..,"数量":..,"单位":..,"规格":..}],"不确定":[..],"看不清":[..]}
运单号以条码下方印的号码为准，逐位核对；「送至」只写到村和食堂一级；「件数」如「2/3」。`,
  pledge: `${COMMON}
这是从捐赠群里复制的几句聊天文字，里面有人口头认捐物资。把每一条认捐读成一行，中心的回复、闲聊不要。输出：
{"认捐":[{"捐赠人":..,"品名":..,"数量":..,"单位":..,"规格":..,"方式":..}],"不确定":["认捐1.数量"],"看不清":[..]}
「捐赠人」用说话人的群昵称；「数量」写阿拉伯数字（「两桶」写数量 2、单位 桶）；「方式」只在原文写了时填「直送」或「自取」，否则 null。`,
};

function configured() { return !!process.env.ZHIPU_API_KEY; }
function model() { return process.env.ZHIPU_MODEL || 'glm-5.3-flash'; }

async function call(kind, { imagePath, text }) {
  if (!configured()) throw httpErr(503, NOT_CONFIGURED);
  const content = [];
  if (imagePath) content.push({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + fs.readFileSync(imagePath).toString('base64') } });
  content.push({ type: 'text', text: text ? `补充文字：\n${text}` : '请读这张图。' });
  const body = {
    model: model(),
    messages: [{ role: 'system', content: PROMPTS[kind] }, { role: 'user', content }],
    response_format: { type: 'json_object' },
    thinking: { type: 'enabled' },
    reasoning_effort: 'low',
    stream: false,
  };
  const t0 = Date.now();
  let res;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.ZHIPU_API_KEY}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
  } catch (e) {
    throw httpErr(502, '识别服务连不上，请手动填写');
  }
  const raw = await res.text();
  if (!res.ok) {
    console.error('zhipu error', res.status, raw.slice(0, 300));
    throw httpErr(502, `识别服务出错（${res.status}），请手动填写`);
  }
  let out;
  try {
    const msg = JSON.parse(raw).choices[0].message.content;
    out = JSON.parse(String(msg).replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch (e) {
    throw httpErr(502, '识别结果读不懂，请手动填写');
  }
  return { result: normalize(kind, out), model: model(), ms: Date.now() - t0 };
}

const s = v => (v == null || v === '' ? null : String(v).trim());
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
    pkg: i['包裹序号'] == null ? null : Number(i['包裹序号']) - 1,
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

module.exports = { call, configured, model, NOT_CONFIGURED, ENDPOINT };

// 公网保护：取客户端 IP、按 IP 计次、中心登录锁定、按文件头认图片、数据目录占用、安全响应头。
// 所有数字从环境变量读，带默认值；说明见 README「公网保护」。
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { httpErr } = require('./domain');

const n = (k, d) => { const v = Number(process.env[k]); return process.env[k] != null && process.env[k] !== '' && Number.isFinite(v) && v >= 0 ? v : d; };
function limits() {
  return {
    recogPerIpHour: n('RECOG_PER_IP_HOUR', 10), // 捐赠人（不登录）：同一 IP 每小时识别几张
    recogStaffPerHour: n('RECOG_STAFF_PER_HOUR', 60), // 中心、志愿者：同一 IP 每小时识别几张
    recogPublicPerDay: n('RECOG_PUBLIC_PER_DAY', 150), // 捐赠人全站每天合计
    recogPerDay: n('RECOG_PER_DAY', 200), // 全站每天合计（含中心、志愿者）；到了就关掉识别
    photoMaxKb: n('PHOTO_MAX_KB', 2048), // 单张照片上限（压缩后的 JPEG）
    uploadPerIpHour: n('UPLOAD_PER_IP_HOUR', 20), // 捐赠人：同一 IP 每小时传几张
    uploadStaffPerHour: n('UPLOAD_STAFF_PER_HOUR', 120), // 中心、志愿者：同一 IP 每小时传几张
    dataMaxMb: n('DATA_MAX_MB', 1024), // 数据目录（数据库 + 照片）总大小上限
    pledgePerIpHour: n('PLEDGE_PER_IP_HOUR', 15), // 捐赠人网上认捐：同一 IP 每小时几次
    loginMaxFails: n('LOGIN_MAX_FAILS', 5), // 中心密码同一 IP 连续输错几次就锁
    loginLockMin: n('LOGIN_LOCK_MIN', 15), // 锁几分钟
  };
}

// 服务只听 127.0.0.1，前面是 Caddy。只有请求来自本机时才信 X-Forwarded-For，取最后一段（离我们最近的那层代理写的）
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
function clientIp(req) {
  const peer = req.socket.remoteAddress || '';
  const xff = req.headers['x-forwarded-for'];
  if (LOCAL.has(peer) && xff) {
    const last = String(xff).split(',').map(s => s.trim()).filter(Boolean).pop();
    if (last) return last;
  }
  return peer;
}

// 最近一小时的计次（内存里，重启清零）
const hits = new Map();
function hourly(key, max, msg) {
  const now = Date.now();
  const b = (hits.get(key) || []).filter(t => now - t < 3600e3);
  if (b.length >= max) { hits.set(key, b); throw httpErr(429, msg); }
  b.push(now); hits.set(key, b);
}
setInterval(() => { const now = Date.now(); for (const [k, b] of hits) if (!b.some(t => now - t < 3600e3)) hits.delete(k); }, 600e3).unref();

// 中心登录：同一 IP 连续输错 N 次锁 M 分钟；锁着的时候密码对了也不放
const fails = new Map();
function loginCheck(ip) {
  const f = fails.get(ip);
  if (f && f.until > Date.now()) throw httpErr(429, `密码输错太多次，请 ${Math.ceil((f.until - Date.now()) / 60000)} 分钟后再试`);
}
function loginFailed(ip) {
  const L = limits();
  const f = fails.get(ip) || { n: 0, until: 0 };
  if (f.until && f.until <= Date.now()) { f.n = 0; f.until = 0; }
  f.n++;
  if (f.n >= L.loginMaxFails) { f.until = Date.now() + L.loginLockMin * 60e3; f.n = 0; }
  fails.set(ip, f);
  return f.until > Date.now();
}
function loginOk(ip) { fails.delete(ip); }

// 按文件头认 JPEG（SOI FF D8 FF），不看 data URL 里写的类型，也不看扩展名
function isJpeg(buf) { return buf.length >= 100 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff; }

// 数据目录占用：启动时和每分钟重新数一次，写照片时随手加上
let used = null, countedAt = 0;
function dirSize(dir) {
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += dirSize(p);
    else if (e.isFile()) total += fs.statSync(p).size;
  }
  return total;
}
function dataUsed(dataDir) {
  if (used == null || Date.now() - countedAt > 60e3) { used = dirSize(dataDir); countedAt = Date.now(); }
  return used;
}
function addUsed(bytes) { if (used != null) used += bytes; }

// 每个响应都带：不让搜索引擎收录、不让别的网站用 iframe 嵌、不让浏览器猜类型
const SECURITY_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
const ROBOTS = 'User-agent: *\nDisallow: /\n';

module.exports = { limits, clientIp, hourly, loginCheck, loginFailed, loginOk, isJpeg, dataUsed, addUsed, SECURITY_HEADERS, ROBOTS };

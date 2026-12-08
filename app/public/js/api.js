// 前端唯一的数据模块：页面上所有读写都经这里。以后换后端（比如 WorkBuddy 托管 + 自带云数据库），只改这一个文件。
const volToken = () => (location.pathname.match(/^\/v\/([\w-]+)/) || [])[1] || '';

async function req(method, url, body) {
  const headers = { 'Content-Type': 'application/json' };
  const t = volToken();
  if (t) headers['X-Token'] = t;
  const res = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  let data = null;
  try { data = await res.json(); } catch { /* 非 JSON */ }
  if (!res.ok) {
    const e = new Error((data && data.error) || `出错了（${res.status}）`);
    e.status = res.status; e.data = data;
    throw e;
  }
  return data;
}
const get = url => req('GET', url);
const post = (url, body) => req('POST', url, body || {});
const enc = encodeURIComponent;

// 照片地址：志愿者看自己食堂的照片要带上链接里的令牌
export function photoUrl(u) { const t = volToken(); return t ? `${u}?t=${enc(t)}` : u; }

export const donor = {
  batch: slug => get(`/api/pub/batch/${enc(slug)}`),
  uploadShot: (slug, image) => post(`/api/pub/batch/${enc(slug)}/photo`, { image }),
  recognize: (slug, photoIds, text) => post(`/api/pub/batch/${enc(slug)}/recognize`, { photoIds, text }),
  register: (slug, data) => post(`/api/pub/batch/${enc(slug)}/register`, data),
  mine: (slug, tokens) => post(`/api/pub/batch/${enc(slug)}/mine`, { tokens }),
  mineAll: (tokens, tail) => post('/api/pub/mine', { tokens, tail }),
  recover: (slug, tail) => post(`/api/pub/batch/${enc(slug)}/recover`, { tail }),
  elsewhere: slug => get(`/api/pub/batch/${enc(slug)}/elsewhere`),
  plaza: () => get('/api/pub/plaza'),
  tryEntry: () => get('/api/pub/try'),
  tryCenter: () => post('/api/pub/try/center'),
  tryLeaveCenter: () => post('/api/center/logout'),
  pledge: (slug, demandIdx, qty, name, donorToken) => post(`/api/pub/batch/${enc(slug)}/pledge`, { demandIdx, qty, name, donorToken }),
};

export const volunteer = {
  me: () => get('/api/vol/me'),
  pickups: () => get('/api/vol/pickups'),
  picked: id => post(`/api/vol/pkg/${id}/picked`),
  notFound: (id, note) => post(`/api/vol/pkg/${id}/notfound`, { note }),
  uploadPhoto: (kind, image, packageId) => post('/api/vol/photo', { kind, image, packageId }),
  recognize: photoId => post('/api/vol/recognize', { photoId }),
  addFromSms: (photoId, packages) => post('/api/vol/sms', { photoId, packages }),
  addExtra: data => post('/api/vol/extra', data),
  trip: () => get('/api/vol/trip'),
  countStart: id => post(`/api/vol/pkg/${id}/count-start`),
  count: (id, data) => post(`/api/vol/pkg/${id}/count`, data),
  confirmTrip: (confirmerName, dissent) => post('/api/vol/trip/confirm', { confirmerName, dissent }),
};

export const center = {
  me: () => get('/api/center/me'),
  login: password => post('/api/center/login', { password }),
  logout: () => post('/api/center/logout'),
  search: q => get(`/api/center/search?q=${enc(q)}`),
  overview: () => get('/api/center/overview'),
  canteens: () => get('/api/center/canteens'),
  addVolunteer: (canteenId, name, phone) => post('/api/center/volunteers', { canteenId, name, phone }),
  createBatch: data => post('/api/center/batches', data),
  batch: id => get(`/api/center/batch/${id}`),
  setRecv: (id, recv) => post(`/api/center/batch/${id}/recv`, recv),
  setMeta: (id, meta) => post(`/api/center/batch/${id}/meta`, meta),
  voidPledge: id => post(`/api/center/pledge/${id}/void`),
  summaryDraft: id => post(`/api/center/batch/${id}/summary-draft`),
  // 下载表格：浏览器直接打开这个地址（带着中心的登录），由服务器给文件
  exportUrl: (list, batchId) => `/api/center/export/${list}${batchId ? `?batch=${batchId}` : ''}`,
  importPreview: (id, text) => post(`/api/center/batch/${id}/import/preview`, { text }),
  importCommit: (id, data) => post(`/api/center/batch/${id}/import/commit`, data),
  convert: (pledgeId, n) => post(`/api/center/pledge/${pledgeId}/convert`, { n }),
  lists: () => get('/api/center/lists'),
  pkg: id => get(`/api/center/pkg/${id}`),
  verify: (id, data) => post(`/api/center/pkg/${id}/verify`, data),
  verifyNormal: (batchId, ids) => post(`/api/center/batch/${batchId}/verify-normal`, { ids }),
  pkgPhotos: (id, publicPhotoIds) => post(`/api/center/pkg/${id}/photos`, { publicPhotoIds }),
  editPkg: (id, fields, items) => post(`/api/center/pkg/${id}/edit`, { fields, items }),
  claim: (id, batchId) => post(`/api/center/pkg/${id}/claim`, { batchId }),
  clearProblem: (id, reason) => post(`/api/center/pkg/${id}/clear-problem`, { reason }),
  markPicked: id => post(`/api/center/pkg/${id}/picked`),
  handled: () => get('/api/center/handled'),
  drafts: () => get('/api/center/drafts'),
  draftSent: id => post(`/api/center/draft/${id}/sent`),
};

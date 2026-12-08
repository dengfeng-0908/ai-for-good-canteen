// 数据层：SQLite 表结构、加密、操作记录。所有时间都由服务器取，接口不接受客户端传来的状态时间。
'use strict';
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS canteens (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, short TEXT NOT NULL, village TEXT NOT NULL,
  address TEXT NOT NULL, phone_enc TEXT, conversions TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY, role TEXT NOT NULL, name TEXT NOT NULL, phone_enc TEXT,
  canteen_id INTEGER, token TEXT UNIQUE, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, code TEXT NOT NULL, canteen_id INTEGER NOT NULL,
  round INTEGER NOT NULL DEFAULT 1, collect_date TEXT NOT NULL, beneficiaries TEXT,
  demand TEXT NOT NULL, arrive_window TEXT, deadline TEXT,
  pledge_status TEXT NOT NULL DEFAULT '进行中', status TEXT NOT NULL DEFAULT '进行中', published_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pledges (
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, round INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL, raw_line TEXT, row_key TEXT, donor_name TEXT, item TEXT, qty_raw TEXT,
  qty REAL, unit TEXT, spec TEXT, delivery TEXT, demand_idx INTEGER, conv_qty REAL,
  uncertain TEXT NOT NULL DEFAULT '[]', confirmed INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0,
  imported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS registrations (
  id INTEGER PRIMARY KEY, batch_id INTEGER NOT NULL, display_name TEXT, anonymous INTEGER NOT NULL DEFAULT 0,
  tail_hmac TEXT, tail_enc TEXT, note TEXT, card_raw TEXT, card_final TEXT NOT NULL,
  source TEXT NOT NULL, donor_token TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS packages (
  id INTEGER PRIMARY KEY, batch_id INTEGER, batch_candidate INTEGER NOT NULL DEFAULT 0,
  canteen_id INTEGER NOT NULL, registration_id INTEGER, pledge_id INTEGER,
  courier TEXT, waybill TEXT, pickup_code TEXT, pickup_place TEXT,
  arrival_text TEXT, arrival_at TEXT, arrival_source TEXT, dest TEXT, piece TEXT,
  items TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL,
  flag_unclaimed INTEGER NOT NULL DEFAULT 0, flag_mismatch INTEGER NOT NULL DEFAULT 0, flag_problem INTEGER NOT NULL DEFAULT 0,
  problem_note TEXT, mismatch_note TEXT, source TEXT NOT NULL,
  picked_by INTEGER, in_transit_at TEXT, waiting_at TEXT, picked_at TEXT, counted_at TEXT, verified_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS counts (
  id INTEGER PRIMARY KEY, package_id INTEGER UNIQUE NOT NULL, volunteer_id INTEGER NOT NULL, trip_id INTEGER,
  items TEXT NOT NULL, label_photo_id INTEGER, waybill_read TEXT, waybill_match INTEGER,
  started_at TEXT, submitted_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS count_starts (package_id INTEGER NOT NULL, volunteer_id INTEGER NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS trips (
  id INTEGER PRIMARY KEY, canteen_id INTEGER NOT NULL, volunteer_id INTEGER NOT NULL,
  confirmer_name TEXT NOT NULL, confirmed_at TEXT NOT NULL, dissent TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS verifications (
  id INTEGER PRIMARY KEY, package_id INTEGER UNIQUE NOT NULL, by_id INTEGER, by_name TEXT, at TEXT NOT NULL,
  batch_id INTEGER, registration_id INTEGER, pledge_id INTEGER, public_photos TEXT NOT NULL DEFAULT '[]',
  keep_mismatch INTEGER NOT NULL DEFAULT 0, conclusion TEXT
);
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, file TEXT NOT NULL, batch_id INTEGER, package_id INTEGER,
  registration_id INTEGER, uploader_role TEXT NOT NULL, uploader_id INTEGER, uploaded_at TEXT NOT NULL,
  is_public INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS drafts (
  id INTEGER PRIMARY KEY, batch_id INTEGER, kind TEXT NOT NULL, ref TEXT, text TEXT NOT NULL,
  created_at TEXT NOT NULL, sent_at TEXT
);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, role TEXT NOT NULL, actor_id INTEGER, actor_name TEXT,
  entity TEXT NOT NULL, entity_id INTEGER, field TEXT, before TEXT, after TEXT, how TEXT NOT NULL
);
-- 每次调看图模型记一行：按天数次数、加积分，到了上限关掉识别。不记 IP
CREATE TABLE IF NOT EXISTS vision_usage (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, day TEXT NOT NULL, staff INTEGER NOT NULL, kind TEXT NOT NULL,
  ok INTEGER NOT NULL, ms INTEGER, credits REAL
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit BEGIN SELECT RAISE(ABORT, '操作记录不能改'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit BEGIN SELECT RAISE(ABORT, '操作记录不能删'); END;
`;

// 老库补列：表已经在了，CREATE TABLE IF NOT EXISTS 不会加新列。缺哪列就加哪列，原有数据不动
const ADD_COLUMNS = {
  // 批次的收件信息（志愿者服务点的公开收件人、电话、地址），公开在批次页上
  batches: {
    recv_name: 'TEXT', recv_phone: 'TEXT', recv_address: 'TEXT',
    // 日常筹物 / 特殊任务（新食堂开业、重阳节这类）；特殊任务有标题和一句话缘由，都公开在募捐广场上
    kind: "TEXT NOT NULL DEFAULT '日常'", title: 'TEXT', story: 'TEXT',
  },
  // 登记时说「没认捐过，直接买的」：登记的物品记成一条认捐（来源「直接登记」），记下是哪次登记
  // donor_token：网上认捐是哪部手机认的（和登记用同一个浏览器标记），「我的捐赠」页凭它列回来；不公开
  pledges: { registration_id: 'INTEGER', donor_token: 'TEXT' },
};
function migrate(db) {
  for (const [table, cols] of Object.entries(ADD_COLUMNS)) {
    const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));
    for (const [col, type] of Object.entries(cols)) if (!have.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

function open(dataDir, secret) {
  fs.mkdirSync(path.join(dataDir, 'photos'), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'canteen.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  migrate(db);
  const key = crypto.createHash('sha256').update('enc:' + secret).digest();
  const hkey = crypto.createHash('sha256').update('hmac:' + secret).digest();

  const api = {
    raw: db,
    dataDir,
    now: () => new Date().toISOString(),
    all: (sql, ...a) => db.prepare(sql).all(...a),
    get: (sql, ...a) => db.prepare(sql).get(...a),
    run: (sql, ...a) => db.prepare(sql).run(...a),
    tx(fn) {
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    // 手机号、尾号加密存（AES-256-GCM）
    enc(s) {
      if (s == null || s === '') return null;
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', key, iv);
      const out = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
      return [iv, c.getAuthTag(), out].map(b => b.toString('base64')).join('.');
    },
    dec(s) {
      if (!s) return null;
      const [iv, tag, data] = s.split('.').map(x => Buffer.from(x, 'base64'));
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    },
    hmac: s => crypto.createHmac('sha256', hkey).update(String(s)).digest('hex'),
    // 操作记录：只往里加
    audit(actor, entity, entityId, field, before, after, how = '人填') {
      db.prepare('INSERT INTO audit (at, role, actor_id, actor_name, entity, entity_id, field, before, after, how) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(new Date().toISOString(), actor.role, actor.id ?? null, actor.name ?? null, entity, entityId ?? null, field ?? null,
          before == null ? null : String(before), after == null ? null : String(after), how);
    },
  };
  return api;
}

module.exports = { open };

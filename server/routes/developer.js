const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../database');
const config = require('../config');
const { requireAuth, requireDeveloperMode } = require('../middleware/auth');
const { security } = require('../services/audit');
const rate = require('../middleware/rate-limit');

const router = express.Router();

function canEnterDev(user) {
  if (user.roles.includes('developer')) return true;
  const p = db.prepare('SELECT 1 FROM user_permissions WHERE user_id = ? AND permission_key = ?')
    .get(user.id, 'developer_access');
  return !!p;
}

router.post('/login', requireAuth, (req, res) => {
  const { password } = req.body || {};
  if (typeof password !== 'string') return res.status(400).json({ error: 'Некорректный запрос' });

  const key = 'dev:' + req.user.id;
  if (rate.isLocked(key)) {
    security(req, { event_type: 'developer_login_blocked', severity: 'warn' });
    return res.status(429).json({ error: 'Слишком много попыток' });
  }

  const u = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(req.user.id);
  const ok = u && bcrypt.compareSync(password, u.password_hash) && canEnterDev(req.user);

  rate.recordAttempt(key, req.ip, !!ok);

  if (!ok) {
    security(req, { event_type: 'developer_login_failed', severity: 'warn' });
    return res.status(401).json({ error: 'Неверные данные или недостаточно прав' });
  }

  const expires = Date.now() + config.developerSessionTtlMs;
  db.prepare('UPDATE sessions SET developer_mode = 1, developer_expires = ? WHERE id = ?')
    .run(expires, req.session.id);
  db.prepare('INSERT INTO developer_sessions(session_id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(req.session.id, req.user.id, Date.now(), expires);
  security(req, { event_type: 'developer_login_success', severity: 'info' });
  res.json({ ok: true, expires });
});

router.post('/logout', requireAuth, (req, res) => {
  const now = Date.now();
  db.prepare('UPDATE sessions SET developer_mode = 0, developer_expires = NULL WHERE id = ?').run(req.session.id);
  db.prepare(`UPDATE developer_sessions SET ended_at = ?, ended_reason = 'user_logout'
              WHERE session_id = ? AND ended_at IS NULL`).run(now, req.session.id);
  security(req, { event_type: 'developer_logout' });
  res.json({ ok: true });
});

router.get('/status', requireAuth, (req, res) => {
  res.json({
    active: req.session.developer_mode === 1 && req.session.developer_expires > Date.now(),
    expires: req.session.developer_expires,
    canEnter: canEnterDev(req.user),
  });
});

router.get('/audit-logs', requireAuth, requireDeveloperMode, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 25, 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const user = req.query.user || null;
  const table = req.query.table || null;
  const action = req.query.action || null;
  const q = req.query.q || null;
  const sort = req.query.sort === 'asc' ? 'ASC' : 'DESC';

  const where = []; const params = [];
  if (user) { where.push('username = ?'); params.push(user); }
  if (table) { where.push('table_name = ?'); params.push(table); }
  if (action) { where.push('action = ?'); params.push(action); }
  if (q) { where.push('(old_value LIKE ? OR new_value LIKE ? OR username LIKE ?)'); const like = `%${q}%`; params.push(like, like, like); }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM audit_logs ${whereSql}`).get(...params).c;
  const rows = db.prepare(`SELECT * FROM audit_logs ${whereSql} ORDER BY created_at ${sort} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  res.json({ total, limit, offset, rows });
});

router.get('/security-logs', requireAuth, requireDeveloperMode, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 25, 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const type = req.query.type || null;
  const where = []; const params = [];
  if (type) { where.push('event_type = ?'); params.push(type); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM security_logs ${whereSql}`).get(...params).c;
  const rows = db.prepare(`SELECT * FROM security_logs ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  res.json({ total, limit, offset, rows });
});

router.get('/system-status', requireAuth, requireDeveloperMode, (req, res) => {
  const now = Date.now();
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const tableCount = db.prepare('SELECT COUNT(*) AS c FROM tables').get().c;
  const dbOk = (() => { try { db.prepare('SELECT 1').get(); return true; } catch { return false; } })();
  const recentErrors = db.prepare(`SELECT COUNT(*) AS c FROM security_logs
    WHERE severity IN ('warn','error') AND created_at >= ?`).get(now - 24 * 3600 * 1000).c;
  res.json({
    version: config.version,
    nodeEnv: config.nodeEnv,
    dbConnected: dbOk,
    userCount,
    tableCount,
    uptimeSec: Math.floor(process.uptime()),
    recentErrors24h: recentErrors,
    serverTime: new Date(now).toISOString(),
  });
});

module.exports = router;

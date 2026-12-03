const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('../database');
const config = require('../config');
const { security } = require('../services/audit');
const rate = require('../middleware/rate-limit');

const router = express.Router();

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const userRe = /^[a-zA-Z0-9_.-]{3,32}$/;

function setCookies(res, sid, csrf) {
  const common = { httpOnly: false, sameSite: 'lax', secure: config.isProd, path: '/' };
  res.cookie('sid', sid, { ...common, httpOnly: true, maxAge: config.sessionTtlMs });
  res.cookie('csrf_token', csrf, { ...common, httpOnly: false, maxAge: config.sessionTtlMs });
}

function createSession(userId, req) {
  const sid = crypto.randomBytes(32).toString('hex');
  const csrf = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(`
    INSERT INTO sessions(id, user_id, csrf_token, created_at, expires_at, ip, user_agent)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(sid, userId, csrf, now, now + config.sessionTtlMs,
    (req.ip || '').replace(/^::ffff:/, ''), req.headers['user-agent'] || null);
  return { sid, csrf };
}

router.post('/register', (req, res) => {
  const { email, username, password } = req.body || {};
  if (typeof email !== 'string' || !emailRe.test(email) || email.length > 254) {
    return res.status(400).json({ error: 'Некорректный email' });
  }
  if (typeof username !== 'string' || !userRe.test(username)) {
    return res.status(400).json({ error: 'Логин: 3-32 символа (a-z, 0-9, _, ., -)' });
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Пароль: 8-128 символов' });
  }

  const hash = bcrypt.hashSync(password, 12);
  const now = Date.now();
  let userId;
  try {
    const info = db.prepare(`
      INSERT INTO users(email, username, password_hash, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(email.toLowerCase(), username, hash, now, now);
    userId = info.lastInsertRowid;
  } catch (e) {
    return res.status(400).json({ error: 'Email или логин уже занят' });
  }

  // ВСЕГДА только reader, независимо от данных формы
  const roleId = db.prepare('SELECT id FROM roles WHERE name = ?').get('reader').id;
  db.prepare('INSERT INTO user_roles(user_id, role_id) VALUES (?, ?)').run(userId, roleId);

  const { sid, csrf } = createSession(userId, req);
  setCookies(res, sid, csrf);
  security(req, { event_type: 'user_registered', username, user_id: userId });
  res.json({ ok: true });
});

router.post('/login', (req, res) => {
  const { identifier, password } = req.body || {};
  if (typeof identifier !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Некорректный запрос' });
  }
  const id = identifier.trim().toLowerCase();
  const key = 'login:' + id;
  if (rate.isLocked(key)) {
    security(req, { event_type: 'login_blocked', severity: 'warn', message: 'Слишком много попыток', username: id });
    return res.status(429).json({ error: 'Слишком много попыток. Попробуйте позже.' });
  }

  const row = db.prepare('SELECT * FROM users WHERE (email = ? OR username = ?) AND is_active = 1')
    .get(id, identifier.trim());
  const ok = row && bcrypt.compareSync(password, row.password_hash);

  rate.recordAttempt(key, req.ip, !!ok);

  if (!ok) {
    if (row) {
      const fails = (row.failed_attempts || 0) + 1;
      const locked = fails >= config.maxLoginAttempts ? Date.now() + config.loginLockMs : null;
      db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(fails, locked, row.id);
    }
    security(req, { event_type: 'login_failed', severity: 'warn', message: 'Неудачный вход', username: id });
    return res.status(401).json({ error: 'Неверный логин или пароль' });
  }

  if (row.locked_until && row.locked_until > Date.now()) {
    return res.status(429).json({ error: 'Аккаунт временно заблокирован' });
  }

  db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').run(row.id);

  const { sid, csrf } = createSession(row.id, req);
  setCookies(res, sid, csrf);
  security(req, { event_type: 'login_success', username: row.username, user_id: row.id });
  res.json({ ok: true });
});

router.post('/logout', (req, res) => {
  if (req.session) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(req.session.id);
    security(req, { event_type: 'logout' });
  }
  res.clearCookie('sid', { path: '/' });
  res.clearCookie('csrf_token', { path: '/' });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  if (!req.user) return res.json({ user: null });
  const perms = db.prepare('SELECT permission_key FROM user_permissions WHERE user_id = ?').all(req.user.id).map(p => p.permission_key);
  res.json({
    user: {
      id: req.user.id,
      email: req.user.email,
      username: req.user.username,
      roles: req.user.roles,
      permissions: perms,
    },
    developerMode: req.session ? req.session.developer_mode === 1 : false,
    developerExpires: req.session ? req.session.developer_expires : null,
  });
});

module.exports = router;

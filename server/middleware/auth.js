const db = require('../database');
const config = require('../config');

function getRoles(userId) {
  return db.prepare(`
    SELECT r.name FROM roles r
    JOIN user_roles ur ON ur.role_id = r.id
    WHERE ur.user_id = ?
  `).all(userId).map(r => r.name);
}

function loadSession(req, _res, next) {
  req.session = null;
  req.user = null;
  const sid = req.cookies && req.cookies.sid;
  if (!sid) return next();

  const s = db.prepare('SELECT * FROM sessions WHERE id = ?').get(sid);
  if (!s) return next();

  const now = Date.now();
  if (s.expires_at < now) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    return next();
  }

  // автосброс developer-флага по истечении
  if (s.developer_mode === 1 && s.developer_expires && s.developer_expires < now) {
    db.prepare('UPDATE sessions SET developer_mode = 0, developer_expires = NULL WHERE id = ?').run(sid);
    db.prepare(`UPDATE developer_sessions SET ended_at = ?, ended_reason = 'expired'
                WHERE session_id = ? AND ended_at IS NULL`).run(now, sid);
    s.developer_mode = 0;
    s.developer_expires = null;
  }

  const u = db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(s.user_id);
  if (!u) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(sid);
    return next();
  }

  req.session = s;
  req.user = { id: u.id, email: u.email, username: u.username, roles: getRoles(u.id) };
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Не авторизован' });
  next();
}

function requireDeveloperMode(req, res, next) {
  if (!req.session || req.session.developer_mode !== 1) {
    return res.status(403).json({ error: 'Режим разработчика не активен' });
  }
  if (!req.session.developer_expires || req.session.developer_expires < Date.now()) {
    return res.status(403).json({ error: 'Сессия разработчика истекла' });
  }
  next();
}

module.exports = { loadSession, requireAuth, requireDeveloperMode, getRoles };

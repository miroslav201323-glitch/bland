const db = require('../database');

function audit(req, { action, table_name, row_id, column_name, old_value, new_value }) {
  const u = req.user || {};
  db.prepare(`
    INSERT INTO audit_logs(created_at, user_id, username, role, table_name, row_id, action, column_name, old_value, new_value, ip, request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Date.now(),
    u.id || null,
    u.username || null,
    (u.roles && u.roles[0]) || null,
    table_name || null,
    row_id || null,
    action,
    column_name || null,
    old_value != null ? String(old_value) : null,
    new_value != null ? String(new_value) : null,
    (req.ip || '').replace(/^::ffff:/, ''),
    req.id || null
  );
}

function security(req, { event_type, severity = 'info', message, username, user_id }) {
  db.prepare(`
    INSERT INTO security_logs(created_at, user_id, username, event_type, severity, message, ip, request_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    Date.now(),
    user_id || (req.user && req.user.id) || null,
    username || (req.user && req.user.username) || null,
    event_type,
    severity,
    message || null,
    (req.ip || '').replace(/^::ffff:/, ''),
    req.id || null
  );
}

module.exports = { audit, security };

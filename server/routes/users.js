const express = require('express');
const db = require('../database');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const { security } = require('../services/audit');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin'), (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.email, u.username, u.is_active, u.created_at,
      (SELECT r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = u.id LIMIT 1) AS role
    FROM users u ORDER BY u.id
  `).all();
  res.json({ users });
});

router.patch('/:id/role', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { role } = req.body || {};
  const validRoles = ['reader', 'author', 'editor', 'admin', 'developer'];
  if (!validRoles.includes(role)) return res.status(400).json({ error: 'Неизвестная роль' });

  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!u) return res.status(404).json({ error: 'Пользователь не найден' });

  const roleId = db.prepare('SELECT id FROM roles WHERE name = ?').get(role).id;
  const tx = db.transaction(() => {
    db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(id);
    db.prepare('INSERT INTO user_roles(user_id, role_id) VALUES (?, ?)').run(id, roleId);
    if (role !== 'developer') {
      // при снятии роли developer — принудительно выкидываем из dev-режима
      const now = Date.now();
      db.prepare('UPDATE sessions SET developer_mode = 0, developer_expires = NULL WHERE user_id = ?').run(id);
      db.prepare(`UPDATE developer_sessions SET ended_at = ?, ended_reason = 'role_removed'
                  WHERE user_id = ? AND ended_at IS NULL`).run(now, id);
    }
  });
  tx();
  security(req, { event_type: 'role_changed', message: `user ${id} -> ${role}`, severity: 'warn' });
  res.json({ ok: true });
});

module.exports = router;

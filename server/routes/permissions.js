const express = require('express');
const db = require('../database');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const { security } = require('../services/audit');

const router = express.Router();

router.get('/', requireAuth, requireRole('admin'), (req, res) => {
  const perms = db.prepare(`
    SELECT p.*, u.username, t.name AS table_name
    FROM permissions p
    JOIN users u ON u.id = p.user_id
    JOIN tables t ON t.id = p.table_id
    ORDER BY p.id DESC
  `).all();
  res.json({ permissions: perms });
});

router.post('/', requireAuth, requireRole('admin'), (req, res) => {
  const { user_id, table_id, can_read, can_create, can_update, can_delete } = req.body || {};
  const uid = parseInt(user_id, 10), tid = parseInt(table_id, 10);
  if (!uid || !tid) return res.status(400).json({ error: 'Нужны user_id и table_id' });
  const u = db.prepare('SELECT id FROM users WHERE id = ?').get(uid);
  const t = db.prepare('SELECT id FROM tables WHERE id = ?').get(tid);
  if (!u || !t) return res.status(404).json({ error: 'Пользователь или таблица не найдены' });

  db.prepare(`
    INSERT INTO permissions(user_id, table_id, can_read, can_create, can_update, can_delete)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, table_id) DO UPDATE SET
      can_read = excluded.can_read, can_create = excluded.can_create,
      can_update = excluded.can_update, can_delete = excluded.can_delete
  `).run(uid, tid, can_read ? 1 : 0, can_create ? 1 : 0, can_update ? 1 : 0, can_delete ? 1 : 0);
  security(req, { event_type: 'permission_changed', message: `user ${uid} table ${tid}` });
  res.json({ ok: true });
});

router.delete('/:id', requireAuth, requireRole('admin'), (req, res) => {
  const id = parseInt(req.params.id, 10);
  db.prepare('DELETE FROM permissions WHERE id = ?').run(id);
  security(req, { event_type: 'permission_removed', message: `id ${id}` });
  res.json({ ok: true });
});

module.exports = router;

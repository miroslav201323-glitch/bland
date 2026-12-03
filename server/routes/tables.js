const express = require('express');
const db = require('../database');
const { requireAuth } = require('../middleware/auth');
const { hasRole } = require('../middleware/roles');
const { audit } = require('../services/audit');

const router = express.Router();

function getPerm(user, tableId) {
  if (hasRole(user, 'admin')) {
    return { read: true, create: true, update: true, delete: true, manage: true, ownOnly: false };
  }
  const p = db.prepare('SELECT * FROM permissions WHERE user_id = ? AND table_id = ?').get(user.id, tableId);
  if (!p) return { read: false, create: false, update: false, delete: false, manage: false, ownOnly: false };
  const isEditor = hasRole(user, 'editor');
  const isAuthor = hasRole(user, 'author');
  return {
    read: !!p.can_read,
    create: !!(p.can_create && (isEditor || isAuthor)),
    update: !!(p.can_update && (isEditor || isAuthor)),
    delete: !!(p.can_delete && isEditor),
    manage: false,
    ownOnly: isAuthor && !isEditor,
  };
}

function loadTable(req, res, next) {
  const id = parseInt(req.params.id, 10);
  const t = db.prepare('SELECT * FROM tables WHERE id = ?').get(id);
  if (!t) return res.status(404).json({ error: 'Таблица не найдена' });
  req.table = t;
  next();
}

router.get('/', requireAuth, (req, res) => {
  const all = db.prepare('SELECT id, name, description, created_at FROM tables ORDER BY name').all();
  const visible = all.filter(t => getPerm(req.user, t.id).read);
  res.json({ tables: visible });
});

router.post('/', requireAuth, (req, res) => {
  if (!hasRole(req.user, 'admin')) return res.status(403).json({ error: 'Только администратор может создавать таблицы' });
  const { name, description, columns } = req.body || {};
  if (typeof name !== 'string' || name.length < 1 || name.length > 64) {
    return res.status(400).json({ error: 'Название: 1-64 символа' });
  }
  if (!Array.isArray(columns) || columns.length === 0) {
    return res.status(400).json({ error: 'Нужна хотя бы одна колонка' });
  }
  const now = Date.now();
  try {
    const tx = db.transaction(() => {
      const info = db.prepare('INSERT INTO tables(name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(name, description || null, req.user.id, now, now);
      const tableId = info.lastInsertRowid;
      const colIns = db.prepare('INSERT INTO columns(table_id, name, type, position) VALUES (?, ?, ?, ?)');
      columns.forEach((c, i) => {
        colIns.run(tableId, String(c.name).slice(0, 64), ['text', 'number', 'date', 'boolean'].includes(c.type) ? c.type : 'text', i);
      });
      audit(req, { action: 'table_created', table_name: name });
      return tableId;
    });
    res.json({ id: tx() });
  } catch (e) {
    res.status(400).json({ error: 'Таблица с таким именем уже существует' });
  }
});

router.patch('/:id', requireAuth, loadTable, (req, res) => {
  if (!hasRole(req.user, 'admin')) return res.status(403).json({ error: 'Нет прав' });
  const { name, description, columns, removeColumnIds } = req.body || {};
  const t = req.table;
  const tx = db.transaction(() => {
    if (typeof name === 'string' && name !== t.name) {
      db.prepare('UPDATE tables SET name = ?, updated_at = ? WHERE id = ?').run(name.slice(0, 64), Date.now(), t.id);
      audit(req, { action: 'table_renamed', table_name: name, old_value: t.name, new_value: name });
    }
    if (typeof description === 'string') {
      db.prepare('UPDATE tables SET description = ?, updated_at = ? WHERE id = ?').run(description, Date.now(), t.id);
    }
    // обновление существующих колонок
    if (Array.isArray(columns)) {
      columns.forEach((c, i) => {
        if (c.id) {
          db.prepare('UPDATE columns SET name = ?, type = ?, position = ?, hidden = ?, width = ? WHERE id = ? AND table_id = ?')
            .run(String(c.name || '').slice(0, 64), c.type || 'text', i, c.hidden ? 1 : 0, parseInt(c.width, 10) || 160, c.id, t.id);
          audit(req, { action: 'column_updated', table_name: name || t.name, column_name: c.name });
        } else if (c.name) {
          db.prepare('INSERT INTO columns(table_id, name, type, position) VALUES (?, ?, ?, ?)')
            .run(t.id, String(c.name).slice(0, 64), ['text', 'number', 'date', 'boolean'].includes(c.type) ? c.type : 'text', i);
          audit(req, { action: 'column_added', table_name: name || t.name, column_name: c.name });
        }
      });
    }
    if (Array.isArray(removeColumnIds)) {
      removeColumnIds.forEach(cid => {
        db.prepare('DELETE FROM columns WHERE id = ? AND table_id = ?').run(cid, t.id);
        audit(req, { action: 'column_removed', table_name: name || t.name, column_name: String(cid) });
      });
    }
  });
  tx();
  res.json({ ok: true });
});

router.delete('/:id', requireAuth, loadTable, (req, res) => {
  if (!hasRole(req.user, 'admin')) return res.status(403).json({ error: 'Нет прав' });
  audit(req, { action: 'table_deleted', table_name: req.table.name });
  db.prepare('DELETE FROM tables WHERE id = ?').run(req.table.id);
  res.json({ ok: true });
});

router.get('/:id/rows', requireAuth, loadTable, (req, res) => {
  const perm = getPerm(req.user, req.table.id);
  if (!perm.read) return res.status(403).json({ error: 'Нет доступа к таблице' });

  const columns = db.prepare('SELECT id, name, type, position, hidden, width FROM columns WHERE table_id = ? ORDER BY position').all(req.table.id);
  const rows = db.prepare('SELECT id, created_by, created_at, updated_at FROM rows WHERE table_id = ? ORDER BY id').all(req.table.id);
  const cells = db.prepare(`SELECT c.row_id, c.column_id, c.value FROM cells c
    JOIN rows r ON r.id = c.row_id WHERE r.table_id = ?`).all(req.table.id);

  const cellMap = {};
  for (const c of cells) {
    if (!cellMap[c.row_id]) cellMap[c.row_id] = {};
    cellMap[c.row_id][c.column_id] = c.value;
  }
  res.json({
    table: req.table,
    columns,
    rows: rows.map(r => ({ ...r, cells: cellMap[r.id] || {} })),
    perms: perm,
  });
});

router.post('/:id/rows', requireAuth, loadTable, (req, res) => {
  const perm = getPerm(req.user, req.table.id);
  if (!perm.create) return res.status(403).json({ error: 'Нет прав на добавление' });
  const cells = req.body && req.body.cells;
  if (!cells || typeof cells !== 'object') return res.status(400).json({ error: 'Нет данных' });

  const now = Date.now();
  const tx = db.transaction(() => {
    const info = db.prepare('INSERT INTO rows(table_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(req.table.id, req.user.id, now, now);
    const rowId = info.lastInsertRowid;
    const validCols = db.prepare('SELECT id FROM columns WHERE table_id = ?').all(req.table.id).map(c => c.id);
    for (const [cid, val] of Object.entries(cells)) {
      const cidn = parseInt(cid, 10);
      if (!validCols.includes(cidn)) continue;
      db.prepare('INSERT INTO cells(row_id, column_id, value) VALUES (?, ?, ?)').run(rowId, cidn, val == null ? null : String(val));
    }
    audit(req, { action: 'row_created', table_name: req.table.name, row_id: rowId });
    return rowId;
  });
  res.json({ id: tx() });
});

router.patch('/:id/rows/:rowId', requireAuth, loadTable, (req, res) => {
  const perm = getPerm(req.user, req.table.id);
  if (!perm.update) return res.status(403).json({ error: 'Нет прав на изменение' });
  const rowId = parseInt(req.params.rowId, 10);
  const row = db.prepare('SELECT * FROM rows WHERE id = ? AND table_id = ?').get(rowId, req.table.id);
  if (!row) return res.status(404).json({ error: 'Строка не найдена' });
  if (perm.ownOnly && row.created_by !== req.user.id) {
    return res.status(403).json({ error: 'Можно изменять только свои строки' });
  }
  const cells = (req.body && req.body.cells) || {};
  const validCols = db.prepare('SELECT id, name FROM columns WHERE table_id = ?').all(req.table.id);
  const colMap = Object.fromEntries(validCols.map(c => [c.id, c.name]));

  const tx = db.transaction(() => {
    for (const [cid, val] of Object.entries(cells)) {
      const cidn = parseInt(cid, 10);
      if (!colMap[cidn]) continue;
      const prev = db.prepare('SELECT value FROM cells WHERE row_id = ? AND column_id = ?').get(rowId, cidn);
      db.prepare('INSERT INTO cells(row_id, column_id, value) VALUES (?, ?, ?) ON CONFLICT(row_id, column_id) DO UPDATE SET value = excluded.value')
        .run(rowId, cidn, val == null ? null : String(val));
      audit(req, {
        action: 'cell_updated', table_name: req.table.name, row_id: rowId,
        column_name: colMap[cidn], old_value: prev ? prev.value : null, new_value: val,
      });
    }
    db.prepare('UPDATE rows SET updated_at = ? WHERE id = ?').run(Date.now(), rowId);
  });
  tx();
  res.json({ ok: true });
});

router.delete('/:id/rows/:rowId', requireAuth, loadTable, (req, res) => {
  const perm = getPerm(req.user, req.table.id);
  if (!perm.delete) return res.status(403).json({ error: 'Нет прав на удаление' });
  const rowId = parseInt(req.params.rowId, 10);
  const row = db.prepare('SELECT * FROM rows WHERE id = ? AND table_id = ?').get(rowId, req.table.id);
  if (!row) return res.status(404).json({ error: 'Строка не найдена' });
  if (perm.ownOnly && row.created_by !== req.user.id) return res.status(403).json({ error: 'Только свои строки' });
  audit(req, { action: 'row_deleted', table_name: req.table.name, row_id: rowId });
  db.prepare('DELETE FROM rows WHERE id = ?').run(rowId);
  res.json({ ok: true });
});

module.exports = router;

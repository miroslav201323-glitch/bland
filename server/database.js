const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const config = require('./config');

const dbDir = path.dirname(config.dbPath);
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function runSchema() {
  const schema = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
  db.exec(schema);
  const roles = [
    ['reader', 'Просмотр разрешённых таблиц'],
    ['author', 'Создание и редактирование своих записей'],
    ['editor', 'Редактирование любых записей в разрешённых таблицах'],
    ['admin', 'Управление пользователями и разрешениями'],
    ['developer', 'Доступ к панели разработчика'],
  ];
  const ins = db.prepare('INSERT OR IGNORE INTO roles(name, description) VALUES (?, ?)');
  for (const r of roles) ins.run(r[0], r[1]);
}
runSchema();

module.exports = db;

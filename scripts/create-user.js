// Использование: node scripts/create-user.js admin <email> <username> <password>
//                node scripts/create-user.js developer <email> <username> <password>
const bcrypt = require('bcryptjs');
const db = require('../server/database');

const [, , role, email, username, password] = process.argv;
if (!role || !email || !username || !password) {
  console.error('Использование: node scripts/create-user.js <role> <email> <username> <password>');
  process.exit(1);
}
const valid = ['reader','author','editor','admin','developer'];
if (!valid.includes(role)) { console.error('Неизвестная роль'); process.exit(1); }

const hash = bcrypt.hashSync(password, 12);
const now = Date.now();
const info = db.prepare('INSERT INTO users(email, username, password_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
  .run(email.toLowerCase(), username, hash, now, now);
const roleId = db.prepare('SELECT id FROM roles WHERE name = ?').get(role).id;
db.prepare('INSERT INTO user_roles(user_id, role_id) VALUES (?, ?)').run(info.lastInsertRowid, roleId);
if (role === 'developer') {
  db.prepare('INSERT OR IGNORE INTO user_permissions(user_id, permission_key) VALUES (?, ?)').run(info.lastInsertRowid, 'developer_access');
}
console.log(`Создан ${role}: ${email} / ${username}`);

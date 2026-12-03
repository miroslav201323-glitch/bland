const db = require('../database');
const config = require('../config');

function countFailures(identifier, sinceMs) {
  const row = db.prepare(`
    SELECT COUNT(*) AS c FROM login_attempts
    WHERE identifier = ? AND success = 0 AND created_at >= ?
  `).get(identifier, Date.now() - sinceMs);
  return row.c;
}

function recordAttempt(identifier, ip, success) {
  db.prepare('INSERT INTO login_attempts(identifier, ip, success, created_at) VALUES (?, ?, ?, ?)')
    .run(identifier, ip || null, success ? 1 : 0, Date.now());
}

function isLocked(identifier) {
  return countFailures(identifier, config.loginLockMs) >= config.maxLoginAttempts;
}

module.exports = { countFailures, recordAttempt, isLocked };

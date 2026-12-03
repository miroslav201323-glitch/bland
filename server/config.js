require('dotenv').config();

const int = (v, d) => (v ? parseInt(v, 10) : d);

module.exports = {
  port: int(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  sessionSecret: process.env.SESSION_SECRET || 'dev-secret-please-change',
  dbPath: process.env.DB_PATH || './database/app.db',
  sessionTtlMs: int(process.env.SESSION_TTL_MS, 8 * 60 * 60 * 1000),
  developerSessionTtlMs: int(process.env.DEVELOPER_SESSION_TTL_MS, 30 * 60 * 1000),
  maxLoginAttempts: int(process.env.MAX_LOGIN_ATTEMPTS, 5),
  loginLockMs: int(process.env.LOGIN_LOCK_MS, 15 * 60 * 1000),
  version: '1.0.0',
};

const express = require('express');
const cookieParser = require('cookie-parser');
const path = require('path');
const config = require('./config');
require('./database'); // init
const requestId = require('./middleware/request-id');
const { loadSession } = require('./middleware/auth');
const csrfProtection = require('./middleware/csrf');

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
app.use(requestId);

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'self'");
  next();
});

app.use(loadSession);
app.use(csrfProtection);

app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/tables', require('./routes/tables'));
app.use('/api/permissions', require('./routes/permissions'));
app.use('/api/developer', require('./routes/developer'));

// Явная проверка на серверную авторизацию для прямой загрузки developer.html
app.get('/developer.html', loadSession, (req, res, next) => {
  if (!req.user || req.session.developer_mode !== 1 || !req.session.developer_expires || req.session.developer_expires < Date.now()) {
    return res.redirect('/login.html');
  }
  next();
});

app.use(express.static(path.join(__dirname, '..', 'client')));

// Central error handler — никаких стектрейсов клиенту
app.use((err, req, res, _next) => {
  console.error('ERR', err.message);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

app.listen(config.port, () => {
  console.log(`Server running on http://localhost:${config.port} [${config.nodeEnv}]`);
});

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

module.exports = function csrfProtection(req, res, next) {
  if (SAFE.has(req.method)) return next();
  // При логине сессии ещё нет — пропускаем (там защита rate-limit + SameSite)
  if (!req.session) return next();
  const header = req.headers['x-csrf-token'];
  if (!header || header !== req.session.csrf_token) {
    return res.status(403).json({ error: 'CSRF-токен недействителен' });
  }
  next();
};

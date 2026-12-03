function hasRole(user, ...roles) {
  return user && user.roles && roles.some(r => user.roles.includes(r));
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Не авторизован' });
    if (!hasRole(req.user, ...roles)) return res.status(403).json({ error: 'Доступ запрещён' });
    next();
  };
}

module.exports = { hasRole, requireRole };

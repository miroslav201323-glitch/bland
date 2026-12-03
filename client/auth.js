// Общие утилиты: fetch с CSRF, тост, модалки
window.API = (function () {
  function getCookie(name) {
    return document.cookie.split('; ').find(c => c.startsWith(name + '='))?.split('=')[1] || '';
  }
  async function api(url, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    if (opts.body && !(opts.body instanceof FormData)) {
      headers['Content-Type'] = 'application/json';
      if (typeof opts.body !== 'string') opts.body = JSON.stringify(opts.body);
    }
    const csrf = getCookie('csrf_token');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    const res = await fetch(url, { credentials: 'same-origin', ...opts, headers });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : null;
    if (!res.ok) {
      const err = new Error(data?.error || `HTTP ${res.status}`);
      err.status = res.status; err.data = data;
      throw err;
    }
    return data;
  }
  function toast(msg, type = '') {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div'); el.id = 'toast'; el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'toast show ' + type;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 3000);
  }
  function applyTheme() {
    const theme = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', theme);
  }
  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') || 'light';
    const next = cur === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('theme', next);
  }
  applyTheme();
  return { api, toast, getCookie, toggleTheme };
})();

window.Auth = (function () {
  async function me() {
    try { return await API.api('/api/auth/me'); } catch { return { user: null }; }
  }
  async function logout() {
    await API.api('/api/auth/logout', { method: 'POST' });
    location.href = '/login.html';
  }
  async function requireUser() {
    const r = await me();
    if (!r.user) { location.href = '/login.html'; return null; }
    return r;
  }
  return { me, logout, requireUser };
})();

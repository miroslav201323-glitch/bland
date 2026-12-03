(function () {
  let aOffset = 0, aTotal = 0, aLimit = 25;
  let sOffset = 0, sTotal = 0, sLimit = 25;

  const $ = id => document.getElementById(id);

  async function init() {
    try {
      const me = await Auth.me();
      if (!me.user) return location.href = '/login.html';
      $('userInfo').textContent = `${me.user.username} (${me.user.roles.join(', ')})`;
      if (!me.developerMode) {
        API.toast('Режим разработчика не активен', 'err');
        setTimeout(() => location.href = '/dashboard.html', 800);
        return;
      }
      if (me.developerExpires) {
        $('devExpiry').textContent = 'Истекает: ' + new Date(me.developerExpires).toLocaleString();
      }
      await loadSystem();
      await loadAudit();
      await loadSecurity();
    } catch (err) { API.toast(err.message, 'err'); }
  }

  async function loadSystem() {
    try {
      const s = await API.api('/api/developer/system-status');
      const el = $('systemStatus');
      el.innerHTML = '';
      const items = [
        ['Версия', s.version], ['Среда', s.nodeEnv],
        ['БД', s.dbConnected ? 'Подключена' : 'Ошибка'],
        ['Пользователей', s.userCount], ['Таблиц', s.tableCount],
        ['Uptime, сек', s.uptimeSec], ['Ошибок 24ч', s.recentErrors24h],
        ['Время', new Date(s.serverTime).toLocaleString()]
      ];
      items.forEach(([k, v]) => {
        const d = document.createElement('div'); d.className = 'card';
        const kk = document.createElement('div'); kk.className = 'muted'; kk.textContent = k;
        const vv = document.createElement('div'); vv.style.fontSize = '18px'; vv.style.fontWeight = '600'; vv.textContent = v;
        d.appendChild(kk); d.appendChild(vv); el.appendChild(d);
      });
    } catch (err) { API.toast(err.message, 'err'); }
  }

  async function loadAudit() {
    try {
      const params = new URLSearchParams({
        limit: aLimit, offset: aOffset,
        user: $('fUser').value || '',
        table: $('fTable').value || '',
        action: $('fAction').value || '',
        q: $('fQ').value || '',
        sort: $('fSort').value,
      });
      const r = await API.api('/api/developer/audit-logs?' + params);
      aTotal = r.total;
      const el = $('auditTable');
      el.innerHTML = '';
      const tbl = document.createElement('table');
      tbl.innerHTML = '<thead><tr><th>Дата</th><th>Пользователь</th><th>Роль</th><th>Таблица</th><th>ID</th><th>Действие</th><th>IP</th><th>Req</th><th></th></tr></thead><tbody></tbody>';
      const tb = tbl.querySelector('tbody');
      r.rows.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${new Date(row.created_at).toLocaleString()}</td>
          <td>${row.username || '—'}</td>
          <td>${row.role || '—'}</td>
          <td>${row.table_name || '—'}</td>
          <td>${row.row_id || '—'}</td>
          <td>${row.action}</td>
          <td>${maskIp(row.ip)}</td>
          <td>${row.request_id || '—'}</td>`;
        const td = document.createElement('td');
        const b = document.createElement('button'); b.textContent = '…';
        b.onclick = () => showAuditDetail(row);
        td.appendChild(b); tr.appendChild(td);
        tb.appendChild(tr);
      });
      el.appendChild(tbl);
      $('aInfo').textContent = `стр. ${Math.floor(aOffset / aLimit) + 1} — всего ${aTotal}`;
      $('aPrev').disabled = aOffset === 0;
      $('aNext').disabled = aOffset + aLimit >= aTotal;
    } catch (err) { API.toast(err.message, 'err'); }
  }

  function showAuditDetail(row) {
    const body = $('detailBody');
    body.innerHTML = '';
    const h = document.createElement('h2'); h.textContent = 'Событие #' + row.id; body.appendChild(h);
    const dl = document.createElement('table');
    const fields = ['created_at','username','role','table_name','row_id','action','column_name','old_value','new_value','ip','request_id'];
    fields.forEach(f => {
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.textContent = f;
      const td = document.createElement('td');
      td.textContent = f === 'created_at' ? new Date(row[f]).toLocaleString() : (row[f] ?? '—');
      tr.appendChild(th); tr.appendChild(td);
      dl.appendChild(tr);
    });
    body.appendChild(dl);
    const close = document.createElement('button');
    close.textContent = 'Закрыть'; close.className = 'primary';
    close.onclick = () => $('detailModal').classList.remove('open');
    body.appendChild(close);
    $('detailModal').classList.add('open');
  }

  function maskIp(ip) {
    if (!ip) return '—';
    if (ip.includes('.')) return ip.split('.').slice(0, 3).join('.') + '.x';
    return ip.slice(0, 8) + '…';
  }

  async function loadSecurity() {
    try {
      const params = new URLSearchParams({ limit: sLimit, offset: sOffset, type: $('fType').value || '' });
      const r = await API.api('/api/developer/security-logs?' + params);
      sTotal = r.total;
      const el = $('secTable');
      el.innerHTML = '';
      const tbl = document.createElement('table');
      tbl.innerHTML = '<thead><tr><th>Дата</th><th>Событие</th><th>Уровень</th><th>Пользователь</th><th>IP</th><th>Сообщение</th></tr></thead><tbody></tbody>';
      const tb = tbl.querySelector('tbody');
      r.rows.forEach(row => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${new Date(row.created_at).toLocaleString()}</td>
          <td>${row.event_type}</td>
          <td>${row.severity}</td>
          <td>${row.username || '—'}</td>
          <td>${maskIp(row.ip)}</td>
          <td>${row.message || ''}</td>`;
        tb.appendChild(tr);
      });
      el.appendChild(tbl);
      $('sInfo').textContent = `стр. ${Math.floor(sOffset / sLimit) + 1} — всего ${sTotal}`;
      $('sPrev').disabled = sOffset === 0;
      $('sNext').disabled = sOffset + sLimit >= sTotal;
    } catch (err) { API.toast(err.message, 'err'); }
  }

  $('reloadAudit').onclick = () => { aOffset = 0; loadAudit(); };
  $('aPrev').onclick = () => { aOffset = Math.max(0, aOffset - aLimit); loadAudit(); };
  $('aNext').onclick = () => { aOffset += aLimit; loadAudit(); };
  $('fLimit').onchange = () => { aLimit = parseInt($('fLimit').value, 10); aOffset = 0; loadAudit(); };

  $('reloadSec').onclick = () => { sOffset = 0; loadSecurity(); };
  $('sPrev').onclick = () => { sOffset = Math.max(0, sOffset - sLimit); loadSecurity(); };
  $('sNext').onclick = () => { sOffset += sLimit; loadSecurity(); };
  $('sLimit').onchange = () => { sLimit = parseInt($('sLimit').value, 10); sOffset = 0; loadSecurity(); };

  $('exitDev').onclick = async () => {
    try {
      await API.api('/api/developer/logout', { method: 'POST' });
      API.toast('Режим разработчика завершён', 'ok');
      setTimeout(() => location.href = '/dashboard.html', 500);
    } catch (err) { API.toast(err.message, 'err'); }
  };
  $('themeBtn').onclick = () => API.toggleTheme();

  init();
})();

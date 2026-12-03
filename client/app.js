(function () {
  let ME = null;
  let CURRENT_TABLE = null;

  const $ = id => document.getElementById(id);

  function openModal(id) { $(id).classList.add('open'); }
  function closeModal(id) { $(id).classList.remove('open'); }

  async function loadMe() {
    const r = await Auth.requireUser();
    if (!r) return;
    ME = r;
    $('userInfo').textContent = `${r.user.username} (${r.user.roles.join(', ')})`;
    if (r.developerMode) {
      $('devStatus').innerHTML = '<span class="badge dev">Режим разработчика активен</span>';
    } else {
      $('devStatus').innerHTML = '<span class="badge">Режим разработчика не активен</span>';
    }
    if (r.user.roles.includes('admin')) $('adminCard').style.display = '';
  }

  async function loadTables() {
    try {
      const { tables } = await API.api('/api/tables');
      const list = $('tableList');
      list.innerHTML = '';
      if (tables.length === 0) {
        $('emptyState').style.display = '';
        return;
      }
      $('emptyState').style.display = 'none';
      for (const t of tables) {
        const d = document.createElement('div');
        d.className = 'card';
        d.style.margin = '0';
        const h = document.createElement('h3');
        h.textContent = t.name;
        const p = document.createElement('p');
        p.className = 'muted';
        p.textContent = t.description || 'Без описания';
        const btn = document.createElement('button');
        btn.className = 'primary';
        btn.textContent = 'Открыть';
        btn.onclick = () => window.TableEditor.open(t.id);
        d.appendChild(h); d.appendChild(p); d.appendChild(btn);
        list.appendChild(d);
      }
    } catch (e) { API.toast(e.message, 'err'); }
  }

  // Hotkey Shift + Ctrl + D — ТОЛЬКО открыть модалку
  document.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.ctrlKey && (e.key === 'D' || e.key === 'd' || e.code === 'KeyD')) {
      e.preventDefault();
      if (ME && ME.user) openModal('devModal');
    }
  });

  $('devBtn').onclick = () => { if (ME && ME.user) openModal('devModal'); };
  $('devCancel').onclick = () => closeModal('devModal');

  $('devForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = $('devPassword').value;
    try {
      await API.api('/api/developer/login', { method: 'POST', body: { password } });
      closeModal('devModal');
      API.toast('Режим разработчика активирован', 'ok');
      location.href = '/developer.html';
    } catch (err) {
      API.toast(err.message, 'err');
    } finally {
      $('devPassword').value = '';
    }
  });

  $('logoutBtn').onclick = () => Auth.logout();
  $('themeBtn').onclick = () => API.toggleTheme();

  $('createTableBtn').onclick = () => {
    const body = $('genericModalBody');
    body.innerHTML = '';
    const h = document.createElement('h2'); h.textContent = 'Новая таблица';
    const form = document.createElement('form');
    form.className = 'grid'; form.style.gap = '12px';
    form.innerHTML = `
      <input name="name" placeholder="Название" required maxlength="64">
      <input name="description" placeholder="Описание">
      <input name="col1" placeholder="Первая колонка (например: Название)" required maxlength="64">
      <div class="row">
        <button type="button" id="ctCancel">Отмена</button>
        <button class="primary" type="submit">Создать</button>
      </div>`;
    body.appendChild(h); body.appendChild(form);
    form.querySelector('#ctCancel').onclick = () => closeModal('genericModal');
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      try {
        await API.api('/api/tables', { method: 'POST', body: {
          name: fd.get('name'), description: fd.get('description'),
          columns: [{ name: fd.get('col1'), type: 'text' }]
        }});
        closeModal('genericModal');
        API.toast('Таблица создана', 'ok');
        loadTables();
      } catch (err) { API.toast(err.message, 'err'); }
    };
    openModal('genericModal');
  };

  $('permBtn').onclick = async () => {
    const body = $('genericModalBody');
    body.innerHTML = '<h2>Разрешения</h2><p class="muted">Загрузка...</p>';
    openModal('genericModal');
    try {
      const [{ users }, { tables }, { permissions }] = await Promise.all([
        API.api('/api/users'), API.api('/api/tables'), API.api('/api/permissions')
      ]);
      body.innerHTML = '';
      const h = document.createElement('h2'); h.textContent = 'Разрешения'; body.appendChild(h);

      const form = document.createElement('form');
      form.className = 'grid'; form.style.gap = '8px';
      form.innerHTML = `
        <select name="user_id" required>${users.map(u => `<option value="${u.id}">${u.username} (${u.role||'—'})</option>`).join('')}</select>
        <select name="table_id" required>${tables.map(t => `<option value="${t.id}">${t.name}</option>`).join('')}</select>
        <div class="row">
          <label><input type="checkbox" name="can_read" checked> Чтение</label>
          <label><input type="checkbox" name="can_create"> Создание</label>
          <label><input type="checkbox" name="can_update"> Изменение</label>
          <label><input type="checkbox" name="can_delete"> Удаление</label>
        </div>
        <button class="primary" type="submit">Выдать</button>`;
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const fd = new FormData(form);
        try {
          await API.api('/api/permissions', { method: 'POST', body: {
            user_id: parseInt(fd.get('user_id'), 10),
            table_id: parseInt(fd.get('table_id'), 10),
            can_read: fd.get('can_read') ? 1 : 0,
            can_create: fd.get('can_create') ? 1 : 0,
            can_update: fd.get('can_update') ? 1 : 0,
            can_delete: fd.get('can_delete') ? 1 : 0,
          }});
          API.toast('Сохранено', 'ok');
          form.reset();
        } catch (err) { API.toast(err.message, 'err'); }
      };
      body.appendChild(form);

      const tbl = document.createElement('table');
      tbl.innerHTML = '<thead><tr><th>Польз.</th><th>Таблица</th><th>R</th><th>C</th><th>U</th><th>D</th><th></th></tr></thead><tbody></tbody>';
      const tb = tbl.querySelector('tbody');
      permissions.forEach(p => {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${p.username}</td><td>${p.table_name}</td>
          <td>${p.can_read?'✓':''}</td><td>${p.can_create?'✓':''}</td>
          <td>${p.can_update?'✓':''}</td><td>${p.can_delete?'✓':''}</td>`;
        const td = document.createElement('td');
        const del = document.createElement('button'); del.textContent = '×'; del.className = 'danger';
        del.onclick = async () => {
          await API.api('/api/permissions/' + p.id, { method: 'DELETE' });
          tr.remove();
        };
        td.appendChild(del); tr.appendChild(td);
        tb.appendChild(tr);
      });
      body.appendChild(tbl);
    } catch (err) { API.toast(err.message, 'err'); }
  };

  $('usersBtn').onclick = async () => {
    const body = $('genericModalBody');
    body.innerHTML = '<h2>Пользователи</h2><p class="muted">Загрузка...</p>';
    openModal('genericModal');
    try {
      const { users } = await API.api('/api/users');
      body.innerHTML = '';
      const h = document.createElement('h2'); h.textContent = 'Пользователи'; body.appendChild(h);
      const tbl = document.createElement('table');
      tbl.innerHTML = '<thead><tr><th>ID</th><th>Логин</th><th>Email</th><th>Роль</th></tr></thead><tbody></tbody>';
      const tb = tbl.querySelector('tbody');
      users.forEach(u => {
        const tr = document.createElement('tr');
        const sel = document.createElement('select');
        ['reader','author','editor','admin','developer'].forEach(r => {
          const o = document.createElement('option'); o.value = r; o.textContent = r;
          if (r === u.role) o.selected = true;
          sel.appendChild(o);
        });
        sel.onchange = async () => {
          try {
            await API.api('/api/users/' + u.id + '/role', { method: 'PATCH', body: { role: sel.value } });
            API.toast('Роль обновлена', 'ok');
          } catch (err) { API.toast(err.message, 'err'); }
        };
        const tdRole = document.createElement('td'); tdRole.appendChild(sel);
        tr.innerHTML = `<td>${u.id}</td><td>${u.username}</td><td>${u.email}</td>`;
        tr.appendChild(tdRole);
        tb.appendChild(tr);
      });
      body.appendChild(tbl);
    } catch (err) { API.toast(err.message, 'err'); }
  };

  window.App = { loadTables, reloadMe: loadMe };

  (async () => {
    await loadMe();
    await loadTables();
    // периодически обновляем статус dev-сессии
    setInterval(async () => {
      try {
        const s = await API.api('/api/developer/status');
        if (!s.active && ME && ME.developerMode) {
          $('devStatus').innerHTML = '<span class="badge">Режим разработчика не активен</span>';
        }
      } catch {}
    }, 60000);
  })();
})();

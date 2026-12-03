window.TableEditor = (function () {
  let CURRENT = null;

  async function open(tableId) {
    try {
      const data = await API.api('/api/tables/' + tableId + '/rows');
      CURRENT = data;
      render();
    } catch (err) { API.toast(err.message, 'err'); }
  }

  function close() {
    CURRENT = null;
    document.getElementById('genericModal').classList.remove('open');
  }

  function render() {
    const body = document.getElementById('genericModalBody');
    body.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.style.minWidth = '600px';

    const h = document.createElement('h2'); h.textContent = 'Таблица: ' + CURRENT.table.name;
    wrap.appendChild(h);

    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    const addBtn = document.createElement('button');
    addBtn.className = 'primary'; addBtn.textContent = '+ Строка';
    addBtn.onclick = () => addRow();
    toolbar.appendChild(addBtn);

    if (CURRENT.perms.update || CURRENT.perms.delete) {
      const msg = document.createElement('span');
      msg.className = 'muted';
      msg.textContent = 'Редактирование доступно';
      toolbar.appendChild(msg);
    }
    if (window.ME_roles && window.ME_roles.includes('admin')) {
      const addCol = document.createElement('button');
      addCol.textContent = '+ Колонка';
      addCol.onclick = () => addColumn();
      toolbar.appendChild(addCol);
    }
    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Закрыть';
    closeBtn.onclick = close;
    toolbar.appendChild(closeBtn);
    wrap.appendChild(toolbar);

    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const trHead = document.createElement('tr');
    CURRENT.columns.forEach(c => {
      const th = document.createElement('th');
      th.textContent = c.name;
      th.style.width = (c.width || 160) + 'px';
      trHead.appendChild(th);
    });
    if (CURRENT.perms.delete) {
      const th = document.createElement('th'); th.textContent = ''; trHead.appendChild(th);
    }
    thead.appendChild(trHead); table.appendChild(thead);

    const tbody = document.createElement('tbody');
    CURRENT.rows.forEach(r => {
      const tr = document.createElement('tr');
      const own = r.created_by === (window.ME_id || -1);
      const canEdit = CURRENT.perms.update && (!CURRENT.perms.ownOnly || own);
      const canDelete = CURRENT.perms.delete && (!CURRENT.perms.ownOnly || own);
      CURRENT.columns.forEach(c => {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.className = 'login-cell';
        input.value = r.cells[c.id] != null ? r.cells[c.id] : '';
        input.disabled = !canEdit;
        input.onchange = async () => {
          try {
            await API.api(`/api/tables/${CURRENT.table.id}/rows/${r.id}`, {
              method: 'PATCH', body: { cells: { [c.id]: input.value } }
            });
            API.toast('Сохранено', 'ok');
          } catch (err) { API.toast(err.message, 'err'); input.value = r.cells[c.id] || ''; }
        };
        td.appendChild(input);
        tr.appendChild(td);
      });
      if (CURRENT.perms.delete) {
        const td = document.createElement('td');
        if (canDelete) {
          const del = document.createElement('button');
          del.textContent = '×'; del.className = 'danger';
          del.onclick = async () => {
            if (!confirm('Удалить строку?')) return;
            try {
              await API.api(`/api/tables/${CURRENT.table.id}/rows/${r.id}`, { method: 'DELETE' });
              tr.remove();
            } catch (err) { API.toast(err.message, 'err'); }
          };
          td.appendChild(del);
        }
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);

    body.appendChild(wrap);
    document.getElementById('genericModal').classList.add('open');
  }

  async function addRow() {
    const cells = {};
    CURRENT.columns.forEach(c => { cells[c.id] = ''; });
    try {
      await API.api(`/api/tables/${CURRENT.table.id}/rows`, { method: 'POST', body: { cells } });
      await open(CURRENT.table.id);
    } catch (err) { API.toast(err.message, 'err'); }
  }

  async function addColumn() {
    const name = prompt('Название колонки:');
    if (!name) return;
    try {
      await API.api('/api/tables/' + CURRENT.table.id, {
        method: 'PATCH',
        body: { columns: [...CURRENT.columns.map((c, i) => ({ id: c.id, name: c.name, type: c.type, hidden: c.hidden, width: c.width })), { name, type: 'text' }] }
      });
      await open(CURRENT.table.id);
    } catch (err) { API.toast(err.message, 'err'); }
  }

  return { open, close };
})();

// дополняем ME-инфу
(async () => {
  try {
    const r = await Auth.me();
    if (r.user) { window.ME_id = r.user.id; window.ME_roles = r.user.roles; }
  } catch {}
})();

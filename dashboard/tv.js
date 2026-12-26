/* DOS EMERGENCY - TV board (read-only wall display, large text, works with a TV remote) */
(function () {
  'use strict';
  const { esc, time, ago, CATEGORIES } = DOS;
  const $ = (id) => document.getElementById(id);
  const api = new DOS.Api();
  let socket = null, timer = null, soundOn = false;

  function showLogin() {
    if (socket) socket.close();
    clearInterval(timer); DOS.alarm.stop();
    $('board').hidden = true; $('soundGate').hidden = true; $('login').hidden = false;
  }
  api.onAuthFail = showLogin;

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); $('loginErr').textContent = '';
    try {
      const u = await api.login($('username').value.trim(), $('password').value);
      if (u.role === 'outpost') { api.logout(); throw new Error('Use a display, dispatcher or admin account.'); }
      begin();
    } catch (err) { $('loginErr').textContent = err.message; }
  });

  function begin() {
    if (!api.token) return showLogin();
    $('login').hidden = true; $('board').hidden = false;
    $('soundGate').hidden = soundOn;
    if (!soundOn) $('soundBtn').focus();
    socket = new DOS.Socket(api, {
      onMessage: (m) => { if (m.type === 'new_incident' || m.type === 'incident_updated') refresh(); },
      onStatus: (s) => { $('wsDot').className = 'dot ' + (s === 'open' ? 'on' : 'off'); if (s === 'open') refresh(); },
    });
    socket.connect();
    refresh();
    clearInterval(timer); timer = setInterval(refresh, 20000);
  }
  $('soundBtn').onclick = () => { soundOn = true; DOS.unlockAudio(); $('soundGate').hidden = true; refresh(); };

  async function refresh() {
    try {
      const [p, r, done, posts] = await Promise.all([
        api.request('/api/incidents?status=pending&limit=50'),
        api.request('/api/incidents?status=responding&limit=50'),
        api.request('/api/incidents?status=resolved&limit=5'),
        api.request('/api/outposts'),
      ]);
      render(p.items, r.items, done.items, posts);
    } catch (e) { /* keep last screen; reconnect logic will retry */ }
  }

  function render(pending, responding, resolved, posts) {
    $('nPending').textContent = pending.length;
    $('nResponding').textContent = responding.length;
    const active = posts.filter((o) => o.is_active);
    $('nOnline').textContent = active.filter((o) => o.online).length + '/' + active.length;
    const list = [...pending, ...responding].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    $('active').innerHTML = list.length ? list.map((i) => {
      const c = CATEGORIES[i.category] || CATEGORIES.other;
      return `<div class="big ${i.status}" style="--c:${c.color}">
        <h2>${DOS.icon(c.icon, '', true)} ${esc(c.label.toUpperCase())} <span class="chip ${i.status}">${i.status.toUpperCase()}</span></h2>
        <div class="where">${esc(i.outpost ? i.outpost.name : 'Manual report')} &middot; ${esc(time(i.created_at, false))} (${ago(i.created_at)})</div>
        <div class="desc">${esc((i.description || '').slice(0, 140))}</div>
        ${i.location_text ? `<div>${DOS.icon('map-pin', '', true)} ${esc(i.location_text)}</div>` : ''}
        ${i.responder ? `<div class="muted">Responder: ${esc(i.responder.full_name)}</div>` : ''}</div>`;
    }).join('') : `<div class="clear">${DOS.icon('check', '', true)} ALL CLEAR</div>`;
    $('posts').innerHTML = active.map((o) => `<span class="pill"><span class="dot ${o.online ? 'on' : 'off'}"></span>${esc(o.name)}</span>`).join('');
    $('resolved').innerHTML = resolved.map((i) => `<span class="pill">${DOS.icon((CATEGORIES[i.category] || CATEGORIES.other).icon, '', true)} ${esc(i.outpost ? i.outpost.name : '')} ${esc(time(i.resolved_at || i.updated_at, false))}</span>`).join('') || '<span class="muted">None</span>';
    if (pending.length && soundOn) DOS.alarm.start(DOS.alarmCategory(pending.map((i) => i.category))); else DOS.alarm.stop();
    document.title = pending.length ? `(${pending.length}) PENDING - DOS EMERGENCY` : 'DOS EMERGENCY - TV Board';
  }

  setInterval(() => { $('clock').textContent = new Date().toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }); }, 1000);
  if (api.token) begin(); else showLogin();
})();

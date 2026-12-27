/* DOS EMERGENCY - Command Center dashboard */
(function () {
  'use strict';
  const { esc, time, ago, CATEGORIES, STATUS_LABEL } = DOS;
  const $ = (id) => document.getElementById(id);
  const api = new DOS.Api();

  let incidents = new Map();      // incidents shown in the list
  let pendingById = new Map();    // all pending incidents: id -> category (drives the alarm)
  let outposts = [];
  let selectedId = null;
  let tab = 'active';
  let total = 0;
  let alarmEnabled = true;
  let inCall = false;
  let alarmStoppedOnCall = false; // a call stopped the alarm: do not resume it when the call ends
  let map = null;
  let cmdCenter = null;
  let socket = null;
  let calls = null;
  let callTimer = null, callStart = 0;
  const baseTitle = document.title;

  /* ---------- helpers ---------- */
  function toast(text, bad, iconName) {
    const el = document.createElement('div');
    el.className = 'toast' + (bad ? ' bad' : '');
    if (iconName) el.innerHTML = DOS.icon(iconName) + ' <span>' + esc(text) + '</span>';
    else el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }
  const fail = (e) => toast(e.message || String(e), true);
  const cat = (c) => CATEGORIES[c] || CATEGORIES.other;
  const outpostLabel = (i) => (i.outpost ? i.outpost.name : 'Manual report');

  /* ---------- login ---------- */
  function showLogin() {
    if (socket) socket.close();
    $('app').hidden = true; $('login').hidden = false; DOS.alarm.stop();
    inCall = false; alarmStoppedOnCall = false;
  }
  api.onAuthFail = showLogin;

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginErr').textContent = '';
    try {
      const user = await api.login($('username').value.trim(), $('password').value);
      if (user.role === 'outpost') { api.logout(); throw new Error('Outpost accounts must use the outpost app.'); }
      $('password').value = '';
      start();
    } catch (err) { $('loginErr').textContent = err.message; }
  });
  $('logoutBtn').onclick = () => { api.logout(); showLogin(); };

  /* ---------- start ---------- */
  async function start() {
    const user = api.user;
    if (!api.token || !user) return showLogin();
    $('login').hidden = true; $('app').hidden = false;
    $('who').textContent = user.full_name + ' (' + user.role + ')';
    $('adminBtn').hidden = user.role !== 'admin';
    const canCall = user.role !== 'display';
    buildFilters();

    socket = new DOS.Socket(api, { onMessage, onStatus });
    if (canCall) {
      calls = new DOS.CallManager(api, socket, {
        localVideo: $('localVideo'), remoteVideo: $('remoteVideo'),
        onState: onCallState, onIncoming: onIncoming, onEnded: (m) => { if (m) toast(m); },
        onWarning: (m) => toast(m),
      });
    }
    socket.connect();
    api.request('/api/map-config').then((c) => { cmdCenter = c; }).catch(() => {});
    await Promise.all([loadOutposts(), loadIncidents(), loadPending()]).catch(fail);
  }

  function onStatus(s) {
    $('wsDot').className = 'dot ' + (s === 'open' ? 'on' : 'off');
    $('wsText').textContent = s === 'open' ? 'live' : 'reconnecting...';
    if (s === 'open') { loadIncidents().catch(() => {}); loadPending().catch(() => {}); loadOutposts().catch(() => {}); }
  }

  /* ---------- data ---------- */
  function filterParams() {
    const p = new URLSearchParams({ limit: '200' });
    if ($('cat').value) p.set('category', $('cat').value);
    if ($('postSel').value) p.set('outpost_id', $('postSel').value);
    if ($('q').value.trim()) p.set('q', $('q').value.trim());
    if ($('dfrom').value) p.set('date_from', $('dfrom').value);
    if ($('dto').value) p.set('date_to', $('dto').value);
    return p;
  }
  const hasSearchFilters = () => $('q').value.trim() || $('dfrom').value || $('dto').value;

  async function loadIncidents() {
    const statuses = tab === 'active' ? ['pending', 'responding'] : tab === 'all' ? [''] : [tab];
    const results = await Promise.all(statuses.map((s) => {
      const p = filterParams(); if (s) p.set('status', s);
      return api.request('/api/incidents?' + p.toString());
    }));
    incidents = new Map();
    total = 0;
    results.forEach((r) => { total += r.total; r.items.forEach((i) => incidents.set(i.id, i)); });
    renderList();
    if (selectedId && incidents.has(selectedId)) renderDetail();
  }

  async function loadPending() {
    const r = await api.request('/api/incidents?status=pending&limit=200');
    const next = new Map(r.items.map((i) => [i.id, i.category]));
    // A pending alert that was not there before (e.g. arrived while reconnecting) re-arms the alarm.
    if (alarmStoppedOnCall && [...next.keys()].some((id) => !pendingById.has(id))) alarmStoppedOnCall = false;
    pendingById = next;
    updateAlarm();
  }

  async function loadOutposts() {
    if (api.user.role === 'outpost') return;
    outposts = await api.request('/api/outposts');
    renderPosts();
    const sel = $('postSel'); const cur = sel.value;
    sel.innerHTML = '<option value="">All outposts</option>' + outposts.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join('');
    sel.value = cur;
  }

  /* ---------- live events ---------- */
  function matches(i) {
    if (tab === 'active' && i.status === 'resolved') return false;
    if (!['active', 'all'].includes(tab) && i.status !== tab) return false;
    if ($('cat').value && i.category !== $('cat').value) return false;
    if ($('postSel').value && String(i.outpost && i.outpost.id) !== $('postSel').value) return false;
    return true;
  }

  function onMessage(m) {
    if (m.type === 'signal' || m.type === 'signal_error') { if (calls) calls.onSignal(m); return; }
    if (m.type === 'new_incident' || m.type === 'incident_updated') {
      const i = m.incident;
      if (i.status === 'pending') pendingById.set(i.id, i.category); else pendingById.delete(i.id);
      if (m.type === 'new_incident') {
        alarmStoppedOnCall = false; // a new emergency re-arms the alarm
        toast(`NEW ${cat(i.category).label.toUpperCase()} - ${outpostLabel(i)}`, true, cat(i.category).icon);
      }
      if (hasSearchFilters()) loadIncidents().catch(() => {});
      else {
        if (matches(i)) incidents.set(i.id, i); else incidents.delete(i.id);
        renderList();
        if (selectedId === i.id) renderDetail();
      }
      updateAlarm();
    } else if (m.type === 'incident_note') {
      if (selectedId === m.incident_id) renderDetail();
    }
  }

  function updateAlarm() {
    const n = pendingById.size;
    if (!n) alarmStoppedOnCall = false;
    $('pendingBadge').textContent = n;
    $('pendingBadge').className = 'badge' + (n ? '' : ' zero');
    document.title = n ? `(${n}) PENDING - DOS EMERGENCY` : baseTitle;
    if (n && alarmEnabled && !inCall && !alarmStoppedOnCall) {
      const type = DOS.alarmCategory(new Set(pendingById.values()));
      DOS.alarm.start(type);
      DOS.setButton($('soundBtn'), 'bell', (DOS.ALARM_LABELS[type] || 'Alarm') + ' alarm');
    } else {
      DOS.alarm.stop();
      let label = 'Alarm on';
      let iconName = 'bell';
      if (!alarmEnabled) { label = 'Alarm muted'; iconName = 'bell-off'; }
      else if (inCall && n) { label = 'Alarm paused (in call)'; iconName = 'bell-off'; }
      else if (alarmStoppedOnCall && n) { label = 'Alarm stopped'; iconName = 'bell-off'; }
      DOS.setButton($('soundBtn'), iconName, label);
    }
  }
  $('soundBtn').onclick = () => {
    if (!alarmEnabled) alarmEnabled = true;
    else if (alarmStoppedOnCall && !inCall) alarmStoppedOnCall = false;
    else alarmEnabled = false;
    DOS.unlockAudio(); updateAlarm();
  };

  /* ---------- filters ---------- */
  function buildFilters() {
    const sel = $('cat');
    if (sel.options.length === 1) Object.entries(CATEGORIES).forEach(([k, v]) => sel.add(new Option(v.label, k)));
  }
  $('tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    tab = b.dataset.s;
    [...$('tabs').children].forEach((x) => x.classList.toggle('on', x === b));
    loadIncidents().catch(fail);
  });
  $('clearFilters').onclick = () => {
    $('q').value = ''; $('dfrom').value = ''; $('dto').value = '';
    $('cat').value = ''; $('postSel').value = '';
    loadIncidents().catch(fail);
  };
  let qTimer;
  ['q', 'dfrom', 'dto', 'cat', 'postSel'].forEach((id) =>
    $(id).addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => loadIncidents().catch(fail), 300); }));

  /* ---------- outposts bar ---------- */
  function renderPosts() {
    $('posts').innerHTML = outposts.filter((o) => o.is_active).map((o) => `
      <div class="post ${String($('postSel').value) === String(o.id) ? 'sel' : ''}" data-post="${o.id}" title="Filter incidents from ${esc(o.name)}">
        <span class="dot ${o.online ? 'on' : ''}"></span>${esc(o.name)}
        ${o.online && calls ? `<button data-call="${o.id}" title="Call ${esc(o.name)}">${DOS.icon('phone', '', true)}</button>` : ''}
      </div>`).join('') || '<span class="muted">No outposts yet. Add them under Admin.</span>';
  }
  $('posts').addEventListener('click', (e) => {
    const b = e.target.closest('[data-call]');
    if (b && calls) {
      const o = outposts.find((x) => String(x.id) === b.dataset.call);
      calls.start({ outpost_id: o.id }, { label: o.name });
      return;
    }
    const p = e.target.closest('[data-post]');
    if (p) {
      $('postSel').value = $('postSel').value === p.dataset.post ? '' : p.dataset.post;
      renderPosts(); loadIncidents().catch(fail);
    }
  });
  setInterval(() => loadOutposts().catch(() => {}), 20000);

  /* ---------- incident list ---------- */
  function renderList() {
    const items = [...incidents.values()].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    $('incidentList').innerHTML = items.map((i) => {
      const c = cat(i.category);
      return `<div class="card ${i.status} ${i.id === selectedId ? 'sel' : ''}" data-id="${i.id}" style="--c:${c.color}">
        <div class="t"><span class="cat">${DOS.icon(c.icon, '', true)} ${esc(c.label)}</span><span class="chip ${i.status}">${STATUS_LABEL[i.status]}</span></div>
        <div class="s">${esc(outpostLabel(i))} &middot; ${esc(time(i.created_at))} (${ago(i.created_at)})</div>
        <div class="s">${esc((i.description || '').slice(0, 90))}</div></div>`;
    }).join('') || '<div class="more">No incidents match.</div>';
    if (total > items.length) $('incidentList').insertAdjacentHTML('beforeend', `<div class="more">Showing ${items.length} of ${total}. Narrow the filters to see more.</div>`);
  }
  $('incidentList').addEventListener('click', (e) => {
    const c = e.target.closest('.card'); if (!c) return;
    selectedId = Number(c.dataset.id); renderList(); renderDetail();
  });
  setInterval(() => { if (!$('app').hidden) renderList(); }, 30000);

  /* ---------- incident detail ---------- */
  async function renderDetail() {
    $('detail').scrollTop = 0; // never leave the new incident scrolled past its action bar
    const i = incidents.get(selectedId);
    if (!i) { $('detail').innerHTML = '<div class="empty">Select an incident from the list to see its details and actions.</div>'; return; }
    const user = api.user; const staff = user.role === 'admin' || user.role === 'dispatcher';
    const c = cat(i.category);
    const hasPos = i.latitude != null && i.longitude != null;
    const gmaps = hasPos ? `https://www.google.com/maps?q=${i.latitude},${i.longitude}` : '';
    const outpostOnline = i.outpost && (outposts.find((o) => o.id === i.outpost.id) || {}).online;
    const canCall = calls && i.outpost;

    let buttons = '';
    if (staff) {
      if (i.status === 'pending') buttons += `<button class="warn" data-st="responding">${DOS.icon('play')} Start responding</button>`;
      if (i.status === 'pending' || i.status === 'responding')
        buttons += `<button class="ok" data-st="resolved">${DOS.icon('check')} Resolve</button>`;
      if (i.status === 'responding') buttons += `<button class="ghost" data-st="pending">${DOS.icon('undo')} Back to pending</button>`;
      if (i.status === 'resolved' && user.role === 'admin')
        buttons += `<button data-st="responding">${DOS.icon('undo')} Reopen</button>`;
      if (canCall) buttons += `<button class="primary" id="callBtn" title="${outpostOnline ? 'Call this outpost' : 'Outpost is offline; call will connect once it is back online'}">${DOS.icon('phone')} Call outpost</button>`;
    }

    $('detail').innerHTML = `
      <div class="detail-actions" id="detailActions">
        ${buttons || '<span class="muted">Read-only view &mdash; sign in as an admin or dispatcher to respond, resolve or call an outpost.</span>'}
        ${staff ? `<div class="note-inline"><input id="noteText" placeholder="Optional note (saved as the resolution note)">
          <button id="noteBtn" class="ghost">Add note</button></div>` : ''}
      </div>
      <div class="detail-head">
        <h2>${DOS.icon(c.icon, '', true)} ${esc(c.label)}</h2>
        <span class="chip ${i.status}">${STATUS_LABEL[i.status]}</span>
        <span class="muted">${esc(i.reference || '')}</span>
      </div>
      <p class="detail-meta">${esc(outpostLabel(i))} &middot; reported by ${esc(i.reported_by ? i.reported_by.full_name : 'unknown')}
        &middot; ${esc(time(i.created_at))} (${ago(i.created_at)})
        ${i.responder ? ' &middot; responder: ' + esc(i.responder.full_name) : ''}</p>
      <p class="detail-desc">${esc(i.description) || '<span class="muted">No description</span>'}</p>
      ${i.location_text ? `<p class="detail-line">${DOS.icon('map-pin', '', true)} ${esc(i.location_text)}</p>` : ''}
      ${i.resolution_note ? `<p class="detail-line">${DOS.icon('check-circle', '', true)} Resolution: ${esc(i.resolution_note)}</p>` : ''}
      <div class="detail-section"><h3>Location &amp; photos</h3>
        <div class="grid2">
          <div class="map-wrap">${hasPos ? `<div id="map"></div>
            <p class="map-foot"><b>${i.latitude.toFixed(5)}, ${i.longitude.toFixed(5)}</b> &middot;
            <a href="${gmaps}" target="_blank" rel="noopener">Open in Google Maps</a><br>
            Map tiles are cached on this server; if they are unavailable, the grid view and coordinates still work.</p>`
            : '<p class="map-foot">No GPS location was sent with this incident.</p>'}</div>
          <div class="photos-box"><h3>Photos</h3><div class="photos" id="photos">${i.photos.length ? '' : '<span class="muted">No photos</span>'}</div></div>
        </div>
      </div>
      <div class="detail-section card-box"><h3>Activity log</h3><div id="logs"><span class="muted">Loading...</span></div></div>`;

    if (hasPos) drawMap(i);
    i.photos.forEach(async (p) => {
      try {
        const url = await api.photoUrl(i.id, p.id);
        const img = new Image(); img.src = url; img.alt = 'Incident photo';
        img.onclick = () => { $('lightImg').src = url; $('lightbox').hidden = false; };
        $('photos').appendChild(img);
      } catch (e) { /* ignore */ }
    });
    const shown = i.id;
    api.request(`/api/incidents/${i.id}/logs`).then((logs) => {
      if (selectedId !== shown || !$('logs')) return;
      $('logs').innerHTML = logs.map((l) => `<div class="log"><b>${esc(l.action.replace('_', ' '))}</b> &middot;
        ${esc(l.user ? l.user.full_name : 'system')} &middot; ${esc(time(l.created_at, false))}<br>${esc(l.detail || '')}</div>`).join('');
    }).catch(() => {});
  }

  /* Tiles come from this server's cached proxy (/tiles/...), so the browser
     never hits third-party tile servers directly and OSM's tile usage policy
     (identifying User-Agent/Referer + caching) is respected. A canvas grid
     underlay keeps the exact location visible when tiles are unavailable. */
  const TILE_URL = (api.base || '') + '/tiles/{z}/{x}/{y}.png';
  const TILE_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';
  const OfflineGrid = L.GridLayer.extend({
    createTile() {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x; tile.height = size.y;
      const ctx = tile.getContext('2d');
      ctx.fillStyle = '#0b1220'; ctx.fillRect(0, 0, size.x, size.y);
      ctx.strokeStyle = 'rgba(148,163,184,.18)'; ctx.lineWidth = 1;
      ctx.strokeRect(.5, .5, size.x - 1, size.y - 1);
      for (let p = 32; p < size.x; p += 32) {
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size.y); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size.x, p); ctx.stroke();
      }
      return tile;
    },
  });

  function drawMap(i) {
    if (map) { map.remove(); map = null; }
    if (!window.L || !$('map')) return;
    map = L.map('map').setView([i.latitude, i.longitude], 16);
    new OfflineGrid({ tileSize: 256 }).addTo(map);

    let loaded = false, errors = 0;
    const badge = L.control({ position: 'topleft' });
    badge.onAdd = () => {
      const el = L.DomUtil.create('div', 'map-status');
      el.textContent = 'Grid view - map tiles unavailable (coordinates below)';
      el.hidden = true;
      badge.el = el;
      return el;
    };
    badge.addTo(map);

    const tiles = L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION }).addTo(map);
    tiles.on('tileload', () => { loaded = true; errors = 0; if (badge.el) badge.el.hidden = true; });
    tiles.on('tileerror', () => {
      if (loaded || ++errors < 2) return;
      if (badge.el) badge.el.hidden = false;
    });

    L.marker([i.latitude, i.longitude]).addTo(map)
      .bindPopup('Incident location<br>' + i.latitude.toFixed(5) + ', ' + i.longitude.toFixed(5));
    if (cmdCenter && cmdCenter.lat != null && cmdCenter.lng != null) {
      L.circleMarker([cmdCenter.lat, cmdCenter.lng], { radius: 7, color: '#38bdf8', fillColor: '#38bdf8', fillOpacity: 1 })
        .addTo(map).bindTooltip('Command center (barangay hall)');
    }
    outposts.filter((o) => o.latitude != null && i.outpost && o.id === i.outpost.id).forEach((o) =>
      L.circle([o.latitude, o.longitude], { radius: 25, color: '#3b82f6' }).addTo(map).bindTooltip(o.name));
    setTimeout(() => map && map.invalidateSize(), 50);
  }

  $('detail').addEventListener('click', async (e) => {
    const i = incidents.get(selectedId); if (!i) return;
    const st = e.target.closest('[data-st]');
    if (st) {
      const note = ($('noteText') && $('noteText').value.trim()) || null;
      const bar = $('detailActions');
      if (bar) bar.querySelectorAll('[data-st]').forEach((b) => { b.disabled = true; });
      try {
        const updated = await api.request(`/api/incidents/${i.id}/status`, { method: 'PATCH', json: { status: st.dataset.st, note } });
        onMessage({ type: 'incident_updated', incident: updated });
      } catch (err) {
        fail(err);
        if (bar) bar.querySelectorAll('[data-st]').forEach((b) => { b.disabled = false; });
      }
    } else if (e.target.id === 'noteBtn') {
      const text = $('noteText').value.trim(); if (!text) return;
      try { await api.request(`/api/incidents/${i.id}/notes`, { method: 'POST', json: { note: text } }); renderDetail(); } catch (err) { fail(err); }
    } else if (e.target.closest('#callBtn')) {
      calls.start({ outpost_id: i.outpost.id }, { label: i.outpost.name, incident_id: i.id });
    }
  });
  $('lightbox').onclick = () => { $('lightbox').hidden = true; };

  /* ---------- calls ---------- */
  function onCallState(state, info) {
    const wasInCall = inCall;
    inCall = state !== 'idle'; // keep the alarm silent while a call is ringing/open/active
    if (inCall && !wasInCall && alarmEnabled && pendingById.size) alarmStoppedOnCall = true;
    updateAlarm();
    const showCall = ['calling', 'connecting', 'active'].includes(state);
    $('callOverlay').hidden = !showCall;
    $('incoming').hidden = state !== 'ringing';
    if (state === 'ringing') {
      DOS.ringtone.start();
      $('incomingTitle').innerHTML = DOS.icon('phone') + ' ' + esc(info.label || 'Outpost') + ' is calling';
      $('incomingSub').textContent = 'Emergency call from an outpost';
    } else DOS.ringtone.stop();
    if (showCall) {
      $('callTitle').textContent = info.label || 'Call';
      $('callStatus').textContent = { calling: 'Ringing...', connecting: 'Connecting...', active: 'Connected' }[state];
    }
    clearInterval(callTimer);
    if (state === 'active') {
      callStart = Date.now();
      callTimer = setInterval(() => {
        const s = Math.floor((Date.now() - callStart) / 1000);
        $('callStatus').textContent = 'Connected ' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
      }, 1000);
    }
  }
  function onIncoming(meta) {
    if (meta.incident_id && incidents.has(meta.incident_id)) { selectedId = meta.incident_id; renderList(); renderDetail(); }
  }
  $('acceptBtn').onclick = () => calls.accept();
  $('declineBtn').onclick = () => calls.reject();
  $('hangBtn').onclick = () => calls.hangup();
  $('muteBtn').onclick = () => { const muted = calls.toggleMute(); DOS.setButton($('muteBtn'), muted ? 'mic-off' : 'mic', muted ? 'Unmute' : 'Mute'); };
  $('camBtn').onclick = () => { const toggled = calls.toggleCamera(); DOS.setButton($('camBtn'), 'camera', toggled ? 'Camera on' : 'Camera off'); };

  /* ---------- clock ---------- */
  setInterval(() => { $('clock').textContent = new Date().toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'medium' }); }, 1000);

  /* ---------- admin ---------- */
  let adminTab = 'outposts';
  $('adminBtn').onclick = () => { $('adminModal').hidden = false; renderAdmin(); };
  $('adminClose').onclick = () => { $('adminModal').hidden = true; loadOutposts().catch(() => {}); };
  $('adminTabs').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    adminTab = b.dataset.t; [...$('adminTabs').children].forEach((x) => x.classList.toggle('on', x === b)); renderAdmin();
  });

  async function renderAdmin() {
    const body = $('adminBody');
    try {
      if (adminTab === 'outposts') {
        const list = await api.request('/api/outposts');
        body.innerHTML = `<table><tr><th>Code</th><th>Name</th><th>Area</th><th>Online</th><th>Active</th></tr>
          ${list.map((o) => `<tr><td>${esc(o.code)}</td><td>${esc(o.name)}</td><td>${esc(o.area || '')}</td>
            <td>${o.online ? 'yes' : 'no'}</td><td><button data-toggle-outpost="${o.id}" data-active="${o.is_active}">${o.is_active ? 'Disable' : 'Enable'}</button></td></tr>`).join('')}</table>
          <h3>Add outpost</h3><div class="formgrid">
          <input id="oCode" placeholder="Code (e.g. OP1)"><input id="oName" placeholder="Name"><input id="oArea" placeholder="Area (optional)">
          <input id="oLat" placeholder="Latitude (optional)"><input id="oLng" placeholder="Longitude (optional)"></div>
          <button class="primary" id="addOutpost">Add outpost</button>`;
      } else if (adminTab === 'users') {
        const [list, posts] = await Promise.all([api.request('/api/users'), api.request('/api/outposts')]);
        body.innerHTML = `<table><tr><th>User</th><th>Name</th><th>Role</th><th>Outpost</th><th></th></tr>
          ${list.map((u) => `<tr><td>${esc(u.username)}</td><td>${esc(u.full_name)}</td><td>${u.role}</td>
            <td>${esc((posts.find((p) => p.id === u.outpost_id) || {}).name || '')}</td>
            <td><button data-toggle-user="${u.id}" data-active="${u.is_active}">${u.is_active ? 'Disable' : 'Enable'}</button>
            <button data-reset-user="${u.id}">Reset password</button></td></tr>`).join('')}</table>
          <h3>Add user</h3><div class="formgrid">
          <input id="uName" placeholder="Username"><input id="uFull" placeholder="Full name"><input id="uPass" type="password" placeholder="Password (8+)">
          <select id="uRole"><option value="outpost">outpost</option><option value="dispatcher">dispatcher</option><option value="display">display (TV)</option><option value="admin">admin</option></select>
          <select id="uPost">${posts.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select></div>
          <button class="primary" id="addUser">Add user</button><p class="muted">The outpost choice only applies to the outpost role.</p>`;
      } else {
        const list = await api.request('/api/audit?limit=150');
        body.innerHTML = `<table><tr><th>Time</th><th>User</th><th>Action</th><th>Target</th><th>Detail</th><th>IP</th></tr>
          ${list.map((a) => `<tr><td>${esc(time(a.created_at, false))}</td><td>${esc(a.username || '')}</td><td>${esc(a.action)}</td>
            <td>${esc(a.target || '')}</td><td>${esc(a.detail || '')}</td><td>${esc(a.ip || '')}</td></tr>`).join('')}</table>`;
      }
    } catch (err) { fail(err); }
  }

  $('adminBody').addEventListener('click', async (e) => {
    const t = e.target; const num = (v) => (v.trim() === '' ? null : Number(v));
    try {
      if (t.id === 'addOutpost') {
        await api.request('/api/outposts', { method: 'POST', json: { code: $('oCode').value.trim(), name: $('oName').value.trim(), area: $('oArea').value.trim() || null, latitude: num($('oLat').value), longitude: num($('oLng').value) } });
      } else if (t.id === 'addUser') {
        const role = $('uRole').value;
        await api.request('/api/users', { method: 'POST', json: { username: $('uName').value.trim(), full_name: $('uFull').value.trim(), password: $('uPass').value, role, outpost_id: role === 'outpost' ? Number($('uPost').value) : null } });
      } else if (t.dataset.toggleOutpost) {
        await api.request('/api/outposts/' + t.dataset.toggleOutpost, { method: 'PATCH', json: { is_active: t.dataset.active !== 'true' } });
      } else if (t.dataset.toggleUser) {
        await api.request('/api/users/' + t.dataset.toggleUser, { method: 'PATCH', json: { is_active: t.dataset.active !== 'true' } });
      } else if (t.dataset.resetUser) {
        const pw = window.prompt('New password (8 or more characters):'); if (!pw) return;
        await api.request('/api/users/' + t.dataset.resetUser, { method: 'PATCH', json: { password: pw } });
        toast('Password changed');
      } else return;
      renderAdmin();
    } catch (err) { fail(err); }
  });

  /* ---------- boot ---------- */
  start();
})();

/* DOS EMERGENCY - outpost app (installable web app; also loaded inside the Android wrapper) */
(function () {
  'use strict';
  const { esc, time, CATEGORIES, STATUS_LABEL } = DOS;
  const $ = (id) => document.getElementById(id);
  const api = new DOS.Api();
  const QUEUE_KEY = 'dos_queue';

  let socket = null, calls = null, currentId = null, current = null;
  let lastPos = null, watchId = null, cdTimer = null, wakeLock = null, callTimer = null, callStart = 0;

  /* ---------- helpers ---------- */
  function toast(text, bad) {
    const el = document.createElement('div'); el.className = 'toast' + (bad ? ' bad' : ''); el.textContent = text;
    $('toasts').appendChild(el); setTimeout(() => el.remove(), 5000);
  }
  const fail = (e) => toast(e.message || String(e), true);
  const buzz = (p) => { if (navigator.vibrate) navigator.vibrate(p); };
  const isNetworkError = (e) => e instanceof TypeError || (e.status && e.status >= 500);
  function show(name) { ['login', 'home', 'incident'].forEach((s) => { $(s).hidden = s !== name; }); }
  const loadQueue = () => { try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch (e) { return []; } };
  const saveQueue = (q) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q));

  /* ---------- login ---------- */
  api.onAuthFail = () => { if (socket) socket.close(); show('login'); };
  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault(); $('loginErr').textContent = '';
    try {
      const u = await api.login($('username').value.trim(), $('password').value);
      if (u.role !== 'outpost') { api.logout(); throw new Error('This app is for outpost accounts. Staff use the Command Center.'); }
      $('password').value = ''; start();
    } catch (err) { $('loginErr').textContent = err.message; }
  });
  $('logoutBtn').onclick = () => {
    if (loadQueue().length && !confirm('There are alerts waiting to be sent. Sign out anyway?')) return;
    if (socket) socket.close(); api.logout(); show('login');
  };

  /* ---------- start ---------- */
  function start() {
    const user = api.user;
    if (!api.token || !user || user.role !== 'outpost') return show('login');
    show('home');
    $('postName').textContent = 'Outpost';
    buildButtons();
    startGps();
    keepAwake();
    if (!window.isSecureContext) {
      $('warn').hidden = false;
      $('warn').textContent = 'Not on a secure (https) address: GPS, camera and calls will not work. Ask the administrator to enable HTTPS.';
    }
    socket = new DOS.Socket(api, { onMessage, onStatus });
    calls = new DOS.CallManager(api, socket, {
      localVideo: $('localVideo'), remoteVideo: $('remoteVideo'),
      onState: onCallState, onIncoming: () => {}, onEnded: (m) => { if (m) toast(m); },
      onWarning: (m) => toast(m),
    });
    socket.connect();
    heartbeat(); loadRecent(); flushQueue(); renderQueue();
  }

  function onStatus(s) {
    $('wsDot').className = 'dot ' + (s === 'open' ? 'on' : 'off');
    $('wsText').textContent = s === 'open' ? 'connected' : 'reconnecting...';
    if (s === 'open') { heartbeat(); flushQueue(); loadRecent(); if (currentId) refreshCurrent(); }
  }

  /* ---------- GPS ---------- */
  function startGps() {
    if (!navigator.geolocation || watchId !== null) { if (!navigator.geolocation) $('gpsText').textContent = 'GPS: not available'; return; }
    watchId = navigator.geolocation.watchPosition((p) => {
      lastPos = { lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now() };
      $('gpsText').textContent = 'GPS: ready (±' + Math.round(p.coords.accuracy) + ' m)';
    }, (err) => { $('gpsText').textContent = 'GPS: ' + (err.code === 1 ? 'permission denied' : 'no signal'); },
    { enableHighAccuracy: true, maximumAge: 15000, timeout: 20000 });
  }

  async function keepAwake() {
    try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && api.token) keepAwake(); });

  async function heartbeat() {
    if (!api.token) return;
    try {
      const body = lastPos ? { latitude: lastPos.lat, longitude: lastPos.lng } : {};
      const o = await api.request('/api/outposts/heartbeat', { method: 'POST', json: body });
      $('postName').textContent = o.name;
    } catch (e) { /* offline is fine */ }
  }
  setInterval(heartbeat, 30000);

  /* ---------- sending alerts ---------- */
  function buildButtons() {
    $('sosGrid').innerHTML = Object.entries(CATEGORIES).map(([k, v], idx, arr) =>
      `<button class="sos ${idx === arr.length - 1 ? 'wide' : ''}" data-cat="${k}" style="--c:${v.color}"><span>${DOS.icon(v.icon)}</span>${v.label}</button>`).join('');
  }
  $('sosGrid').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (b) beginCountdown(b.dataset.cat); });

  function beginCountdown(category) {
    if (cdTimer) return;
    let n = 3;
    $('cdTitle').innerHTML = DOS.icon(CATEGORIES[category].icon, '', true) + ' ' + esc(CATEGORIES[category].label.toUpperCase());
    $('cdNum').textContent = n; $('countdown').hidden = false; buzz(100);
    cdTimer = setInterval(() => {
      n -= 1; buzz(60);
      if (n <= 0) { endCountdown(); sendAlert(category); } else $('cdNum').textContent = n;
    }, 1000);
  }
  function endCountdown() { clearInterval(cdTimer); cdTimer = null; $('countdown').hidden = true; }
  $('cdCancel').onclick = endCountdown;

  async function sendAlert(category) {
    const fresh = lastPos && Date.now() - lastPos.at < 10 * 60 * 1000;
    const payload = {
      category, description: '',
      latitude: fresh ? lastPos.lat : null, longitude: fresh ? lastPos.lng : null,
      location_text: $('landmark').value.trim() || null,
    };
    try {
      const inc = await api.request('/api/incidents', { method: 'POST', json: payload });
      buzz([200, 100, 200]); toast('Alert sent to the command center');
      openIncident(inc);
    } catch (e) {
      if (api.token && isNetworkError(e)) {
        const q = loadQueue(); q.push(payload); saveQueue(q); renderQueue();
        toast('No connection. The alert will be sent automatically as soon as possible.', true);
      } else fail(e);
    }
  }

  function renderQueue() {
    const n = loadQueue().length;
    $('queueBanner').hidden = !n;
    if (n) $('queueBanner').innerHTML = `${DOS.icon('alert-triangle', '', true)} <span>${n} alert(s) waiting for a connection. Retrying automatically. Call the barangay hall by phone if urgent.</span>`;
  }
  let flushing = false;
  async function flushQueue() {
    if (flushing || !api.token) return;
    const q = loadQueue(); if (!q.length) return;
    flushing = true;
    try {
      const inc = await api.request('/api/incidents', { method: 'POST', json: q[0] });
      q.shift(); saveQueue(q); renderQueue(); buzz([200, 100, 200]);
      toast('Queued alert delivered'); openIncident(inc);
    } catch (e) {
      if (!isNetworkError(e) && e.status !== 401) { q.shift(); saveQueue(q); renderQueue(); fail(e); }
    } finally { flushing = false; }
  }
  setInterval(flushQueue, 5000);

  /* ---------- recent + incident screen ---------- */
  async function loadRecent() {
    try {
      const r = await api.request('/api/incidents?limit=5');
      $('recent').innerHTML = r.items.map((i) => {
        const c = CATEGORIES[i.category] || CATEGORIES.other;
        return `<div class="card" data-id="${i.id}" style="border-left:5px solid ${c.color}"><b>${DOS.icon(c.icon, '', true)} ${esc(c.label)}</b>
          <span class="chip ${i.status}">${STATUS_LABEL[i.status]}</span><br><span class="muted">${esc(time(i.created_at))} &middot; ${esc(i.reference || '')}</span></div>`;
      }).join('') || '<p class="muted">No alerts yet.</p>';
      r.items.forEach((i) => { if (currentId === i.id) { current = i; renderIncident(); } });
    } catch (e) { /* offline */ }
  }
  $('recent').addEventListener('click', async (e) => {
    const c = e.target.closest('[data-id]'); if (!c) return;
    try { openIncident(await api.request('/api/incidents/' + c.dataset.id)); } catch (err) { fail(err); }
  });

  function openIncident(inc) { currentId = inc.id; current = inc; show('incident'); renderIncident(); loadLogs(); }
  async function refreshCurrent() { try { current = await api.request('/api/incidents/' + currentId); renderIncident(); loadLogs(); } catch (e) { /* ignore */ } }
  $('backBtn').onclick = () => { currentId = null; show('home'); loadRecent(); };

  function renderIncident() {
    const i = current; if (!i) return;
    const c = CATEGORIES[i.category] || CATEGORIES.other;
    $('incTitle').innerHTML = DOS.icon(c.icon, '', true) + ' ' + esc(c.label);
    $('incRef').textContent = i.reference || '';
    const statusHtml = {
      pending: `${DOS.icon('hourglass', '', true)} Alert sent. Waiting for the command center to respond...`,
      responding: `${DOS.icon('shield', '', true)} Help is being sent` + (i.responder ? ' (' + esc(i.responder.full_name) + ')' : '') + '.',
      resolved: `${DOS.icon('check-circle', '', true)} Resolved` + (i.resolution_note ? ': ' + esc(i.resolution_note) : '.'),
    }[i.status];
    $('incStatus').innerHTML = `<span class="chip ${i.status}">${STATUS_LABEL[i.status]}</span><br>${statusHtml}`;
    $('photoBtn').disabled = $('noteBtn').disabled = i.status === 'resolved';
    $('callBtn').disabled = false;
    $('photos').innerHTML = '';
    i.photos.forEach(async (p) => {
      try { const img = new Image(); img.src = await api.photoUrl(i.id, p.id); $('photos').appendChild(img); } catch (e) { /* ignore */ }
    });
  }
  async function loadLogs() {
    if (!currentId) return; const id = currentId;
    try {
      const logs = await api.request(`/api/incidents/${id}/logs`);
      if (id !== currentId) return;
      $('logs').innerHTML = logs.slice().reverse().map((l) => `<div class="card"><b>${esc(l.action.replace('_', ' '))}</b>
        <span class="muted">${esc(time(l.created_at, false))} &middot; ${esc(l.user ? l.user.full_name : '')}</span><br>${esc(l.detail || '')}</div>`).join('');
    } catch (e) { /* ignore */ }
  }

  $('noteBtn').onclick = async () => {
    const text = $('noteText').value.trim(); if (!text) return;
    try { await api.request(`/api/incidents/${currentId}/notes`, { method: 'POST', json: { note: text } }); $('noteText').value = ''; toast('Details sent'); loadLogs(); } catch (e) { fail(e); }
  };

  $('photoBtn').onclick = () => $('photoInput').click();
  $('photoInput').addEventListener('change', async () => {
    const file = $('photoInput').files[0]; if (!file) return;
    toast('Uploading photo...');
    try {
      const blob = await shrink(file);
      const form = new FormData(); form.append('file', blob, 'photo.jpg');
      await api.request(`/api/incidents/${currentId}/photos`, { method: 'POST', form });
      toast('Photo sent'); refreshCurrent();
    } catch (e) { fail(e); }
    $('photoInput').value = '';
  });
  function shrink(file) {   // resize to max 1280 px to save mobile data
    return new Promise((resolve) => {
      const img = new Image(); const url = URL.createObjectURL(file);
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const cv = document.createElement('canvas'); cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob((b) => { URL.revokeObjectURL(url); resolve(b || file); }, 'image/jpeg', 0.8);
      };
      img.onerror = () => resolve(file);
      img.src = url;
    });
  }

  /* ---------- live events ---------- */
  function onMessage(m) {
    if (m.type === 'signal' || m.type === 'signal_error') { calls.onSignal(m); return; }
    if (m.type === 'incident_updated' || m.type === 'new_incident') {
      if (m.incident.id === currentId) {
        const was = current && current.status; current = m.incident; renderIncident(); loadLogs();
        if (was !== current.status) { buzz([300, 150, 300]); toast('Status: ' + STATUS_LABEL[current.status]); }
      }
      loadRecent();
    } else if (m.type === 'incident_note' && m.incident_id === currentId) { loadLogs(); }
  }

  /* ---------- calls ---------- */
  $('callBtn').onclick = () => calls.start('staff', { label: 'Command center', incident_id: currentId });
  function onCallState(state, info) {
    $('callOverlay').hidden = !['calling', 'connecting', 'active'].includes(state);
    $('incoming').hidden = state !== 'ringing';
    if (state === 'ringing') { DOS.ringtone.start(); buzz([500, 300, 500, 300, 500]); $('incomingTitle').innerHTML = DOS.icon('phone') + ' ' + esc(info.label || 'Command center'); } else DOS.ringtone.stop();
    $('callTitle').textContent = info.label || 'Command center';
    $('callStatus').textContent = { calling: 'Calling the command center...', connecting: 'Connecting...', active: 'Connected' }[state] || '';
    clearInterval(callTimer);
    if (state === 'active') {
      callStart = Date.now();
      callTimer = setInterval(() => { const s = Math.floor((Date.now() - callStart) / 1000); $('callStatus').textContent = 'Connected ' + String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); }, 1000);
    }
  }
  $('acceptBtn').onclick = () => calls.accept();
  $('declineBtn').onclick = () => calls.reject();
  $('hangBtn').onclick = () => calls.hangup();
  $('muteBtn').onclick = () => { const muted = calls.toggleMute(); DOS.setButton($('muteBtn'), muted ? 'mic-off' : 'mic', muted ? 'Unmute' : 'Mute'); };
  $('camBtn').onclick = () => { const toggled = calls.toggleCamera(); DOS.setButton($('camBtn'), 'camera', toggled ? 'Camera on' : 'Camera off'); };

  /* ---------- boot ---------- */
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (api.token && api.user && api.user.role === 'outpost') start(); else show('login');
})();

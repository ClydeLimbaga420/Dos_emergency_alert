/* DOS EMERGENCY - outpost app (installable web app; also loaded inside the Android wrapper) */
(function () {
  'use strict';
  const { esc, time, CATEGORIES, STATUS_LABEL } = DOS;
  const $ = (id) => document.getElementById(id);
  const api = new DOS.Api();
  const QUEUE_KEY = 'dos_queue';

  let socket = null, calls = null, currentId = null, current = null;
  let lastPos = null, watchId = null, cdTimer = null, wakeLock = null, callTimer = null, callStart = 0;
  let mapCfg = { lat: 9.654527, lng: 123.324693, radius_km: 3, zoom: 16, areas: [] };
  let pickMap = null, pickMarker = null, pickBounds = null, picked = null, pickedName = '';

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
    loadMapConfig();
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

  /* ---------- map picker + named area dropdown (near the command center) ---------- */
  async function loadMapConfig() {
    try { mapCfg = Object.assign(mapCfg, await api.request('/api/map-config')); } catch (e) { /* use defaults */ }
    initPickMap();
    buildAreaSelect();
  }

  function clampToArea(lat, lng) {
    const b = pickBounds;
    if (!b) return { lat, lng };
    return { lat: Math.max(b.getSouth(), Math.min(b.getNorth(), lat)), lng: Math.max(b.getWest(), Math.min(b.getEast(), lng)) };
  }

  function buildAreaSelect() {
    const sel = $('areaSelect'); if (!sel) return;
    const areas = mapCfg.areas && mapCfg.areas.length ? mapCfg.areas : [{ name: 'Barangay Hall (Command Center)', lat: mapCfg.lat, lng: mapCfg.lng }];
    sel.innerHTML = areas.map((a, i) => `<option value="${i}">${esc(a.name)}</option>`).join('') +
      '<option value="custom">Custom (tap the map)</option>';
    sel.value = '0';
    applyArea(0);
  }

  function applyArea(idx) {
    const areas = mapCfg.areas || [];
    const a = areas[idx] || areas[0];
    if (!a) return;
    pickedName = a.name;
    setPicked(a.lat, a.lng, a.name);
    if (pickMap) pickMap.setView([a.lat, a.lng], a.name.toLowerCase().includes('barangay hall') ? (mapCfg.zoom || 16) : 17);
  }

  function setPicked(lat, lng, label) {
    const p = clampToArea(lat, lng);
    picked = p;
    pickedName = label || pickedName || 'Custom location';
    if (pickMarker) {
      pickMarker.setLatLng([p.lat, p.lng]);
      pickMarker.bindPopup(esc(pickedName)).openPopup();
    }
    $('coordText').textContent = pickedName + ' · ' + p.lat.toFixed(5) + ', ' + p.lng.toFixed(5);
  }

  function initPickMap() {
    if (!window.L || !$('pickMap') || pickMap) return;
    const dLat = (mapCfg.radius_km || 3) / 111;
    const dLng = (mapCfg.radius_km || 3) / (111 * Math.max(.2, Math.cos(mapCfg.lat * Math.PI / 180)));
    pickBounds = L.latLngBounds([mapCfg.lat - dLat, mapCfg.lng - dLng], [mapCfg.lat + dLat, mapCfg.lng + dLng]);
    pickMap = L.map('pickMap', { maxBounds: pickBounds, maxBoundsViscosity: 1, minZoom: 13, maxZoom: 19 })
      .setView([mapCfg.lat, mapCfg.lng], mapCfg.zoom || 16);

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
    new OfflineGrid({ tileSize: 256 }).addTo(pickMap);
    let loaded = false, errors = 0;
    const badge = L.control({ position: 'topleft' });
    badge.onAdd = () => {
      const el = L.DomUtil.create('div', 'map-status');
      el.textContent = 'Grid view - map tiles unavailable (coordinates below)';
      el.hidden = true; badge.el = el; return el;
    };
    badge.addTo(pickMap);
    const tiles = L.tileLayer((api.base || '') + '/tiles/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(pickMap);
    tiles.on('tileload', () => { loaded = true; errors = 0; if (badge.el) badge.el.hidden = true; });
    tiles.on('tileerror', () => { if (!loaded && ++errors >= 2 && badge.el) badge.el.hidden = false; });

    L.circleMarker([mapCfg.lat, mapCfg.lng], { radius: 8, color: '#38bdf8', fillColor: '#38bdf8', fillOpacity: 1 })
      .addTo(pickMap).bindTooltip('Command center (barangay hall)');
    pickMarker = L.marker([mapCfg.lat, mapCfg.lng], { draggable: true }).addTo(pickMap);
    pickMarker.on('dragend', () => {
      setPicked(pickMarker.getLatLng().lat, pickMarker.getLatLng().lng, 'Custom location');
      const sel = $('areaSelect'); if (sel) sel.value = 'custom';
    });
    pickMap.on('click', (e) => {
      setPicked(e.latlng.lat, e.latlng.lng, 'Custom location');
      const sel = $('areaSelect'); if (sel) sel.value = 'custom';
    });
    setPicked(mapCfg.lat, mapCfg.lng, 'Barangay Hall (Command Center)');
    setTimeout(() => pickMap && pickMap.invalidateSize(), 50);
  }

  $('areaSelect').addEventListener('change', () => {
    const v = $('areaSelect').value;
    if (v !== 'custom') applyArea(Number(v));
  });

  $('useGpsBtn').onclick = () => {
    if (!lastPos || (pickBounds && !pickBounds.contains([lastPos.lat, lastPos.lng]))) {
      toast('Your GPS is outside the barangay area. Choose an area from the list or tap the map.', true);
      if (pickMap) pickMap.setView([mapCfg.lat, mapCfg.lng], mapCfg.zoom || 16);
      return;
    }
    setPicked(lastPos.lat, lastPos.lng, 'My GPS location');
    const sel = $('areaSelect'); if (sel) sel.value = 'custom';
    if (pickMap) pickMap.setView([lastPos.lat, lastPos.lng], 17);
  };
  $('centerBtn').onclick = () => {
    const sel = $('areaSelect'); if (sel) sel.value = '0';
    applyArea(0);
  };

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
    const gps = fresh && pickBounds && pickBounds.contains([lastPos.lat, lastPos.lng]) ? lastPos : null;
    const pos = picked || gps || mapCfg;
    const landmark = $('landmark').value.trim();
    const location_text = [pickedName, landmark].filter(Boolean).join(' - ') || null;
    const payload = {
      category, description: '',
      latitude: pos.lat, longitude: pos.lng,
      location_text,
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
        return `<div class="card alert" data-id="${i.id}" style="--c:${c.color}">
          <div class="rowtop"><b>${DOS.icon(c.icon, '', true)} ${esc(c.label)}</b>
          <span class="chip ${i.status}">${STATUS_LABEL[i.status]}</span></div>
          <div class="muted" style="margin-top:.3em">${esc(time(i.created_at))} &middot; ${esc(i.reference || '')}</div></div>`;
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

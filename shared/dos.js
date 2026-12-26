/* DOS EMERGENCY shared client library: API, live socket, alarm sounds, WebRTC calls. */
(function () {
  'use strict';
  const DOS = (window.DOS = {});
  const TOKEN_KEY = 'dos_token';
  const USER_KEY = 'dos_user';

  DOS.CATEGORIES = {
    accident: { label: 'Accident', icon: 'car', color: '#f59e0b' },
    fire: { label: 'Fire', icon: 'flame', color: '#ef4444' },
    medical: { label: 'Medical', icon: 'medical', color: '#3b82f6' },
    crime: { label: 'Crime', icon: 'shield-alert', color: '#a855f7' },
    other: { label: 'Other', icon: 'alert-circle', color: '#64748b' },
  };
  DOS.STATUS_LABEL = { pending: 'Pending', responding: 'Responding', resolved: 'Resolved' };

  /* ---------------- inline SVG icon set ----------------
     Minimal duotone: a soft 14% tint on the main shape, crisp 2px outline.
     Pass `true` (or a hex color) as the 3rd argument to DOS.icon for a
     semantic accent, or add data-accent on a [data-icon] element.
     Buttons keep plain currentColor so their icons stay high-contrast. */
  const TINT = ' fill="currentColor" fill-opacity=".14"';
  const ICONS = {
    'car': `<path${TINT} d="M3 13l2-5h9l3 4h4v4h-2"/><path d="M9 16h6"/><circle cx="7" cy="16" r="2"/><circle cx="17" cy="16" r="2"/><path d="M9 8v5"/>`,
    'flame': `<path${TINT} d="M12 22c4 0 7-2.7 7-6.5 0-2.6-1.6-4.7-3.2-6.3C14.3 7.7 13 5.7 13 3c-2.7 1.6-4 4.1-4 6.5 0 1.1.3 2 .7 2.8C8.4 12 7 10.7 7 8.5 5.7 10 5 12 5 15.5 5 19.3 8 22 12 22z"/>`,
    'medical': `<circle${TINT} cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>`,
    'shield-alert': `<path${TINT} d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v4"/><path d="M12 15h.01"/>`,
    'shield': `<path${TINT} d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>`,
    'alert-circle': `<circle${TINT} cx="12" cy="12" r="9"/><path d="M12 8v4"/><path d="M12 16h.01"/>`,
    'alert-triangle': `<path${TINT} d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>`,
    'siren': `<path${TINT} d="M7 18v-5a5 5 0 0 1 10 0v5"/><path d="M5 18h14"/><path d="M5 21h14"/><path d="M12 3v1"/><path d="M4.6 6.6l.8.8"/><path d="M19.4 6.6l-.8.8"/>`,
    'phone': `<path${TINT} d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>`,
    'camera': `<path${TINT} d="M3 8a2 2 0 0 1 2-2h2l1.5-2h7L17 6h2a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><circle cx="12" cy="13" r="3"/>`,
    'mic': `<rect${TINT} x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><path d="M12 18v4"/><path d="M8 22h8"/>`,
    'mic-off': '<path d="M15 9.34V5a3 3 0 0 0-5.94-.6"/><path d="M9 9v2a3 3 0 0 0 5.12 2.12"/><path d="M17 16.95A7 7 0 0 1 5 12v-1"/><path d="M12 19v3"/><path d="M8 22h8"/><path d="M2 2l20 20"/>',
    'bell': `<path${TINT} d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>`,
    'bell-off': '<path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.9 17.9 0 0 1 18 8a6 6 0 0 0-9.33-5"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M2 2l20 20"/>',
    'check': '<path d="m5 12 5 5L20 7"/>',
    'check-circle': `<circle${TINT} cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>`,
    'map-pin': `<path${TINT} d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>`,
    'play': '<path d="M7 4v16l13-8z" fill="currentColor" stroke="none"/>',
    'undo': '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    'arrow-left': '<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>',
    'hourglass': '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
  };
  /* Five restrained hues: coral, amber, mint, sky, lavender (+ slate). */
  DOS.ICON_ACCENTS = {
    'car': '#fbbf24', 'flame': '#fb7185', 'medical': '#60a5fa',
    'shield-alert': '#c084fc', 'alert-circle': '#94a3b8',
    'alert-triangle': '#fbbf24', 'siren': '#f87171',
    'shield': '#34d399', 'check': '#34d399', 'check-circle': '#34d399',
    'phone': '#38bdf8', 'camera': '#38bdf8', 'mic': '#38bdf8',
    'mic-off': '#f87171', 'bell': '#fbbf24', 'map-pin': '#38bdf8',
    'play': '#fbbf24', 'hourglass': '#fbbf24',
    'undo': '#94a3b8', 'arrow-left': '#94a3b8', 'bell-off': '#94a3b8',
  };
  DOS.icon = (name, cls, accent) => {
    const key = ICONS[name] ? name : 'alert-circle';
    const color = typeof accent === 'string' ? accent : (accent ? DOS.ICON_ACCENTS[key] : null);
    return `<svg class="icon${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${color ? ` style="color:${color}"` : ''}>${ICONS[key]}</svg>`;
  };
  DOS.setButton = (el, name, label) => {
    if (el) el.innerHTML = DOS.icon(name) + ' <span>' + DOS.esc(label) + '</span>';
  };
  DOS.hydrateIcons = (root) => {
    (root || document).querySelectorAll('[data-icon]').forEach((el) => {
      if (el.dataset.iconDone) return;
      el.innerHTML = DOS.icon(el.getAttribute('data-icon'), '', el.getAttribute('data-accent') || el.hasAttribute('data-accent'));
      el.dataset.iconDone = '1';
    });
  };

  DOS.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  DOS.time = (iso, withDate = true) =>
    new Date(iso).toLocaleString('en-PH', {
      timeZone: 'Asia/Manila',
      month: withDate ? 'short' : undefined,
      day: withDate ? 'numeric' : undefined,
      hour: 'numeric',
      minute: '2-digit',
      second: withDate ? undefined : '2-digit',
    });

  DOS.ago = (iso) => {
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (s < 60) return s + 's ago';
    if (s < 3600) return Math.floor(s / 60) + ' min ago';
    if (s < 86400) return Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min ago';
    return Math.floor(s / 86400) + ' d ago';
  };

  DOS.uuid = () =>
    window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === 'x' ? r : (r & 3) | 8).toString(16);
        });

  /* ---------------- API ---------------- */
  class Api {
    constructor() {
      this.base = (localStorage.getItem('dos_server') || '').replace(/\/$/, '');
      this.onAuthFail = null;
    }
    get token() { return localStorage.getItem(TOKEN_KEY) || ''; }
    get user() { try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch (e) { return null; } }
    saveSession(token, user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    }
    clearSession() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
    async request(path, opts = {}) {
      const headers = {};
      if (this.token) headers.Authorization = 'Bearer ' + this.token;
      let body;
      if (opts.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.json); }
      if (opts.form) body = opts.form;
      const res = await fetch(this.base + path, { method: opts.method || 'GET', headers, body });
      if (res.status === 401 && this.token && !path.startsWith('/api/auth/login')) {
        this.clearSession();
        if (this.onAuthFail) this.onAuthFail();
      }
      if (!res.ok) {
        let detail = res.statusText;
        try {
          const j = await res.json();
          detail = Array.isArray(j.detail) ? j.detail.map((d) => d.msg).join('; ') : j.detail || detail;
        } catch (e) { /* ignore */ }
        const err = new Error(detail);
        err.status = res.status;
        throw err;
      }
      if (opts.blob) return res.blob();
      return res.status === 204 ? null : res.json();
    }
    async login(username, password) {
      const r = await this.request('/api/auth/login', { method: 'POST', json: { username, password } });
      this.saveSession(r.access_token, r.user);
      return r.user;
    }
    logout() { this.clearSession(); }
    async photoUrl(incidentId, photoId) {
      const blob = await this.request(`/api/incidents/${incidentId}/photos/${photoId}`, { blob: true });
      return URL.createObjectURL(blob);
    }
    wsUrl() {
      const base = this.base || location.origin;
      return base.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(this.token);
    }
  }
  DOS.Api = Api;

  /* ---------------- live socket with auto-reconnect ---------------- */
  class Socket {
    constructor(api, { onMessage, onStatus }) {
      this.api = api; this.onMessage = onMessage; this.onStatus = onStatus || (() => {});
      this.ws = null; this.retry = 0; this.stopped = false; this.pingTimer = null;
    }
    connect() {
      this.stopped = false;
      if (!this.api.token) return;
      try { this.ws = new WebSocket(this.api.wsUrl()); } catch (e) { this._reconnect(); return; }
      this.ws.onopen = () => {
        this.retry = 0;
        this.onStatus('open');
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.ws && this.ws.readyState === 1 && this.ws.send('ping'), 25000);
      };
      this.ws.onmessage = (e) => {
        let msg; try { msg = JSON.parse(e.data); } catch (err) { return; }
        if (msg.type !== 'pong') this.onMessage(msg);
      };
      this.ws.onclose = (e) => {
        clearInterval(this.pingTimer);
        this.onStatus('closed');
        if (e.code === 4401) { this.api.clearSession(); if (this.api.onAuthFail) this.api.onAuthFail(); return; }
        this._reconnect();
      };
      this.ws.onerror = () => { try { this.ws.close(); } catch (e) { /* ignore */ } };
    }
    _reconnect() {
      if (this.stopped) return;
      const delay = Math.min(10000, 1000 * Math.pow(2, this.retry++));
      this.onStatus('reconnecting');
      setTimeout(() => this.connect(), delay);
    }
    send(obj) {
      if (this.ws && this.ws.readyState === 1) { this.ws.send(JSON.stringify(obj)); return true; }
      return false;
    }
    close() { this.stopped = true; clearInterval(this.pingTimer); if (this.ws) this.ws.close(); }
  }
  DOS.Socket = Socket;

  /* ---------------- alarm / ring sounds ---------------- */
  class Looper {
    constructor(pattern, interval) { this.pattern = pattern; this.interval = interval; this.timer = null; }
    static get ctx() {
      if (!Looper._ctx) { const C = window.AudioContext || window.webkitAudioContext; if (C) Looper._ctx = new C(); }
      return Looper._ctx;
    }
    static unlock() { const c = Looper.ctx; if (c && c.state === 'suspended') c.resume(); }
    play() {
      const ctx = Looper.ctx; if (!ctx) return;
      let t = ctx.currentTime;
      this.pattern.forEach(([freq, dur]) => {
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = 'square'; o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
        t += dur;
      });
    }
    start() { if (this.timer) return; this.play(); this.timer = setInterval(() => this.play(), this.interval); }
    stop() { clearInterval(this.timer); this.timer = null; }
    get running() { return !!this.timer; }
  }

  /* Realistic emergency alarms per incident category, synthesized with Web Audio.
     Every layer is pushed through a hard clipping waveshaper so the output hits
     full scale (maximum loudness) without needing external audio files. */
  function buildAlarmPatterns() {
    const patterns = {};
    const tone = (events, start, dur, from, to, wave, gain) =>
      events.push({ start, dur, from, to, wave, gain });

    { // Fire: NFPA temporal-three evacuation horn (3 blasts, then 1.5 s pause)
      const events = [];
      for (let i = 0; i < 3; i++) {
        const t = i;
        tone(events, t, 0.5, 520, 520, 'square', 1);
        tone(events, t, 0.5, 1040, 1040, 'sawtooth', 0.9);
        tone(events, t, 0.5, 780, 780, 'square', 0.55);
        tone(events, t, 0.5, 260, 260, 'square', 0.7);
      }
      patterns.fire = { period: 4000, events };
    }
    { // Medical: fast ambulance hi-lo two-tone siren ("wee-woo")
      const events = [];
      [700, 980, 700, 980].forEach((f, i) => {
        const t = i * 0.45;
        tone(events, t, 0.44, f, f, 'sawtooth', 1);
        tone(events, t, 0.44, f * 2, f * 2, 'square', 0.55);
        tone(events, t, 0.44, f / 2, f / 2, 'sawtooth', 0.65);
        tone(events, t, 0.44, f + 8, f + 8, 'sawtooth', 0.5);
      });
      patterns.medical = { period: 1800, events };
    }
    { // Crime: police siren, three fast yelps followed by a long wail
      const events = [];
      const sweep = (start, dur, from, to) => {
        tone(events, start, dur, from, to, 'sawtooth', 1);
        tone(events, start, dur, from * 0.5, to * 0.5, 'square', 0.6);
        tone(events, start, dur, from * 1.005, to * 1.005, 'sawtooth', 0.55);
      };
      let t = 0;
      for (let i = 0; i < 3; i++) { sweep(t, 0.22, 760, 1550); t += 0.22; sweep(t, 0.22, 1550, 760); t += 0.22; }
      sweep(t, 0.68, 760, 1550); t += 0.68;
      sweep(t, 0.68, 1550, 760); t += 0.68;
      patterns.crime = { period: 2700, events };
    }
    { // Accident: rapid dual-tone crash horn, five urgent honks then pause
      const events = [];
      for (let i = 0; i < 5; i++) {
        const t = i * 0.22;
        tone(events, t, 0.14, 440, 440, 'square', 1);
        tone(events, t, 0.14, 554, 554, 'sawtooth', 0.95);
        tone(events, t, 0.14, 220, 220, 'sawtooth', 0.6);
        tone(events, t, 0.14, 880, 880, 'sawtooth', 0.65);
        tone(events, t, 0.14, 1108, 1108, 'square', 0.5);
      }
      patterns.accident = { period: 1500, events };
    }
    { // Other: urgent triple high beep
      const events = [];
      for (let i = 0; i < 3; i++) {
        const t = i * 0.26;
        tone(events, t, 0.16, 1000, 1000, 'square', 1);
        tone(events, t, 0.16, 1500, 1500, 'sawtooth', 0.8);
        tone(events, t, 0.16, 500, 500, 'square', 0.6);
      }
      patterns.other = { period: 1100, events };
    }
    return patterns;
  }
  const ALARM_PATTERNS = buildAlarmPatterns();
  const ALARM_PRIORITY = ['fire', 'medical', 'crime', 'accident', 'other'];

  class Alarm {
    constructor() { this.timer = null; this.category = null; this.cycle = null; this.oscillators = []; }
    static get curve() {
      if (!Alarm._curve) {
        const n = 8193, c = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * 2 - 1;
          c[i] = Math.tanh(3.2 * x);
        }
        Alarm._curve = c;
      }
      return Alarm._curve;
    }
    _bus(ctx) {
      if (!ctx.__dosAlarmBus) {
        const bus = ctx.createGain();          // driven past 0 dB to saturate the shaper
        bus.gain.value = 1.35;
        const shaper = ctx.createWaveShaper(); // full-scale clipped output = max loudness
        shaper.curve = Alarm.curve;
        shaper.oversample = '4x';
        const out = ctx.createGain();
        out.gain.value = 1;
        bus.connect(shaper); shaper.connect(out); out.connect(ctx.destination);
        ctx.__dosAlarmBus = bus;
      }
      return ctx.__dosAlarmBus;
    }
    start(category) {
      const cat = ALARM_PATTERNS[category] ? category : 'other';
      if (this.timer && this.category === cat) return; // already ringing this alarm
      this._halt(0.02);
      this.category = cat;
      const ctx = Looper.ctx; if (!ctx) return;
      if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) { /* ignore */ } }
      const p = ALARM_PATTERNS[cat];
      this._play(p);
      this.timer = setInterval(() => this._play(p), p.period);
    }
    _play(p) {
      const ctx = Looper.ctx; if (!ctx || ctx.state === 'closed') return;
      const bus = this._bus(ctx);
      const startAt = ctx.currentTime + 0.015;
      const cycle = ctx.createGain();
      cycle.gain.value = 1;
      cycle.connect(bus);
      const oscs = [];
      for (const ev of p.events) {
        const t0 = startAt + ev.start;
        const o = ctx.createOscillator(); const g = ctx.createGain();
        o.type = ev.wave;
        if (ev.from === ev.to) o.frequency.setValueAtTime(ev.from, t0);
        else {
          o.frequency.setValueAtTime(ev.from, t0);
          o.frequency.exponentialRampToValueAtTime(ev.to, t0 + ev.dur);
        }
        const attack = Math.min(0.008, ev.dur / 4);
        const release = Math.min(0.025, ev.dur / 3);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(ev.gain, t0 + attack);
        g.gain.setValueAtTime(ev.gain, t0 + Math.max(attack, ev.dur - release));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + ev.dur);
        o.connect(g); g.connect(cycle);
        o.start(t0); o.stop(t0 + ev.dur + 0.02);
        oscs.push(o);
      }
      if (this.cycle) { try { this.cycle.disconnect(); } catch (e) { /* ignore */ } }
      this.cycle = cycle;
      this.oscillators = oscs;
    }
    _halt(fade) {
      clearInterval(this.timer); this.timer = null;
      const ctx = Looper._ctx;
      if (!ctx) { this.cycle = null; this.oscillators = []; return; }
      const now = ctx.currentTime;
      const cycle = this.cycle; this.cycle = null;
      if (cycle) {
        try {
          cycle.gain.cancelScheduledValues(now);
          cycle.gain.setValueAtTime(cycle.gain.value, now);
          cycle.gain.linearRampToValueAtTime(0.0001, now + fade);
        } catch (e) { /* ignore */ }
        setTimeout(() => { try { cycle.disconnect(); } catch (e) { /* ignore */ } }, (fade + 0.06) * 1000);
      }
      for (const o of this.oscillators) { try { o.stop(now + fade + 0.02); } catch (e) { /* ignore */ } }
      this.oscillators = [];
    }
    stop() { this._halt(0.015); this.category = null; }
    get running() { return !!this.timer; }
    get type() { return this.category; }
  }

  DOS.ALARM_PRIORITY = ALARM_PRIORITY;
  DOS.ALARM_LABELS = { fire: 'Fire', medical: 'Medical', crime: 'Crime', accident: 'Accident', other: 'General' };
  DOS.alarmCategory = (categories) => {
    const present = categories instanceof Set ? categories : new Set(categories || []);
    return ALARM_PRIORITY.find((c) => present.has(c)) || 'other';
  };
  DOS.unlockAudio = Looper.unlock;
  DOS.alarm = new Alarm();
  DOS.ringtone = new Looper([[520, 0.4], [0.001, 0.15], [520, 0.4]], 2500);
  document.addEventListener('click', Looper.unlock);
  document.addEventListener('keydown', Looper.unlock);

  /* ---------------- WebRTC call manager ---------------- */
  class CallManager {
    /* ui: { localVideo, remoteVideo, onState(state, info), onIncoming(info), onEnded(message) } */
    constructor(api, socket, ui) {
      this.api = api; this.socket = socket; this.ui = ui;
      this.state = 'idle'; this._reset();
    }
    _reset() {
      this.callId = null; this.role = null; this.peer = null; this.target = null; this.meta = {};
      this.pc = null; this.local = null; this.pendingIce = []; this.ringTimer = null; this.dropTimer = null;
    }
    _set(state, info) { this.state = state; this.ui.onState && this.ui.onState(state, info || {}); }
    _send(to, data) { return this.socket.send({ type: 'signal', to, data: Object.assign({ call_id: this.callId }, data) }); }

    async start(target, meta = {}) {
      if (this.state !== 'idle') return;
      this.callId = DOS.uuid(); this.role = 'caller'; this.target = target; this.meta = meta;
      this._set('calling', { label: meta.label || '' });
      if (!this._send(target, { type: 'call_request', incident_id: meta.incident_id || null })) {
        this._cleanup('Not connected to the server'); return;
      }
      this.ringTimer = setTimeout(() => {
        if (this.state === 'calling') { this._send(this.target, { type: 'call_end', reason: 'no_answer' }); this._cleanup('No answer'); }
      }, 45000);
    }

    async accept() {
      if (this.state !== 'ringing') return;
      clearTimeout(this.ringTimer);
      this._set('connecting', { label: this.meta.label });
      try { await this._startMedia(); } catch (e) {
        this._send(this.peer, { type: 'call_reject', reason: 'media' });
        this._cleanup(e.message); return;
      }
      this._send(this.peer, { type: 'call_accept' });
      if (this.api.user && this.api.user.role !== 'outpost') this._send('staff', { type: 'call_taken' });
    }

    reject() {
      if (this.state !== 'ringing') return;
      this._send(this.peer, { type: 'call_reject', reason: 'declined' });
      this._cleanup('Declined');
    }

    hangup() {
      if (this.state === 'idle') return;
      if (this.state === 'ringing') this._send(this.peer, { type: 'call_reject', reason: 'declined' });
      else if (this.state === 'calling') this._send(this.target, { type: 'call_end' });
      else if (this.peer) this._send(this.peer, { type: 'call_end' });
      this._cleanup('Call ended');
    }

    toggleMute() {
      if (!this.local) return false;
      const t = this.local.getAudioTracks()[0]; if (!t) return false;
      t.enabled = !t.enabled; return !t.enabled;
    }
    toggleCamera() {
      if (!this.local) return false;
      const t = this.local.getVideoTracks()[0]; if (!t) return false;
      t.enabled = !t.enabled; return !t.enabled;
    }

    _getUserMedia(constraints, ms = 4000) {
      /* Never wait forever on an unanswered browser permission prompt. */
      let timer, expired = false;
      return Promise.race([
        navigator.mediaDevices.getUserMedia(constraints).then((stream) => {
          clearTimeout(timer);
          if (expired) { stream.getTracks().forEach((t) => t.stop()); throw new Error('media timeout'); }
          return stream;
        }, (e) => { clearTimeout(timer); throw e; }),
        new Promise((_, reject) => { timer = setTimeout(() => { expired = true; reject(new Error('media timeout')); }, ms); })
      ]);
    }

    async _startMedia() {
      if (!window.RTCPeerConnection) {
        throw new Error('Calls need HTTPS. Open the secure (https) address of the server.');
      }
      const cfg = await this.api.request('/api/webrtc/config');
      this.pc = new RTCPeerConnection({ iceServers: cfg.iceServers });
      /* A missing or denied camera/microphone must not stop the call: the peer
         connection still receives the other side's audio/video (listen-only). */
      let warning = '';
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no mediaDevices');
        try {
          this.local = await this._getUserMedia({ audio: true, video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } });
        } catch (e) {
          if (e.message === 'media timeout') throw e;
          try {
            this.local = await this._getUserMedia({ audio: true });
            warning = 'Camera unavailable — audio only.';
          } catch (e2) {
            this.local = null;
            warning = 'Microphone/camera unavailable — listening only.';
          }
        }
      } catch (e) {
        this.local = null;
        warning = 'Microphone/camera need HTTPS — listening only.';
      }
      if (this.local) this.local.getTracks().forEach((t) => this.pc.addTrack(t, this.local));
      else {
        /* No camera/mic on this device: still negotiate media sections so ICE
           connects and the other side's audio/video can be received. */
        this.pc.addTransceiver('audio', { direction: 'recvonly' });
        this.pc.addTransceiver('video', { direction: 'recvonly' });
      }
      if (this.ui.localVideo) this.ui.localVideo.srcObject = this.local;
      if (warning && this.ui.onWarning) this.ui.onWarning(warning);
      this.pc.onicecandidate = (e) => { if (e.candidate && this.peer) this._send(this.peer, { type: 'ice', candidate: e.candidate }); };
      this.pc.ontrack = (e) => { if (this.ui.remoteVideo) this.ui.remoteVideo.srcObject = e.streams[0]; };
      this.pc.onconnectionstatechange = () => {
        if (!this.pc) return;
        const s = this.pc.connectionState;
        clearTimeout(this.dropTimer);
        if (s === 'connected') this._set('active', { label: this.meta.label });
        else if (s === 'failed') this._cleanup('Connection failed');
        else if (s === 'disconnected') this.dropTimer = setTimeout(() => this._cleanup('Connection lost'), 8000);
      };
    }

    async onSignal(msg) {
      if (msg.type === 'signal_error') {
        if (this.state === 'calling') this._cleanup(msg.reason === 'offline' ? 'They are not online' : 'Call not allowed');
        return;
      }
      const d = msg.data || {}; const from = msg.from || {};
      if (d.type === 'call_request') {
        if (this.state !== 'idle') { this.socket.send({ type: 'signal', to: { user_id: from.user_id }, data: { type: 'call_reject', call_id: d.call_id, reason: 'busy' } }); return; }
        this.callId = d.call_id; this.role = 'callee'; this.peer = { user_id: from.user_id };
        this.meta = { label: from.label, incident_id: d.incident_id, from };
        this._set('ringing', { label: from.label });
        if (this.ui.onIncoming) this.ui.onIncoming(this.meta);
        this.ringTimer = setTimeout(() => { if (this.state === 'ringing') this._cleanup('Missed call'); }, 45000);
        return;
      }
      if (d.call_id !== this.callId || this.state === 'idle') return;
      if (this.peer && from.user_id !== this.peer.user_id && d.type !== 'call_taken') return;

      switch (d.type) {
        case 'call_taken':
          if (this.state === 'ringing') this._cleanup('Answered by someone else');
          break;
        case 'call_accept':
          if (this.role === 'caller' && this.state === 'calling') {
            clearTimeout(this.ringTimer);
            this.peer = { user_id: from.user_id };
            this.meta.label = from.label || this.meta.label;
            if (this.api.user && this.api.user.role === 'outpost') this._send('staff', { type: 'call_taken' });
            this._set('connecting', { label: this.meta.label });
            try {
              await this._startMedia();
              const offer = await this.pc.createOffer();
              await this.pc.setLocalDescription(offer);
              this._send(this.peer, { type: 'offer', sdp: offer.sdp });
            } catch (e) { this._send(this.peer, { type: 'call_end' }); this._cleanup(e.message); }
          }
          break;
        case 'call_reject':
          // An outpost ringing all staff keeps ringing if one dispatcher declines
          if (this.role === 'caller' && this.state === 'calling' && this.target === 'staff') break;
          this._cleanup(d.reason === 'busy' ? 'Line is busy' : 'Call declined');
          break;
        case 'offer':
          if (this.pc && this.role === 'callee') {
            await this.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
            await this._flushIce();
            const answer = await this.pc.createAnswer();
            await this.pc.setLocalDescription(answer);
            this._send(this.peer, { type: 'answer', sdp: answer.sdp });
          }
          break;
        case 'answer':
          if (this.pc && this.role === 'caller') { await this.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp }); await this._flushIce(); }
          break;
        case 'ice':
          if (this.pc && this.pc.remoteDescription) { try { await this.pc.addIceCandidate(d.candidate); } catch (e) { /* ignore */ } }
          else this.pendingIce.push(d.candidate);
          break;
        case 'call_end':
          this._cleanup('Call ended by the other side');
          break;
      }
    }

    async _flushIce() {
      for (const c of this.pendingIce.splice(0)) { try { await this.pc.addIceCandidate(c); } catch (e) { /* ignore */ } }
    }

    _cleanup(message) {
      clearTimeout(this.ringTimer); clearTimeout(this.dropTimer);
      if (this.pc) { try { this.pc.close(); } catch (e) { /* ignore */ } }
      if (this.local) this.local.getTracks().forEach((t) => t.stop());
      if (this.ui.localVideo) this.ui.localVideo.srcObject = null;
      if (this.ui.remoteVideo) this.ui.remoteVideo.srcObject = null;
      this._reset();
      this._set('idle');
      if (this.ui.onEnded) this.ui.onEnded(message || '');
    }
  }
  DOS.CallManager = CallManager;
  DOS.hydrateIcons();
})();

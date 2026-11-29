/* 多人連線：透過免費公開 MQTT 伺服器轉送訊息（任何網路都能連），房主負責出題與計分 */
(function () {
  'use strict';
  const { $, esc, show, toast, loading } = UI;
  const PREFIX = 'twgeo-v1-';
  const COLORS = ['#ffd43b', '#4dabf7', '#ff6b6b', '#51cf66', '#cc5de8', '#ff922b', '#20c997', '#f06595'];
  const START_HP = 6000;

  const N = {
    mq: null, T: '', beat: null, seen: {}, isHost: false, myId: null, players: [], settings: null, mode: 'party',
    phase: 'none', settingsUI: null, lastLobbyMsg: null,
    // 房主專用
    H: null
  };
  const NET = window.NET = {
    active: () => !!N.mq,
    openLobby, leave
  };

  /* ---------- 大廳畫面 ---------- */
  function openLobby(mode) {
    N.mode = mode;
    $('#lobbyTitle').innerHTML = mode === 'duel' ? IC.ic('swords') + '對決' : IC.ic('users') + '派對';
    $('#lobbyJoin').classList.remove('hidden'); $('#lobbyRoom').classList.add('hidden');
    $('#inName').value = localStorage.getItem('twgeo_name') || '';
    $('#joinStatus').textContent = '';
    const c = new URLSearchParams(location.search).get('room'); if (c) $('#inCode').value = c.toUpperCase();
    show('lobby');
  }
  const myName = () => {
    const n = $('#inName').value.trim().slice(0, 12);
    if (!n) { toast('請先輸入暱稱'); return null; }
    localStorage.setItem('twgeo_name', n); return n;
  };
  $('#btnCreate').onclick = () => { const n = myName(); if (!n) return; createRoom(n); };
  $('#btnJoin').onclick = () => { const n = myName(); if (!n) return; const c = $('#inCode').value.trim().toUpperCase(); if (c.length !== 4) return toast('房間碼是 4 碼'); joinRoom(n, c); };
  $('#inCode').addEventListener('keydown', e => e.key === 'Enter' && $('#btnJoin').click());
  $('#btnLeaveLobby').onclick = () => leave();
  $('#btnCopyCode').onclick = () => {
    const url = location.origin + location.pathname + '?room=' + N.code;
    const text = `來玩台灣街景猜猜看！房間碼：${N.code}\n${url}`;
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('已複製邀請連結'), () => prompt('複製這段給朋友', text));
  };
  $('#lobbyMode').querySelectorAll('button').forEach(b => b.onclick = () => {
    if (!N.isHost) return; N.mode = b.dataset.v; hostBroadcastLobby();
  });
  $('#btnStartMulti').onclick = () => { if (!N.isHost) return; if (!N.settings.counties.length) return toast('請至少選一個縣市'); hostStart(); };

  function genCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({ length: 4 }, () => a[Math.random() * a.length | 0]).join(''); }
  const rid = () => Math.random().toString(36).slice(2, 10);
  // 三台免費公開 MQTT 伺服器（WebSocket）。同時連全部、訊息同時發到每一台，只要雙方有任一台相通就能玩
  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081'];
  const topicOf = code => 'twgeo/v3/' + code;
  const dec = new TextDecoder();
  const parse = buf => { try { return JSON.parse(typeof buf === 'string' ? buf : dec.decode(buf)); } catch (e) { return null; } };
  const status = t => { $('#joinStatus').textContent = t; };

  /* Firebase 即時資料庫：包成跟 MQTT 客戶端一樣的介面，放進 Mesh 一起用（主力），MQTT 當備援 */
  let fbApp = null;
  function fireClient() {
    if (!window.firebase || !window.TW_FIREBASE) return null;
    try { fbApp = fbApp || firebase.initializeApp(window.TW_FIREBASE, 'twgeo'); } catch (e) { return null; }
    const db = fbApp.database();
    const h = {}, once = {}, subs = new Map();
    let offset = 0;
    const emit = (e, ...a) => { (h[e] || []).forEach(f => f(...a)); const o = once[e] || []; once[e] = []; o.forEach(f => f(...a)); };
    const ref = t => db.ref(t);  // topic 'twgeo/v3/CODE/all' 直接當路徑
    const connRef = db.ref('.info/connected');
    const onConn = snap => {
      const v = !!snap.val();
      if (v && !c.connected) { c.connected = true; emit('connect'); }
      else if (!v && c.connected) { c.connected = false; emit('close'); }
    };
    const offRef = db.ref('.info/serverTimeOffset'), onOff = s => { offset = s.val() || 0; };
    offRef.on('value', onOff);
    const c = {
      connected: false, isFirebase: true, getOffset: () => offset,
      on(e, f) { (h[e] = h[e] || []).push(f); return c; },
      once(e, f) { (once[e] = once[e] || []).push(f); return c; },
      subscribe(topics) {
        (Array.isArray(topics) ? topics : [topics]).forEach(t => {
          if (subs.has(t)) return;
          if (t.endsWith('/state')) {
            const f = snap => { const v = snap.val(); if (v) emit('message', t, v); };
            ref(t).child('r').on('value', f);
            subs.set(t, () => ref(t).child('r').off('value', f));
          } else {
            // 只收訂閱之後的新訊息；斷線期間漏掉的，重連後會自動補送
            const q = ref(t).child('m').orderByChild('ts').startAt(Date.now() + offset - 5000);
            const f = snap => { const v = snap.val(); if (v && v.p) emit('message', t, v.p); };
            q.on('child_added', f);
            subs.set(t, () => q.off('child_added', f));
          }
        });
        return c;
      },
      publish(t, p, o) {
        if (o && o.retain) ref(t).child('r').set(p || null).catch(() => {});
        else ref(t).child('m').push({ p, ts: firebase.database.ServerValue.TIMESTAMP }).catch(() => {});
        return c;
      },
      reconnect() { try { db.goOnline(); } catch (e) {} },
      end() { subs.forEach(off => off()); subs.clear(); connRef.off('value', onConn); offRef.off('value', onOff); c.connected = false; }
    };
    connRef.on('value', onConn);
    return c;
  }
  // 房主離開時清掉房間資料
  function fireCleanup(T) { try { if (fbApp) fbApp.database().ref(T).remove().catch(() => {}); } catch (e) {} }

  const Mesh = {
    clients: [], subs: [], handler: null, onConnect: null, seen: new Set(), seenQ: [],
    open(id) {
      this.close();
      const fc = fireClient();
      this.clients = (fc ? [fc] : []).concat(BROKERS.map(url => mqtt.connect(url, { clientId: 'twgeo_' + id, clean: false, connectTimeout: 10000, reconnectPeriod: 3000, keepalive: 30 })));
      this.clients.forEach(c => {
        c.on('connect', () => { if (this.subs.length) c.subscribe(this.subs, { qos: 1 }); netStatus(); this.onConnect && this.onConnect(c); });
        c.on('close', netStatus); c.on('offline', netStatus); c.on('error', () => {});
        c.on('message', (topic, buf) => {
          const m = parse(buf); if (!m) return;
          if (m.mid) { // 同一則訊息會從多台伺服器收到，用編號去重
            if (this.seen.has(m.mid)) return;
            this.seen.add(m.mid); this.seenQ.push(m.mid); if (this.seenQ.length > 800) this.seen.delete(this.seenQ.shift());
          }
          this.handler && this.handler(topic, m);
        });
      });
    },
    ready(ms) {
      return new Promise(res => {
        if (this.count()) return res(true);
        const t = setTimeout(() => res(false), ms);
        this.clients.forEach(c => c.once('connect', () => { clearTimeout(t); res(true); }));
      });
    },
    count() { return this.clients.filter(c => c.connected).length; },
    subscribe(topics) { this.subs = topics; this.clients.forEach(c => c.connected && c.subscribe(topics, { qos: 1 })); },
    publish(topic, msg, retain) {
      const p = typeof msg === 'string' ? msg : JSON.stringify(Object.assign({ mid: rid() + rid() }, msg));
      this.clients.forEach(c => { try { c.publish(topic, p, { qos: 1, retain: !!retain }); } catch (e) {} });
    },
    close(graceful) {
      const cs = this.clients; Object.assign(this, { clients: [], subs: [], handler: null, onConnect: null });
      setTimeout(() => cs.forEach(c => { try { c.end(!graceful); } catch (e) {} }), graceful ? 500 : 0);
      netStatus();
    }
  };
  function netStatus() {
    const el = $('#netStatus'); if (!el) return;
    const n = Mesh.count(), tot = Mesh.clients.length, fb = Mesh.clients.find(c => c.isFirebase);
    el.textContent = !tot ? '' : fb ? `主線路 ${fb.connected ? '正常' : '連線中'}・備援 ${n - (fb.connected ? 1 : 0)} / ${tot - 1} 台` : `連線伺服器 ${n} / ${tot} 台正常`;
    el.className = 'net-status ' + (n === 0 ? 'bad' : n < tot ? 'mid' : 'good');
  }
  const publish = (topic, msg) => N.mq && Mesh.publish(topic, msg);

  /* ---------- 共用時鐘：回合開始/結束用同一個時間點，所有人同步 ---------- */
  let estOffset = null;
  function fbOffset() { const fb = Mesh.clients.find(c => c.isFirebase && c.connected); return fb ? fb.getOffset() : null; }
  function serverNow() {
    if (N.isHost) return Date.now() + (fbOffset() || 0);
    if (N.hostFb) { const o = fbOffset(); if (o != null) return Date.now() + o; }  // 雙方都對準 Firebase 伺服器時間
    return Date.now() + (estOffset || 0);                                       // 否則用房主訊息的時間戳估計
  }
  const toLocal = t => t - (serverNow() - Date.now());

  /* ---------- 斷線重連：把房間資訊存在瀏覽器，重整或斷線後自動回到房間 ---------- */
  const SKEY = 'twgeo_session', HKEY = 'twgeo_hoststate';
  function saveSession() {
    if (!N.mq) return;
    const v = JSON.stringify({ ts: Date.now(), code: N.code, id: N.myId, name: N.myName, host: N.isHost, mode: N.mode });
    sessionStorage.setItem(SKEY, v); localStorage.setItem(SKEY, v); localStorage.setItem(AKEY, JSON.stringify({ tab: TAB, ts: Date.now() }));
  }
  // 分頁心跳：在房間裡的分頁每 3 秒標記一次「還活著」，避免同一瀏覽器的新分頁搶走它的身分
  const TAB = 't' + Math.random().toString(36).slice(2, 9), AKEY = 'twgeo_alive';
  setInterval(() => { if (N.mq) localStorage.setItem(AKEY, JSON.stringify({ tab: TAB, ts: Date.now() })); }, 3000);
  function otherTabAlive() {
    try { const a = JSON.parse(localStorage.getItem(AKEY)); return a && a.tab !== TAB && Date.now() - a.ts < 7000; } catch (e) { return false; }
  }
  function loadSession() {
    try {
      let v = JSON.parse(sessionStorage.getItem(SKEY));          // 同一分頁重整：一定接回
      if (!v && !otherTabAlive()) v = JSON.parse(localStorage.getItem(SKEY)); // 分頁被關掉後重開：沒有其他分頁在用才接回
      return v && Date.now() - v.ts < 3 * 3600e3 ? v : null;
    } catch (e) { return null; }
  }
  function clearSession() {
    sessionStorage.removeItem(SKEY); sessionStorage.removeItem(HKEY);
    if (!otherTabAlive()) { localStorage.removeItem(SKEY); localStorage.removeItem(HKEY); }
  }
  function saveHost() {
    if (!N.isHost || !N.mq) return;
    const H = N.H;
    const hv = JSON.stringify({ players: N.players, settings: N.settings, mode: N.mode, phase: N.phase, gone: N.gone, banned: [...(N.banned || [])],
      H: H && { round: H.round, used: [...H.used], scale: H.scale, totals: H.totals, hp: H.hp, alive: [...H.alive], hist: H.hist, loc: H.loc,
        guesses: H.guesses, hurried: H.hurried, startMsg: H.startMsg, lastRound: H.lastRound, hurryUntil: H.hurryUntil, lastResult: H.lastResult } });
    sessionStorage.setItem(HKEY, hv); localStorage.setItem(HKEY, hv);
    saveSession();
  }

  async function createRoom(name, resume) {
    if (N.mq) return;
    status(resume ? '重新連線中…' : '建立房間中…'); $('#btnCreate').disabled = true;
    const code = resume ? resume.code : genCode(), id = resume ? resume.id : 'h' + rid(), T = topicOf(code);
    Mesh.open(id);
    Mesh.subscribe([T + '/host']);
    Mesh.handler = (topic, m) => {
      if (topic !== T + '/host' || !m.from || !N.isHost) return;
      N.seen[m.from] = Date.now();
      hostHandle(m.from, m);
    };
    const ok = await Mesh.ready(12000);   // 任一台連上就開房
    $('#btnCreate').disabled = false;
    if (!ok) { Mesh.close(); loading(false); if (resume) clearSession(); return status('連不上任何連線伺服器，請稍後再試或換個網路'); }
    Object.assign(N, { mq: Mesh, T, isHost: true, myId: id, code, seen: {}, gone: {}, myName: name });
    N.players = [{ id, name, color: COLORS[0] }];
    N.settings = N.settings || UI.defaultSettings();
    N.phase = 'lobby';
    let hs = null;
    if (resume) { try { hs = JSON.parse(sessionStorage.getItem(HKEY) || localStorage.getItem(HKEY)); } catch (e) {} }
    if (hs) {
      Object.assign(N, { players: hs.players, settings: hs.settings, mode: hs.mode, phase: hs.phase, gone: hs.gone || {}, banned: new Set(hs.banned || []) });
      if (hs.H) N.H = Object.assign({}, hs.H, { used: new Set(hs.H.used), alive: new Set(hs.H.alive), next: null });
      else if (N.phase !== 'lobby') N.phase = 'lobby';
      const now = Date.now(); N.players.forEach(p => N.seen[p.id] = now);
    }
    // 房間存在標記（retained）：讓加入的人分辨「房碼錯誤」和「房主暫時沒回應」；之後連上的伺服器也補發
    const mark = () => Mesh.publish(T + '/state', { t: 'room', at: Date.now() }, true);
    mark();
    Mesh.onConnect = () => { mark(); if (N.phase === 'lobby') hostBroadcastLobby(); };
    // 90 秒沒收到心跳的玩家視為離線（手機切到背景一下不會被踢）
    N.beat = setInterval(() => {
      const now = Date.now();
      if (document.hidden) return;
      N.players.slice(1).forEach(p => { if (now - (N.seen[p.id] || now) > 90000) hostLeft(p.id); });
    }, 5000);
    status(''); loading(false); enterRoomUI(); netStatus();
    if (!hs || N.phase === 'lobby') hostBroadcastLobby();
    else hostResume();
    saveHost();
  }
  // 房主重整後接續遊戲：補回計時器、重新廣播目前狀態
  function hostResume() {
    const H = N.H;
    if (N.phase === 'loading' || N.phase === 'starting') { H.round--; return hostNextRound(); }
    if (N.phase === 'round' && H.lastRound) {
      if (H.lastRound.deadline) H.timer = setTimeout(hostEndRound, Math.max(0, H.lastRound.deadline - serverNow()) + 1500);
      if (H.hurryUntil) H.hurry = setTimeout(hostEndRound, Math.max(0, H.hurryUntil - serverNow()) + 1500);
    }
    broadcast(syncMsg());
    toast('已重新連回房間');
  }

  async function joinRoom(name, code, resume) {
    if (N.mq) return;
    estOffset = null;
    status(resume ? '重新連線中…' : '連線中…'); $('#btnJoin').disabled = true;
    const id = resume ? resume.id : 'c' + rid(), T = topicOf(code);
    let joined = false, done = false, found = false, timer = null, retry = null;
    const sendJoin = () => Mesh.publish(T + '/host', { t: 'join', name, from: id });
    const giveUp = msg => {
      if (done) return; done = true; clearInterval(retry); clearTimeout(timer); Mesh.close();
      $('#btnJoin').disabled = false; loading(false); if (resume) clearSession(); status(msg);
    };
    Mesh.open(id);
    Mesh.subscribe([T + '/all', T + '/state']);
    Mesh.handler = (topic, m) => {
      if (topic === T + '/state') {
        if (m.t === 'room' && !found && !joined) {
          found = true; clearTimeout(timer);
          status('已找到房間，等待房主回應…（房主的瀏覽器要開在畫面上）');
          timer = setTimeout(() => { if (!joined) giveUp('房主沒有回應，請房主回到遊戲畫面後再試一次'); }, 60000);
        }
        return;
      }
      if (topic !== T + '/all') return;
      if (m.to && m.to !== id) return;
      if (!joined) {
        if (m.t === 'err' && m.to === id) return giveUp(m.msg);
        const ok = (m.t === 'lobby' && m.players.some(p => p.id === id)) || (m.t === 'sync' && m.to === id);
        if (!ok) return;
        joined = true; done = true; clearTimeout(timer); clearInterval(retry); loading(false);
        Object.assign(N, { mq: Mesh, T, isHost: false, myId: id, code, myName: name });
        saveSession();
        sendHost({ t: 'join', name }); // 確保拿到最新狀態（伺服器可能先補送舊訊息）
        N.beat = setInterval(() => sendHost({ t: 'ping' }), 10000);
        $('#btnJoin').disabled = false; status('');
      }
      if (m.t === 'hostgone') { toast('房主已離開房間', 3500); clearSession(); leave(); return; }
      clientHandle(m);
    };
    // 新連上（或重新連上）任何一台伺服器時都報到一次
    Mesh.onConnect = () => { if (joined) sendHost({ t: 'join', name }); else sendJoin(); };
    const ok = await Mesh.ready(12000);
    if (!ok) return giveUp('連不上任何連線伺服器，請稍後再試或換個網路');
    status(resume ? '重新連線中…' : '尋找房間中…');
    retry = setInterval(() => { if (!joined) sendJoin(); }, 3000);
    // 8 秒內沒看到房間標記也沒有房主回應 → 房碼錯誤
    timer = setTimeout(() => { if (!found && !joined) giveUp('找不到這個房間，請確認房間碼'); }, 8000);
  }

  function leave() {
    clearInterval(N.beat);
    if (N.mq) {
      try {
        if (N.isHost) { Mesh.publish(N.T + '/all', { t: 'hostgone' }); Mesh.publish(N.T + '/state', '', true); const T = N.T; setTimeout(() => fireCleanup(T), 1500); }
        else Mesh.publish(N.T + '/host', { t: 'leave', from: N.myId });
      } catch (e) {}
      Mesh.close(true);
    }
    if (N.H) clearTimers();
    clearSession();
    Object.assign(N, { mq: null, isHost: false, players: [], phase: 'none', H: null, seen: {}, gone: {}, banned: new Set() });
    UI.endRoundUI(); loading(false); show('home');
    history.replaceState(null, '', location.pathname);
  }

  function enterRoomUI() {
    $('#lobbyJoin').classList.add('hidden'); $('#lobbyRoom').classList.remove('hidden');
    $('#roomCode').textContent = N.code;
    const el = $('#lobbySettings');
    N.settingsUI = UI.mountSettings(el, N.settings, { editable: N.isHost, kind: N.mode, onChange: () => hostBroadcastLobby() });
    $('#btnStartMulti').classList.toggle('hidden', !N.isHost);
    $('#lobbyMode').classList.toggle('disabled', !N.isHost);
    show('lobby');
  }
  function renderLobby() {
    $('#lobbyTitle').innerHTML = N.mode === 'duel' ? IC.ic('swords') + '對決' : IC.ic('users') + '派對';
    $('#lobbyMode').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === N.mode));
    $('#playerCount').textContent = `(${N.players.length}/8)`;
    $('#playerList').innerHTML = N.players.map((p, i) => `<li><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.id === N.myId ? '（你）' : ''}` +
      (i === 0 ? '<span class="crown">' + IC.ic('crown') + '房主</span>' : N.isHost ? `<button class="kick" data-kick="${p.id}" title="移出房間">${IC.ic('x')}移出</button>` : '') + '</li>').join('');
    if (N.settingsUI) { N.settingsUI.setKind(N.mode); N.settingsUI.update(N.settings); }
    const need = N.mode === 'duel' ? 2 : 1;
    $('#btnStartMulti').disabled = N.players.length < need;
    $('#lobbyHint').textContent = N.isHost ? (N.players.length < need ? '對決需要至少 2 位玩家，把房間碼傳給朋友吧！' : '把房間碼傳給朋友，人到齊就可以開始。')
      : '等待房主開始遊戲…';
  }

  // 房主移出玩家（大廳名單或遊戲中右上角的玩家標籤）
  $('#playerList').addEventListener('click', e => {
    const b = e.target.closest('[data-kick]'); if (!b || !N.isHost) return;
    confirmKick(b.dataset.kick);
  });
  function confirmKick(pid) {
    const p = N.players.find(x => x.id === pid); if (!p || pid === N.myId) return;
    if (confirm(`要把「${p.name}」移出房間嗎？`)) hostKick(pid);
  }
  function hostKick(pid) {
    const p = N.players.find(x => x.id === pid); if (!p) return;
    sendTo(pid, { t: 'kicked' });
    hostLeft(pid, true);
    if (N.gone) delete N.gone[pid];
    toast(`已將「${p.name}」移出房間`);
    saveHost();
  }

  /* ---------- 傳訊 ---------- */
  function sendHost(msg) { if (N.isHost) hostHandle(N.myId, msg); else publish(N.T + '/host', Object.assign({ from: N.myId }, msg)); }
  function sendTo(pid, msg) {
    if (pid === N.myId) return clientHandle(msg);
    publish(N.T + '/all', Object.assign({ to: pid }, msg, N.isHost ? { now: serverNow(), fb: fbOffset() != null } : {}));
  }
  function broadcast(msg) {
    if (N.isHost) { msg.now = serverNow(); msg.fb = fbOffset() != null; }
    publish(N.T + '/all', msg);
    const H = N.H;
    if (N.isHost && H) {
      if (msg.t === 'start') H.startMsg = msg;
      if (msg.t === 'round') { H.lastRound = msg; H.hurryUntil = 0; }
      if (msg.t === 'hurry') H.hurryUntil = msg.until;
      if (msg.t === 'result') H.lastResult = msg;
    }
    clientHandle(msg);
    saveHost();
  }
  // 給重連玩家的完整狀態
  function syncMsg() {
    const H = N.H, m = { t: 'sync', lobby: { t: 'lobby', players: N.players, settings: N.settings, mode: N.mode }, phase: N.phase };
    if (H && N.phase !== 'lobby') {
      m.start = Object.assign({}, H.startMsg, { players: N.players });
      if (N.phase === 'round' && H.lastRound) {
        const r = Object.assign({}, H.lastRound, { totals: H.totals, hp: H.hp, alive: [...H.alive], hurryUntil: H.hurryUntil || 0 });
        m.round = r; m.guessed = Object.keys(H.guesses || {});
      }
      if ((N.phase === 'result' || N.phase === 'final') && H.lastResult) m.result = H.lastResult;
    }
    return m;
  }
  function hostBroadcastLobby() { broadcast({ t: 'lobby', players: N.players, settings: N.settings, mode: N.mode }); }

  /* ---------- 房主邏輯 ---------- */
  function hostHandle(pid, m) {
    if (m.t === 'join') {
      if (N.players.some(p => p.id === pid)) return N.phase === 'lobby' ? hostBroadcastLobby() : sendTo(pid, syncMsg());
      if (N.gone && N.gone[pid]) { // 被判定離線後又回來
        N.players.push(N.gone[pid]); delete N.gone[pid];
        if (N.H && N.mode === 'duel' && N.H.hp[pid] > 0) N.H.alive.add(pid);
        toast(m.name + ' 回來了');
        if (N.phase === 'lobby') return hostBroadcastLobby();
        broadcast({ t: 'players', players: N.players }); return sendTo(pid, syncMsg());
      }
      if (N.players.length >= 8) return sendTo(pid, { t: 'err', msg: '房間已滿' });
      if (N.phase !== 'lobby') return sendTo(pid, { t: 'err', msg: '遊戲已經開始，請等下一場' });
      const used = N.players.map(p => p.color);
      N.players.push({ id: pid, name: String(m.name).slice(0, 12), color: COLORS.find(c => !used.includes(c)) || COLORS[N.players.length % 8] });
      hostBroadcastLobby(); toast(m.name + ' 加入了房間');
    } else if (m.t === 'leave') hostLeft(pid);
    else if (m.t === 'guess') hostGuess(pid, m);
    else if (m.t === 'next' && pid === N.myId) hostNext();
  }
  function hostLeft(pid, kicked) {
    const p = N.players.find(p => p.id === pid); if (!p) return;
    N.players = N.players.filter(p => p.id !== pid); delete N.seen[pid];
    if (N.phase !== 'lobby' && !kicked) (N.gone = N.gone || {})[pid] = p;
    if (!kicked) toast(p.name + ' 離開了');
    if (N.phase === 'lobby') hostBroadcastLobby();
    else if (N.H) {
      N.H.alive.delete(pid);
      broadcast({ t: 'players', players: N.players });
      if (N.phase === 'round') checkAllGuessed();
      if (N.mode === 'duel' && N.H.alive.size <= 1 && N.phase === 'round') hostEndRound();
    }
  }
  function clearTimers() { clearTimeout(N.H.timer); clearTimeout(N.H.hurry); }

  async function hostStart() {
    const s = N.settings;
    N.H = { round: 0, used: new Set(), scale: TW.scoreScale(s.counties), totals: {}, hp: {}, alive: new Set(N.players.map(p => p.id)), hist: [], next: null };
    N.players.forEach(p => { N.H.totals[p.id] = 0; N.H.hp[p.id] = START_HP; });
    N.phase = 'starting';
    broadcast({ t: 'start', settings: s, mode: N.mode, players: N.players });
    hostNextRound();
  }
  const mult = r => r <= 4 ? 1 : r <= 6 ? 1.5 : r <= 8 ? 2 : 2 + 0.5 * Math.ceil((r - 8) / 2);

  async function hostNextRound() {
    const H = N.H, s = N.settings;
    H.round++; N.phase = 'loading';
    let loc;
    try { loc = (H.next && await H.next) || await TW.findLocation(s.counties, { used: H.used }); }
    catch (e) { toast(e.message); broadcast({ t: 'err', msg: '房主找不到地點：' + e.message }); N.phase = 'lobby'; hostBroadcastLobby(); return; }
    H.next = TW.findLocation(s.counties, { used: H.used }).catch(() => null);
    H.loc = loc; H.guesses = {}; H.hurried = false; N.phase = 'round';
    const ms = (s.time || 0) * 1000;
    // 約定約 3 秒後同時開始：大家先在倒數中載入街景，時間到一起揭曉
    const startAt = serverNow() + (H.round === 1 ? 3800 : 3300), deadline = ms ? startAt + ms : 0;
    broadcast({ t: 'round', i: H.round, loc, ms, startAt, deadline, mult: N.mode === 'duel' ? mult(H.round) : 1, totals: H.totals, hp: H.hp, alive: [...H.alive] });
    clearTimers();
    if (deadline) H.timer = setTimeout(hostEndRound, deadline - serverNow() + 1500);
  }
  function activeIds() { return N.players.map(p => p.id).filter(id => N.mode !== 'duel' || N.H.alive.has(id)); }
  function hostGuess(pid, m) {
    const H = N.H;
    if (!H || N.phase !== 'round' || m.i !== H.round || H.guesses[pid] || !activeIds().includes(pid)) return;
    const g = m.lat != null ? { lat: +m.lat, lng: +m.lng } : null;
    const d = g ? TW.distKm(g, H.loc) : null;
    H.guesses[pid] = { lat: g && g.lat, lng: g && g.lng, d, score: g ? TW.score(d, H.scale) : 0 };
    broadcast({ t: 'guessed', pid });
    if (N.mode === 'duel' && !H.hurried && g) {
      H.hurried = true;
      const until = serverNow() + 15000;
      broadcast({ t: 'hurry', until, by: pid });
      clearTimeout(H.hurry); H.hurry = setTimeout(hostEndRound, 16500);
    }
    checkAllGuessed();
  }
  function checkAllGuessed() { if (activeIds().every(id => N.H.guesses[id])) hostEndRound(); }

  function hostEndRound() {
    const H = N.H; if (N.phase !== 'round') return;
    clearTimers(); N.phase = 'result';
    const ids = activeIds();
    ids.forEach(id => { if (!H.guesses[id]) H.guesses[id] = { lat: null, lng: null, d: null, score: 0 }; });
    let damage = {}, final = false, winner = null, m = 1;
    if (N.mode === 'party') {
      ids.forEach(id => H.totals[id] += H.guesses[id].score);
      final = H.round >= N.settings.rounds;
    } else {
      m = mult(H.round);
      const best = Math.max(...ids.map(id => H.guesses[id].score));
      ids.forEach(id => { damage[id] = Math.round((best - H.guesses[id].score) * m); H.hp[id] = Math.max(0, H.hp[id] - damage[id]); if (H.hp[id] <= 0) H.alive.delete(id); });
      if (H.alive.size <= 1) {
        final = true;
        winner = H.alive.size === 1 ? [...H.alive][0] : ids.sort((a, b) => H.guesses[b].score - H.guesses[a].score)[0];
      }
    }
    H.hist.push({ loc: H.loc, guesses: H.guesses });
    broadcast({ t: 'result', i: H.round, loc: H.loc, guesses: H.guesses, totals: H.totals, hp: H.hp, damage, mult: m,
      final, winner, rounds: N.settings.rounds, players: N.players, hist: final ? H.hist : null });
  }
  function hostNext() {
    if (N.phase === 'final') { N.phase = 'lobby'; N.H = null; hostBroadcastLobby(); return; }
    if (N.phase === 'result') hostNextRound();
  }

  /* ---------- 玩家端（含房主自己） ---------- */
  const C = { round: 0, settings: null, mode: 'party', players: [], done: new Set(), alive: null, hp: {}, totals: {} };
  const pname = id => (C.players.find(p => p.id === id) || N.players.find(p => p.id === id) || { name: '已離開' }).name;
  const pcolor = id => (C.players.find(p => p.id === id) || N.players.find(p => p.id === id) || { color: '#999' }).color;

  function strip() {
    stripRender();
    if (!N.isHost) return;
    document.querySelectorAll('#playerStrip .pchip').forEach((el, i) => {
      const p = C.players[i]; if (!p || p.id === N.myId) return;
      el.classList.add('kickable'); el.title = '點一下可移出房間';
      el.onclick = () => confirmKick(p.id);
    });
  }
  function stripRender() {
    UI.renderPlayerStrip(C.players.map(p => ({ name: p.name, color: p.color, done: C.done.has(p.id),
      hp: C.mode === 'duel' ? C.hp[p.id] : null, dead: C.mode === 'duel' && C.alive && !C.alive.includes(p.id) })));
  }

  function clientHandle(m) {
    if (!N.isHost && m.now) { // 依房主時間戳估計時鐘差（取延遲最小的樣本）
      N.hostFb = !!m.fb;
      const smp = m.now - Date.now();
      if (estOffset == null || smp > estOffset || estOffset - smp > 5000) estOffset = smp;
    }
    switch (m.t) {
      case 'lobby':
        N.players = m.players; N.settings = m.settings; N.mode = m.mode;
        if (!N.isHost && $('#lobbyRoom').classList.contains('hidden')) enterRoomUI();
        if (N.phase !== 'lobby' && !N.isHost) { N.phase = 'lobby'; UI.endRoundUI(); loading(false); show('lobby'); }
        if (N.isHost && !$('#lobby').classList.contains('active') && N.phase === 'lobby') { UI.endRoundUI(); show('lobby'); }
        renderLobby();
        break;
      case 'err': toast(m.msg, 4000); if (!N.isHost && $('#lobbyRoom').classList.contains('hidden')) { $('#joinStatus').textContent = m.msg; } break;
      case 'start':
        if (!N.isHost) N.phase = 'game';
        C.settings = m.settings; C.mode = m.mode; C.players = m.players; C.round = 0;
        C.hp = {}; C.totals = {}; m.players.forEach(p => { C.hp[p.id] = START_HP; C.totals[p.id] = 0; }); C.alive = m.players.map(p => p.id);
        show('game'); loading('遊戲即將開始…');
        break;
      case 'players': C.players = m.players; strip(); break;
      case 'loading': UI.endRoundUI(); show('game'); loading('房主正在尋找下一個地點…'); break;
      case 'round': {
        if (!C.settings) { sendHost({ t: 'join', name: N.myName }); break; }
        C.round = m.i; C.done = new Set(); C.alive = m.alive; C.hp = m.hp; C.totals = m.totals;
        const s = C.settings, iAlive = C.mode !== 'duel' || m.alive.includes(N.myId);
        const me = C.players.find(p => p.id === N.myId) || {};
        const startLocal = m.startAt ? toLocal(m.startAt) : Date.now();
        let dl = m.deadline ? toLocal(m.deadline) : 0;
        if (m.hurryUntil) { const hu = toLocal(m.hurryUntil); dl = dl ? Math.min(dl, hu) : hu; }
        UI.startRound({
          loc: m.loc, time: m.startAt ? 0 : (m.ms || 0) / 1000, startAt: startLocal, deadline: dl, move: s.move, counties: s.counties, guessMode: 'point', color: me.color, multi: true,
          hud: C.mode === 'duel'
            ? { map: TW.regionName(s.counties), round: `${m.i}・×${m.mult}`, roundLabel: '回合・倍率', score: TW.fmtNum(m.hp[N.myId] || 0), scoreLabel: '血量' }
            : { map: TW.regionName(s.counties), round: `${m.i} / ${s.rounds}`, score: TW.fmtNum(m.totals[N.myId] || 0) },
          onGuess: g => { sendHost({ t: 'guess', i: m.i, lat: g ? g.lat : null, lng: g ? g.lng : null }); UI.showWait('已送出！等待其他玩家…'); }
        }).then(() => {
          strip();
          if (!iAlive) UI.showWait('你已被淘汰，觀戰中…');
          else if (C.lockOnLoad) UI.lockGuess('已送出！等待其他玩家…');
          C.lockOnLoad = false;
        });
        break;
      }
      case 'guessed': C.done.add(m.pid); strip(); break;
      case 'kicked': { // 不封鎖：被誤踢可以馬上重新加入
        const code = N.code, name = N.myName;
        leave();
        $('#inviteCode').textContent = code; $('#inviteName').value = name || '';
        $('#inviteModal .invite-card h3').textContent = '你被房主移出房間了';
        $('#inviteJoin').textContent = '重新加入';
        $('#inviteStatus').textContent = '如果是誤按，可以直接重新加入。';
        $('#inviteModal').classList.remove('hidden');
        $('#inviteJoin').onclick = () => {
          const n = $('#inviteName').value.trim().slice(0, 12); if (!n) return;
          localStorage.setItem('twgeo_name', n); $('#inviteModal').classList.add('hidden');
          openLobby('party'); $('#inName').value = n; $('#inCode').value = code; joinRoom(n, code);
        };
        $('#inviteCancel').onclick = () => $('#inviteModal').classList.add('hidden');
        break;
      }
      case 'sync': {
        [m.lobby, m.start, m.round, m.result].forEach(x => { if (x) delete x.now; }); // 內含舊訊息的時間戳，不可拿來校時
        const inGame = $('#game').classList.contains('active') || $('#result').classList.contains('active');
        if (!m.start) { clientHandle(m.lobby); break; }
        N.players = m.lobby.players; N.settings = m.lobby.settings; N.mode = m.lobby.mode;
        if ($('#lobbyRoom').classList.contains('hidden')) enterRoomUI();
        // 已經在同一回合的畫面就不重來，只更新狀態
        if (m.round && inGame && C.round === m.round.i && $('#game').classList.contains('active')) {
          (m.guessed || []).forEach(id => C.done.add(id)); C.players = m.start.players; strip(); break;
        }
        if (m.result && inGame && C.round === m.result.i && $('#result').classList.contains('active')) break;
        clientHandle(m.start);
        if (m.round) {
          C.lockOnLoad = (m.guessed || []).includes(N.myId);
          clientHandle(m.round);
          (m.guessed || []).forEach(id => C.done.add(id));
        } else if (m.result) { C.round = m.result.i; clientHandle(m.result); }
        else if (m.phase === 'loading' || m.phase === 'starting') loading('房主正在尋找下一個地點…');
        break;
      }
      case 'hurry': if (m.by !== N.myId) UI.setHurryUntil(m.until ? toLocal(m.until) : Date.now() + (m.ms || 15000)); break;
      case 'result': C.round = m.i; N.phase = m.final ? 'final' : 'result'; if (N.isHost) N.phase = m.final ? 'final' : 'result'; showMultiResult(m); break;
    }
  }

  function showMultiResult(m) {
    UI.endRoundUI(); loading(false);
    C.players = m.players.length ? m.players : C.players; C.hp = m.hp; C.totals = m.totals;
    const ids = Object.keys(m.guesses);
    const entries = id => ({ name: pname(id), color: pcolor(id), lat: m.guesses[id].lat, lng: m.guesses[id].lng });
    if (m.final && m.hist && C.mode === 'party') UI.drawResult(m.hist.map(h => ({ loc: h.loc, entries: Object.keys(h.guesses).map(id => ({ name: pname(id), color: pcolor(id), lat: h.guesses[id].lat, lng: h.guesses[id].lng })) })));
    else UI.drawResult([{ loc: m.loc, entries: ids.map(entries) }]);

    const allIds = [...new Set([...C.players.map(p => p.id), ...ids])];
    let rows, head;
    if (C.mode === 'party') {
      const order = allIds.filter(id => m.totals[id] != null).sort((a, b) => m.totals[b] - m.totals[a]);
      rows = order.map((id, i) => { const g = m.guesses[id];
        return `<div class="rank-row ${id === N.myId ? 'me' : ''}"><span>${i + 1}</span><span class="n"><span class="dot" style="background:${pcolor(id)}"></span>${esc(pname(id))}</span>
          <span class="t">${m.final ? '' : g ? (g.d != null ? TW.fmtDist(g.d) : '沒猜') : ''}${m.final ? '' : '・+' + TW.fmtNum(g ? g.score : 0)}</span><span class="s">${TW.fmtNum(m.totals[id])}</span></div>`; });
      head = m.final ? `<div class="r-score win">${IC.ic('trophy')}${esc(pname(order[0]))}</div><div class="r-text">派對結束・${m.rounds} 回合總分</div>`
        : `<div class="r-text">第 ${m.i} / ${m.rounds} 回合・正確答案：<b>${esc(m.loc.county)} ${esc(m.loc.town)}</b></div>`;
    } else {
      const order = allIds.filter(id => m.hp[id] != null).sort((a, b) => (m.hp[b] - m.hp[a]) || ((m.guesses[b] || {}).score || 0) - ((m.guesses[a] || {}).score || 0));
      rows = order.map((id, i) => { const g = m.guesses[id], dmg = m.damage[id];
        return `<div class="rank-row ${id === N.myId ? 'me' : ''}"><span>${i + 1}</span><span class="n"><span class="dot" style="background:${pcolor(id)}"></span>${esc(pname(id))}${m.hp[id] <= 0 ? IC.ic('skull', 'dead-ic') : ''}</span>
          <span class="t">${g ? (g.d != null ? TW.fmtDist(g.d) : '沒猜') + '・' + TW.fmtNum(g.score) + ' 分' : '淘汰'}${dmg ? ` <span class="no dmg">-${TW.fmtNum(dmg)}</span>` : ''}</span>
          <span class="s">${IC.ic('heart', 'hp')}${TW.fmtNum(m.hp[id])}</span></div>`; });
      head = m.final ? `<div class="r-score win">${IC.ic('trophy')}${esc(pname(m.winner))} 獲勝</div><div class="r-text">對決結束・共 ${m.i} 回合</div>`
        : `<div class="r-text">第 ${m.i} 回合・傷害倍率 ×${m.mult}・正確答案：<b>${esc(m.loc.county)} ${esc(m.loc.town)}</b></div>`;
    }
    const myG = m.guesses[N.myId];
    const mine = !m.final && myG ? `<div class="r-score"><span data-count="${myG.score}">0</span> <small>分</small></div><div class="r-bar"><i data-w="${myG.score / 50}%"></i></div>` : '';
    UI.setPanel(`${head}${mine}<div class="rank">${rows.join('')}</div>
      <div class="r-actions">${N.isHost ? `<button class="btn primary big" id="rNext">${m.final ? '回大廳' : '下一回合'}</button>` : `<span class="hint">等待房主${m.final ? '回大廳' : '開始下一回合'}…</span>`}</div>`);
    if (N.isHost) $('#rNext').onclick = () => sendHost({ t: 'next' });
    if (m.final) setTimeout(() => FX.confetti(120), 900);
  }

  // 手機從背景回來：補連線、跟房主重新報到
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !N.mq) return;
    Mesh.clients.forEach(c => { if (!c.connected) { try { c.reconnect(); } catch (e) {} } });
    if (N.isHost) { if (N.phase === 'lobby') hostBroadcastLobby(); }
    else sendHost({ t: 'join', name: N.myName });
  });
  // 重新整理後自動回到原本的房間
  (function tryResume() {
    const s = loadSession(); if (!s) return;
    // 用邀請連結開了別的房間，就不要自動回到舊房間
    const linkRoom = (new URLSearchParams(location.search).get('room') || '').toUpperCase();
    if (linkRoom && linkRoom !== s.code) return;
    N.resuming = true;
    openLobby(s.mode || 'party');
    loading('重新連回房間 ' + s.code + '…');
    if (s.host) createRoom(s.name, s); else joinRoom(s.name, s.code, s);
  })();

  // 打開邀請連結：直接跳出「加入房間」視窗，輸入暱稱就能進
  (function inviteLink() {
    const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (code.length !== 4 || N.resuming) return;
    const modal = $('#inviteModal'), inp = $('#inviteName');
    $('#inviteCode').textContent = code;
    inp.value = localStorage.getItem('twgeo_name') || '';
    modal.classList.remove('hidden');
    setTimeout(() => (inp.value ? $('#inviteJoin') : inp).focus(), 350);
    const go = () => {
      const n = inp.value.trim().slice(0, 12);
      if (!n) { $('#inviteStatus').textContent = '請先輸入暱稱'; inp.focus(); return; }
      localStorage.setItem('twgeo_name', n);
      modal.classList.add('hidden');
      openLobby('party');
      $('#inName').value = n; $('#inCode').value = code;
      joinRoom(n, code);
    };
    $('#inviteJoin').onclick = go;
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    $('#inviteCancel').onclick = () => { modal.classList.add('hidden'); history.replaceState(null, '', location.pathname); };
  })();
})();

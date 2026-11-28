/* 多人連線：PeerJS（免費 WebRTC P2P），房主負責出題與計分 */
(function () {
  'use strict';
  const { $, esc, show, toast, loading } = UI;
  const PREFIX = 'twgeo-v1-';
  const COLORS = ['#ffd43b', '#4dabf7', '#ff6b6b', '#51cf66', '#cc5de8', '#ff922b', '#20c997', '#f06595'];
  const START_HP = 6000;

  const N = {
    peer: null, isHost: false, myId: null, hostConn: null, conns: {}, players: [], settings: null, mode: 'party',
    phase: 'none', settingsUI: null, lastLobbyMsg: null,
    // 房主專用
    H: null
  };
  const NET = window.NET = {
    active: () => !!N.peer,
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
  function newPeer(id) {
    // 使用 PeerJS 免費公用信令伺服器；連線建立後資料是玩家之間直接傳
    return new Peer(id, { debug: 1, config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:global.stun.twilio.com:3478' }] } });
  }

  function createRoom(name, tries = 0) {
    $('#joinStatus').textContent = '建立房間中…';
    const code = genCode();
    const peer = newPeer(PREFIX + code);
    peer.on('open', id => {
      N.peer = peer; N.isHost = true; N.myId = id; N.code = code;
      N.players = [{ id, name, color: COLORS[0] }];
      N.settings = N.settings || UI.defaultSettings();
      N.phase = 'lobby';
      enterRoomUI(); hostBroadcastLobby();
    });
    peer.on('connection', conn => {
      conn.on('data', d => hostHandle(conn.peer, d, conn));
      conn.on('close', () => hostLeft(conn.peer));
      conn.on('error', () => hostLeft(conn.peer));
    });
    peer.on('error', e => {
      if (e.type === 'unavailable-id' && tries < 5) { peer.destroy(); return createRoom(name, tries + 1); }
      $('#joinStatus').textContent = '連線失敗：' + (e.type || e.message);
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) {} });
  }

  function joinRoom(name, code) {
    $('#joinStatus').textContent = '連線中…';
    const peer = newPeer();
    let opened = false;
    peer.on('open', id => {
      N.peer = peer; N.isHost = false; N.myId = id; N.code = code;
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      N.hostConn = conn;
      conn.on('open', () => { opened = true; conn.send({ t: 'join', name }); });
      conn.on('data', d => clientHandle(d));
      conn.on('close', () => { if (N.peer) { toast('與房主的連線中斷'); leave(); } });
      setTimeout(() => { if (!opened) { $('#joinStatus').textContent = '找不到這個房間，請確認房間碼'; peer.destroy(); N.peer = null; } }, 9000);
    });
    peer.on('error', e => {
      if (e.type === 'peer-unavailable') { $('#joinStatus').textContent = '找不到這個房間，請確認房間碼'; peer.destroy(); N.peer = null; return; }
      $('#joinStatus').textContent = '連線失敗：' + (e.type || e.message);
    });
  }

  function leave() {
    try { N.peer && N.peer.destroy(); } catch (e) {}
    if (N.H) clearTimers();
    Object.assign(N, { peer: null, isHost: false, hostConn: null, conns: {}, players: [], phase: 'none', H: null });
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
    $('#playerList').innerHTML = N.players.map((p, i) => `<li><span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.id === N.myId ? '（你）' : ''}${i === 0 ? '<span class="crown">' + IC.ic('crown') + '房主</span>' : ''}</li>`).join('');
    if (N.settingsUI) { N.settingsUI.setKind(N.mode); N.settingsUI.update(N.settings); }
    const need = N.mode === 'duel' ? 2 : 1;
    $('#btnStartMulti').disabled = N.players.length < need;
    $('#lobbyHint').textContent = N.isHost ? (N.players.length < need ? '對決需要至少 2 位玩家，把房間碼傳給朋友吧！' : '把房間碼傳給朋友，人到齊就可以開始。')
      : '等待房主開始遊戲…';
  }

  /* ---------- 傳訊 ---------- */
  function sendHost(msg) { if (N.isHost) hostHandle(N.myId, msg); else N.hostConn && N.hostConn.open && N.hostConn.send(msg); }
  function broadcast(msg) {
    for (const c of Object.values(N.conns)) if (c.open) c.send(msg);
    clientHandle(msg);
  }
  function hostBroadcastLobby() { broadcast({ t: 'lobby', players: N.players, settings: N.settings, mode: N.mode }); }

  /* ---------- 房主邏輯 ---------- */
  function hostHandle(pid, m, conn) {
    if (m.t === 'join') {
      if (N.players.length >= 8) { conn && conn.send({ t: 'err', msg: '房間已滿' }); return; }
      if (N.phase !== 'lobby') { conn && conn.send({ t: 'err', msg: '遊戲已經開始，請等下一場' }); setTimeout(() => conn && conn.close(), 500); return; }
      N.conns[pid] = conn;
      const used = N.players.map(p => p.color);
      N.players.push({ id: pid, name: String(m.name).slice(0, 12), color: COLORS.find(c => !used.includes(c)) || COLORS[N.players.length % 8] });
      hostBroadcastLobby(); toast(m.name + ' 加入了房間');
    } else if (m.t === 'guess') hostGuess(pid, m);
    else if (m.t === 'next' && pid === N.myId) hostNext();
  }
  function hostLeft(pid) {
    const p = N.players.find(p => p.id === pid); if (!p) return;
    N.players = N.players.filter(p => p.id !== pid); delete N.conns[pid];
    toast(p.name + ' 離開了');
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
    broadcast({ t: 'loading' });
    let loc;
    try { loc = (H.next && await H.next) || await TW.findLocation(s.counties, { used: H.used }); }
    catch (e) { toast(e.message); broadcast({ t: 'err', msg: '房主找不到地點：' + e.message }); N.phase = 'lobby'; hostBroadcastLobby(); return; }
    H.next = TW.findLocation(s.counties, { used: H.used }).catch(() => null);
    H.loc = loc; H.guesses = {}; H.hurried = false; N.phase = 'round';
    const ms = (s.time || 0) * 1000;
    broadcast({ t: 'round', i: H.round, loc, ms, mult: N.mode === 'duel' ? mult(H.round) : 1, totals: H.totals, hp: H.hp, alive: [...H.alive] });
    clearTimers();
    if (ms) H.timer = setTimeout(hostEndRound, ms + 2500);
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
      broadcast({ t: 'hurry', ms: 15000, by: pid });
      clearTimeout(H.hurry); H.hurry = setTimeout(hostEndRound, 17500);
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
    UI.renderPlayerStrip(C.players.map(p => ({ name: p.name, color: p.color, done: C.done.has(p.id),
      hp: C.mode === 'duel' ? C.hp[p.id] : null, dead: C.mode === 'duel' && C.alive && !C.alive.includes(p.id) })));
  }

  function clientHandle(m) {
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
        C.round = m.i; C.done = new Set(); C.alive = m.alive; C.hp = m.hp; C.totals = m.totals;
        const s = C.settings, iAlive = C.mode !== 'duel' || m.alive.includes(N.myId);
        const me = C.players.find(p => p.id === N.myId) || {};
        UI.startRound({
          loc: m.loc, time: m.ms / 1000, move: s.move, counties: s.counties, guessMode: 'point', color: me.color, multi: true,
          hud: C.mode === 'duel'
            ? { map: TW.regionName(s.counties), round: `${m.i}・×${m.mult}`, roundLabel: '回合・倍率', score: TW.fmtNum(m.hp[N.myId] || 0), scoreLabel: '血量' }
            : { map: TW.regionName(s.counties), round: `${m.i} / ${s.rounds}`, score: TW.fmtNum(m.totals[N.myId] || 0) },
          onGuess: g => { sendHost({ t: 'guess', i: m.i, lat: g ? g.lat : null, lng: g ? g.lng : null }); UI.showWait('已送出！等待其他玩家…'); }
        }).then(() => { strip(); if (!iAlive) { UI.showWait('你已被淘汰，觀戰中…'); } });
        break;
      }
      case 'guessed': C.done.add(m.pid); strip(); break;
      case 'hurry': if (m.by !== N.myId) UI.setHurry(m.ms); break;
      case 'result': N.phase = m.final ? 'final' : 'result'; if (N.isHost) N.phase = m.final ? 'final' : 'result'; showMultiResult(m); break;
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
          <span class="t">${g ? (g.d != null ? TW.fmtDist(g.d) : '沒猜') + '・' + TW.fmtNum(g.score) + ' 分' : '淘汰'}${dmg ? ` <span class="no">-${TW.fmtNum(dmg)}</span>` : ''}</span>
          <span class="s">${IC.ic('heart', 'hp')}${TW.fmtNum(m.hp[id])}</span></div>`; });
      head = m.final ? `<div class="r-score win">${IC.ic('trophy')}${esc(pname(m.winner))} 獲勝</div><div class="r-text">對決結束・共 ${m.i} 回合</div>`
        : `<div class="r-text">第 ${m.i} 回合・傷害倍率 ×${m.mult}・正確答案：<b>${esc(m.loc.county)} ${esc(m.loc.town)}</b></div>`;
    }
    const myG = m.guesses[N.myId];
    const mine = !m.final && myG ? `<div class="r-score">${TW.fmtNum(myG.score)} <small>分</small></div><div class="r-bar"><i data-w="${myG.score / 50}%"></i></div>` : '';
    UI.setPanel(`${head}${mine}<div class="rank">${rows.join('')}</div>
      <div class="r-actions">${N.isHost ? `<button class="btn primary big" id="rNext">${m.final ? '回大廳' : '下一回合'}</button>` : `<span class="hint">等待房主${m.final ? '回大廳' : '開始下一回合'}…</span>`}</div>`);
    if (N.isHost) $('#rNext').onclick = () => sendHost({ t: 'next' });
  }
})();

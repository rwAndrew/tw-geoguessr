/* 介面、單人遊戲流程 */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // 地圖底圖：Google 地圖（繁中標示）；載不出來時自動退回 OpenStreetMap
  const GTILE = 'https://{s}.google.com/vt/lyrs=m&hl=zh-TW&gl=TW&x={x}&y={y}&z={z}';
  const OTILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  function addBase(map, maxZoom) {
    const g = L.tileLayer(GTILE, { subdomains: ['mt0', 'mt1', 'mt2', 'mt3'], maxZoom, attribution: '地圖 &copy; Google' }).addTo(map);
    let ok = 0, bad = 0;
    g.on('tileload', () => { ok++; });
    g.on('tileerror', () => {
      if (++bad >= 6 && ok === 0 && map.hasLayer(g)) {
        map.removeLayer(g);
        L.tileLayer(OTILE, { maxZoom: Math.min(maxZoom, 19), attribution: '&copy; OpenStreetMap' }).addTo(map);
      }
    });
    return g;
  }

  /* ---------- 基本 ---------- */
  function show(id) {
    $$('.screen').forEach(s => s.classList.toggle('active', s.id === id));
    setTimeout(() => {
      if (id === 'game') { G.map && G.map.invalidateSize(); }
      if (id === 'result' && R.map) R.map.invalidateSize();
      $$('.preview-map').forEach(el => el._map && el._map.invalidateSize());
    }, 30);
  }
  let toastT;
  function toast(msg, ms = 2600) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), ms); }
  function loading(text) { $('#loading').classList.toggle('hidden', !text); if (text) $('#loadingText').textContent = text; }

  /* ---------- 設定元件（單人與大廳共用） ---------- */
  const defaultSettings = () => ({ counties: [...TW.ORDER], move: 'move', time: 0, rounds: 5 });
  const MOVE_DESC = { move: '可以在街景中前後移動、轉視角、縮放。', nmpz: 'NMPZ：不能移動、不能轉視角、不能縮放，只能看眼前這一張，最硬核。' };

  function mountSettings(el, s, { editable = true, kind = 'classic', onChange = () => {} } = {}) {
    el.innerHTML = `
    <div class="settings ${editable ? '' : 'ro'}">
      <div class="card">
        <div class="set-block"><span class="set-label">地圖範圍</span>
          <div class="chips" data-k="region">${Object.entries(TW.REGIONS).map(([k, r]) => `<button class="chip" data-v="${k}">${r.name}</button>`).join('')}<button class="chip" data-clear>清空自選</button></div>
        </div>
        <div class="set-block"><div class="preview-map"></div></div>
        <div class="set-block"><span class="set-label">自選縣市（可複選，也可直接點地圖）</span>
          <div class="county-grid">${TW.ORDER.map(n => `<button class="county-btn" data-c="${n}">${/^(新竹|嘉義)/.test(n) ? n : n.replace(/[縣市]$/, '')}</button>`).join('')}</div>
          <div class="sel-count"></div>
        </div>
      </div>
      <div class="card">
        <div class="set-block"><span class="set-label">移動規則</span>
          <div class="seg" data-k="move"><button data-v="move">可移動</button><button data-v="nmpz">NMPZ（不動）</button></div>
          <div class="desc" data-desc="move"></div>
        </div>
        <div class="set-block"><span class="set-label">每回合時間</span>
          <div class="seg" data-k="time"><button data-v="0">不限</button><button data-v="30">30 秒</button><button data-v="60">1 分</button><button data-v="120">2 分</button><button data-v="180">3 分</button></div>
        </div>
        <div class="set-block" data-only="rounds"><span class="set-label">回合數</span>
          <div class="seg" data-k="rounds"><button data-v="3">3</button><button data-v="5">5</button><button data-v="10">10</button></div>
        </div>
        <div class="set-block desc" data-kinddesc></div>
      </div>
    </div>`;
    const pm = el.querySelector('.preview-map');
    const map = L.map(pm, { zoomControl: false, attributionControl: false, scrollWheelZoom: false, doubleClickZoom: false }).setView([23.7, 120.9], 7);
    pm._map = map;
    addBase(map, 12);
    const layer = L.geoJSON(TW.countyGeo(), {
      style: f => sty(f.properties.name),
      onEachFeature: (f, l) => {
        l.bindTooltip(f.properties.name, { sticky: true });
        l.on('click', () => { if (editable) toggleCounty(f.properties.name); });
      }
    }).addTo(map);
    function sty(n) { const on = s.counties.includes(n); return { color: on ? '#ffd43b' : '#5f3dc4', weight: on ? 2 : 1, fillColor: on ? '#ffd43b' : '#2a1b6e', fillOpacity: on ? .45 : .12 }; }
    function toggleCounty(n) {
      const i = s.counties.indexOf(n);
      if (i >= 0) s.counties.splice(i, 1); else s.counties.push(n);
      s.counties.sort((a, b) => TW.ORDER.indexOf(a) - TW.ORDER.indexOf(b));
      update(); onChange(s);
    }
    function update(ns) {
      if (ns) Object.assign(s, ns);
      if (s.move !== 'nmpz') s.move = 'move';
      const rk = Object.entries(TW.REGIONS).find(([, r]) => [...r.c].sort().join() === [...s.counties].sort().join());
      el.querySelectorAll('[data-k=region] .chip').forEach(b => b.classList.toggle('on', !!rk && rk[0] === b.dataset.v));
      el.querySelectorAll('.county-btn').forEach(b => b.classList.toggle('on', s.counties.includes(b.dataset.c)));
      el.querySelectorAll('.seg[data-k]').forEach(g => g.querySelectorAll('button').forEach(b => b.classList.toggle('on', String(s[g.dataset.k]) === b.dataset.v)));
      el.querySelector('[data-desc=move]').textContent = MOVE_DESC[s.move];
      el.querySelector('.sel-count').textContent = s.counties.length ? `已選 ${s.counties.length} 個縣市：${TW.regionName(s.counties)}` : '尚未選擇縣市，請點選下方縣市或地圖';
      el.querySelector('[data-only=rounds]').classList.toggle('hidden', kind === 'streak' || kind === 'duel');
      el.querySelector('[data-kinddesc]').textContent = kind === 'streak'
        ? (s.counties.length === 1 ? `只選了 ${s.counties[0]} → 鄉鎮市區連勝：猜出所在的鄉鎮區。` : '縣市連勝：在地圖上點選你認為的縣市，猜錯就結束。')
        : kind === 'duel' ? '對決：每人 6,000 血，每回合分數最高者不扣血，其他人扣「與最高分的差距 × 倍率」。有人先猜後，其他人剩 15 秒。'
        : kind === 'party' ? '派對：所有人同時猜同一個地點，依總分排名。' : '';
      layer.setStyle(f => sty(f.properties.name));
    }
    if (editable) {
      el.querySelectorAll('[data-k=region] .chip[data-v]').forEach(b => b.onclick = () => { s.counties = [...TW.REGIONS[b.dataset.v].c]; update(); onChange(s); });
      el.querySelector('[data-clear]').onclick = () => { s.counties.length = 0; update(); onChange(s); toast('點選縣市來加入'); };
      el.querySelectorAll('.county-btn').forEach(b => b.onclick = () => toggleCounty(b.dataset.c));
      el.querySelectorAll('.seg[data-k]').forEach(g => g.querySelectorAll('button').forEach(b => b.onclick = () => {
        s[g.dataset.k] = g.dataset.k === 'move' ? b.dataset.v : Number(b.dataset.v); update(); onChange(s);
      }));
    }
    update();
    setTimeout(() => map.invalidateSize(), 50);
    return { update, setKind(k) { kind = k; update(); } };
  }

  /* ---------- 遊戲畫面 ---------- */
  const G = { map: null, marker: null, layer: null, opts: null, guess: null,
    submitted: false, deadline: 0, timerInt: null, startId: null, size: Number(localStorage.getItem('twgeo_mapsize') || 1), pinned: false };

  // Google 街景（免 API key 的嵌入）
  function loadPano(loc) {
    return new Promise(res => {
      const f = $('#panoFrame');
      let done = false; const fin = () => { if (!done) { done = true; setTimeout(res, 350); } };
      f.onload = fin; setTimeout(fin, 6000);
      f.src = TW.svUrl(loc);
    });
  }
  function applyMove(rule) {
    $('#nmpzShield').classList.toggle('hidden', rule !== 'nmpz');
    $('#btnReturn').classList.toggle('hidden', rule === 'nmpz');
  }
  function ensureGuessMap() {
    if (G.map) return;
    G.map = L.map('guessMap', { zoomControl: false, attributionControl: true, worldCopyJump: false }).setView([23.7, 120.9], 7);
    addBase(G.map, 20);
    G.map.on('click', e => {
      if (G.submitted || !G.opts) return;
      if (G.opts.guessMode === 'point') placeGuess(e.latlng.lat, e.latlng.lng);
      else { // 縣市/鄉鎮模式：點到海上時取最近的
        const lat = e.latlng.lat, lng = e.latlng.lng;
        if (G.opts.guessMode === 'county') selectArea(lat, lng, TW.countyAtOrNear(lat, lng, G.opts.counties));
        else selectArea(lat, lng, TW.townAtOrNear(lat, lng, G.opts.county));
      }
    });
    const wrap = $('#mapWrap'), el = $('#guessMap');
    // 使用者自己拖曳/縮放過就不再自動對準
    G.map.on('dragstart', () => { G.userMoved = true; });
    el.addEventListener('wheel', () => { G.userMoved = true; }, { passive: true });
    el.addEventListener('touchstart', e => { if (e.touches.length > 1) G.userMoved = true; }, { passive: true });
    wrap.addEventListener('transitionend', () => { G.map.invalidateSize(); refit(); });
    wrap.addEventListener('mouseenter', () => setTimeout(() => { G.map.invalidateSize(); refit(); }, 220));
    setSize(G.size);
  }
  // 地圖大小改變（手機打開、桌機滑入放大）時，若還沒放標記也沒自己移動，重新對準出題範圍
  function refit() {
    if (!G.map || !G.fitB || G.guess || G.userMoved) return;
    const sz = G.map.getSize(); if (sz.x < 50 || sz.y < 50) return;
    G.map.fitBounds(G.fitB, { padding: [16, 16], animate: false });
  }
  function setSize(n) {
    G.size = Math.max(0, Math.min(3, n)); localStorage.setItem('twgeo_mapsize', G.size);
    const w = $('#mapWrap'); w.classList.remove('s0', 's1', 's2', 's3'); w.classList.add('s' + G.size);
    setTimeout(() => G.map && G.map.invalidateSize(), 220);
  }
  const pinIcon = (color, label) => L.divIcon({ className: 'mk-drop', iconSize: [22, 22], iconAnchor: [11, 26],
    html: `<div class="pin-wrap" style="--c:${color}"><div class="pin"></div>${label ? `<div class="pin-label">${esc(label)}</div>` : ''}</div>` });
  const flagIcon = n => L.divIcon({ className: 'mk-flag', iconSize: [34, 40], iconAnchor: [8, 37], html: IC.flag(n) });

  function placeGuess(lat, lng) {
    G.guess = { lat, lng };
    if (!G.marker) G.marker = L.marker([lat, lng], { icon: pinIcon(G.opts.color || '#ffd43b') }).addTo(G.map);
    else G.marker.setLatLng([lat, lng]);
    const el = G.marker.getElement();
    if (el) { el.classList.remove('mk-drop'); void el.offsetWidth; el.classList.add('mk-drop'); }
    const b = $('#btnGuess'); b.disabled = false; b.textContent = '猜！'; b.classList.add('ready');
  }
  function selectArea(lat, lng, name) {
    if (!name) return;
    G.guess = { lat, lng, county: G.opts.guessMode === 'county' ? name : G.opts.county, town: G.opts.guessMode === 'town' ? name : null };
    G.layer && G.layer.setStyle(f => areaStyle(f.properties.name === name));
    const b = $('#btnGuess'); b.disabled = false; b.textContent = '猜：' + name; b.classList.add('ready');
  }
  const areaStyle = on => ({ color: on ? '#ffd43b' : '#5f3dc4', weight: on ? 3 : 1.2, fillColor: on ? '#ffd43b' : '#5f3dc4', fillOpacity: on ? .45 : .08 });

  /**
   * 開始一回合
   * opts: { loc, hud:{map,round,roundLabel,score,scoreLabel}, time, move, guessMode:'point'|'county'|'town',
   *         counties, county, color, onGuess(guess|null), onLoadError(err) }
   */
  /* 多人同步開場：倒數到約定時間，所有人同時揭曉街景 */
  const CD = {
    timer: null,
    start(title, sub, at) {
      const el = $('#countdown'), num = $('.cd-num', el);
      $('.cd-title', el).textContent = title; $('.cd-sub', el).textContent = sub || '';
      el.classList.remove('hidden', 'out');
      let last = null; clearInterval(this.timer);
      const tick = () => {
        const left = at - Date.now();
        const txt = left > 0 ? String(Math.min(9, Math.ceil(left / 1000))) : (G.panoReady ? '開始' : '載入中');
        if (txt !== last) { last = txt; num.textContent = txt; num.classList.toggle('word', left <= 0); num.classList.remove('tick'); void num.offsetWidth; num.classList.add('tick'); }
      };
      tick(); this.timer = setInterval(tick, 80);
    },
    async finish(at) {
      while (Date.now() < at) await new Promise(r => setTimeout(r, Math.min(80, at - Date.now())));
      clearInterval(this.timer);
      const el = $('#countdown'), num = $('.cd-num', el);
      num.textContent = '開始'; num.classList.add('word');
      el.classList.add('out'); await FX.wait(380);
      el.classList.add('hidden'); el.classList.remove('out');
    },
    stop() { clearInterval(this.timer); $('#countdown').classList.add('hidden'); }
  };

  /**
   * 開始一回合
   * opts: { loc, hud:{map,round,roundLabel,score,scoreLabel}, time, startAt?, deadline?, move, guessMode:'point'|'county'|'town',
   *         counties, county, color, onGuess(guess|null), onSkip? }
   *  startAt/deadline 為本機時間戳（多人同步用）
   */
  async function startRound(opts) {
    G.opts = opts; G.guess = null; G.submitted = false; G.startId = opts.loc.id; G.userMoved = false; G.panoReady = false;
    if (!opts.multi) renderPlayerStrip([]);
    stopTimer(); $('#waitMsg').classList.add('hidden'); setMobileMap(false);
    show('game');
    const h = opts.hud;
    const sync = opts.startAt && opts.startAt > Date.now() + 400;
    if (sync) { loading(false); CD.start(`${h.roundLabel || '回合'} ${h.round}`, h.map, opts.startAt); }
    else loading('載入街景…');
    ensureGuessMap();
    applyMove(opts.move);
    $('#btnSkip').classList.toggle('hidden', !opts.onSkip);
    // HUD 與地圖先準備好，揭曉時就能直接玩
    $('#hudMap').textContent = h.map; $('#hudRoundLabel').textContent = h.roundLabel || '回合';
    $('#hudRound').textContent = h.round; $('#hudScoreLabel').textContent = h.scoreLabel || '分數'; $('#hudScore').textContent = h.score;
    if (G.marker) { G.marker.remove(); G.marker = null; }
    if (G.layer) { G.layer.remove(); G.layer = null; }
    const b = $('#btnGuess'); b.disabled = true; b.classList.remove('ready');
    b.textContent = opts.guessMode === 'point' ? '在地圖上放置標記' : opts.guessMode === 'county' ? '在地圖上點選縣市' : '在地圖上點選鄉鎮市區';
    if (opts.guessMode === 'county') G.layer = L.geoJSON(TW.countyGeo(opts.counties), { style: () => areaStyle(false), interactive: false }).addTo(G.map);
    if (opts.guessMode === 'town') G.layer = L.geoJSON(TW.townGeo(opts.county), { style: () => areaStyle(false), interactive: false }).addTo(G.map);
    G.fitB = TW.focusBounds(opts.guessMode === 'town' ? [opts.county] : opts.counties);
    G.map.invalidateSize(); refit();
    await loadPano(opts.loc);
    G.panoReady = true;
    if (G.opts !== opts) return;
    if (sync) await CD.finish(opts.startAt); else loading(false);
    if (G.opts !== opts) return;
    G.map.invalidateSize(); refit();
    if (opts.deadline) startTimer(opts.deadline);
    else if (opts.time > 0) startTimer(Date.now() + opts.time * 1000);
    else $('#timer').classList.add('hidden');
    if (!sync && !opts.noIntro) FX.roundIntro(`${h.roundLabel || '回合'} ${h.round}`, h.map);
  }
  function submitGuess() {
    if (G.submitted || !G.opts) return;
    G.submitted = true; stopTimer();
    $('#btnGuess').disabled = true; $('#btnGuess').classList.remove('ready');
    G.opts.onGuess(G.guess);
  }
  function startTimer(deadline) {
    G.deadline = deadline; clearInterval(G.timerInt);
    const t = $('#timer'); t.classList.remove('hidden');
    const tick = () => {
      const left = Math.max(0, G.deadline - Date.now()), s = Math.ceil(left / 1000);
      t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      t.classList.toggle('warn', s <= 10);
      if (left <= 0) { stopTimer(false); submitGuess(); }
    };
    tick(); G.timerInt = setInterval(tick, 250);
  }
  function stopTimer(hide = true) { clearInterval(G.timerInt); G.timerInt = null; if (hide) $('#timer').classList.add('hidden'); }
  function setHurryUntil(t) {
    if (G.submitted || !G.opts) return;
    if (!G.timerInt || t < G.deadline) startTimer(t);
    toast('有人已經猜了！剩 ' + Math.max(1, Math.round((t - Date.now()) / 1000)) + ' 秒');
  }
  function setHurry(ms) {
    if (G.submitted || !G.opts) return;
    const d = Date.now() + ms;
    if (!G.timerInt || d < G.deadline) startTimer(d);
    toast('有人已經猜了！剩 ' + Math.round(ms / 1000) + ' 秒');
  }
  function lockGuess(text) { G.submitted = true; stopTimer(); $('#btnGuess').disabled = true; showWait(text); }
  function showWait(text) { const w = $('#waitMsg'); w.textContent = text; w.classList.toggle('hidden', !text); }
  function endRoundUI() { G.opts = null; stopTimer(); showWait(''); CD.stop(); }

  function renderPlayerStrip(list) { // [{name,color,done,hp,dead}]
    const prev = renderPlayerStrip.prev || {}; renderPlayerStrip.prev = {};
    (list || []).forEach(p => { p.justDone = p.done && !prev[p.name]; renderPlayerStrip.prev[p.name] = p.done; });
    $('#playerStrip').innerHTML = (list || []).map(p => `<div class="pchip ${p.done ? 'done' : ''} ${p.justDone ? 'just' : ''} ${p.dead ? 'dead' : ''}">
      <span class="dot" style="background:${p.color}"></span>${esc(p.name)}${p.done ? IC.ic('check', 'ok') : ''}
      ${p.hp != null ? `<span class="hpbar"><i style="width:${Math.max(0, p.hp / 60)}%"></i></span>` : ''}</div>`).join('');
  }

  // 按鈕
  $('#btnGuess').onclick = submitGuess;
  function returnToStart() {
    if (!G.opts || G.opts.move === 'nmpz') return;
    $('#panoFrame').src = TW.svUrl(G.opts.loc);
    const b = $('#btnReturn'); b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin');
    toast('已回到起點', 1200);
  }
  $('#btnReturn').onclick = returnToStart;
  $('#btnRecenter').onclick = e => { e.stopPropagation(); if (G.map && G.fitB) { G.userMoved = false; G.map.flyToBounds(G.fitB, { padding: [16, 16], duration: .6 }); } };
  $('#btnSkip').onclick = () => { if (G.opts && G.opts.onSkip && !G.submitted) { const f = G.opts.onSkip; G.submitted = true; endRoundUI(); f(); } };
  $('#btnPin').onclick = () => { G.pinned = !G.pinned; $('#mapWrap').classList.toggle('pinned', G.pinned); $('#btnPin').classList.toggle('on', G.pinned); setTimeout(() => G.map.invalidateSize(), 220); };
  $$('.map-tools [data-size]').forEach(b => b.onclick = () => setSize(G.size + (b.dataset.size === 'up' ? 1 : -1)));
  function setMobileMap(open) {
    $('#mapWrap').classList.toggle('open', open); $('#game').classList.toggle('map-open', open);
    $('#btnMapMobile').innerHTML = open ? IC.ic('x') + '收起地圖' : IC.ic('target') + '猜位置';
    setTimeout(() => { if (G.map) { G.map.invalidateSize(); if (open) refit(); } }, 60);
  }
  setMobileMap(false);
  $('#btnMapMobile').onclick = () => setMobileMap(!$('#mapWrap').classList.contains('open'));
  document.addEventListener('keydown', e => {
    if (e.code === 'Space' && $('#game').classList.contains('active') && G.guess && !G.submitted && document.activeElement.tagName !== 'INPUT') { e.preventDefault(); submitGuess(); }
    if (e.code === 'KeyR' && $('#game').classList.contains('active') && document.activeElement.tagName !== 'INPUT') returnToStart();
  });
  $('#btnQuit').onclick = () => {
    if (!confirm('確定要離開這場遊戲？')) return;
    endRoundUI(); loading(false);
    if (window.NET && NET.active()) NET.leave(); else show('home');
  };

  /* ---------- 結算地圖 ---------- */
  const R = { map: null, group: null, token: 0 };
  function drawResult(pairs, opts = {}) { // pairs: [{loc, entries:[{name,color,lat,lng}]}]
    show('result');
    if (!R.map) {
      R.map = L.map('resultMap', { zoomControl: true }).setView([23.7, 120.9], 7);
      addBase(R.map, 20);
      R.group = L.featureGroup().addTo(R.map);
    }
    R.group.clearLayers();
    const tok = ++R.token, pts = [];
    if (opts.areas) for (const a of opts.areas) {
      const geo = a.town ? TW.townGeo(a.county) : TW.countyGeo([a.county]);
      if (a.town) geo.features = geo.features.filter(f => f.properties.name === a.town);
      L.geoJSON(geo, { style: { color: a.color, weight: 2, fillColor: a.color, fillOpacity: .3, className: 'area-in' } }).addTo(R.group);
    }
    pairs.forEach(p => { pts.push([p.loc.lat, p.loc.lng]); p.entries.forEach(e => e.lat != null && pts.push([e.lat, e.lng])); });
    setTimeout(async () => {
      R.map.invalidateSize();
      if (opts.areas && opts.areas.length && pts.length === 1) R.map.setView(pts[0], 10);
      else if (pts.length === 1) R.map.setView(pts[0], 14);
      else R.map.fitBounds(pts, { padding: [60, 60], maxZoom: 15 });
      await FX.wait(300);
      // 依序：猜測標記落下 → 虛線延伸到正確位置 → 旗子落下
      for (const [i, p] of pairs.entries()) {
        if (tok !== R.token) return;
        const ents = p.entries.filter(e => e.lat != null);
        ents.forEach(e => L.marker([e.lat, e.lng], { icon: pinIcon(e.color, pairs.length === 1 && p.entries.length > 1 ? e.name : null) }).addTo(R.group));
        if (ents.length) await FX.wait(200);
        await Promise.all(ents.map(e => FX.drawLine(R.map, R.group, [e.lat, e.lng], [p.loc.lat, p.loc.lng], {}, pairs.length > 1 ? 420 : 750)));
        if (tok !== R.token) return;
        L.marker([p.loc.lat, p.loc.lng], { icon: flagIcon(pairs.length > 1 ? i + 1 : null), zIndexOffset: 1000 }).addTo(R.group)
          .bindPopup(`${esc(p.loc.county)} ${esc(p.loc.town || '')}<br><a href="https://www.google.com/maps/search/?api=1&query=${p.loc.lat},${p.loc.lng}" target="_blank" rel="noopener">在 Google 地圖開啟</a>`);
        if (pairs.length > 1) await FX.wait(100);
      }
    }, 60);
  }
  function setPanel(html) {
    const p = $('#resultPanel');
    p.innerHTML = html;
    p.classList.remove('panel-in'); void p.offsetWidth; p.classList.add('panel-in');
    $$('.rank-row, .rounds-table tr', p).forEach((r, i) => r.style.setProperty('--i', i));
    setTimeout(() => $$('#resultPanel .r-bar i').forEach(i => i.style.width = i.dataset.w), 350);
    FX.countAll(p, 350);
  }

  /* ---------- 單人：經典 ---------- */
  let SP = null;
  function handleErr(e) {
    loading(false);
    toast(e.message || '發生錯誤'); show('setup');
  }
  function getLoc() { return TW.findLocation(SP.s.counties, { used: SP.used }); }

  async function startSolo(kind, s) {
    SP = { kind, s: JSON.parse(JSON.stringify(s)), round: 0, total: 0, hist: [], used: new Set(), scale: TW.scoreScale(s.counties), next: null, streak: 0 };
    SP.sub = kind === 'streak' ? (s.counties.length === 1 ? 'town' : 'county') : 'point';
    nextSolo();
  }
  async function nextSolo() {
    SP.round++;
    show('game'); loading('正在尋找地點…');
    let loc;
    try { loc = SP.next ? await SP.next : null; if (!loc) loc = await getLoc(); }
    catch (e) { return handleErr(e); }
    SP.next = (SP.kind === 'streak' || SP.round < SP.s.rounds) ? getLoc().catch(() => null) : null;
    const streak = SP.kind === 'streak';
    startRound({
      loc, time: SP.s.time, move: SP.s.move, counties: SP.s.counties, county: SP.s.counties[0], guessMode: SP.sub,
      hud: { map: TW.regionName(SP.s.counties), round: streak ? String(SP.round) : `${SP.round} / ${SP.s.rounds}`,
        roundLabel: streak ? '題目' : '回合', score: streak ? String(SP.streak) : TW.fmtNum(SP.total), scoreLabel: streak ? '連勝' : '分數' },
      onSkip: () => { SP.round--; SP.next = null; nextSolo(); },
      onGuess: g => { endRoundUI(); streak ? streakResult(loc, g) : classicResult(loc, g); }
    });
  }
  function classicResult(loc, g) {
    const d = g ? TW.distKm(g, loc) : null, sc = g ? TW.score(d, SP.scale) : 0;
    SP.total += sc; SP.hist.push({ loc, g, d, sc });
    const last = SP.round >= SP.s.rounds;
    drawResult([{ loc, entries: g ? [{ name: '你', color: '#ffd43b', lat: g.lat, lng: g.lng }] : [] }]);
    setPanel(`
      <div class="r-score"><span data-count="${sc}">0</span> <small>分</small></div>
      <div class="r-bar"><i data-w="${sc / 50}%"></i></div>
      <div class="r-text">${g ? `你的猜測距離正確位置 <b>${TW.fmtDist(d)}</b>` : '時間到，沒有猜測'}<br>正確答案：<b>${esc(loc.county)} ${esc(loc.town)}</b></div>
      <div class="r-actions"><button class="btn primary big" id="rNext">${last ? '查看總結' : '下一回合'}</button></div>`);
    $('#rNext').onclick = () => last ? classicFinal() : nextSolo();
    $('#rNext').focus();
    if (sc === 5000) setTimeout(() => { FX.confetti(); toast('完美！5,000 分'); }, 1300);
  }
  function classicFinal() {
    const max = SP.s.rounds * 5000;
    drawResult(SP.hist.map(h => ({ loc: h.loc, entries: h.g ? [{ name: '你', color: '#ffd43b', lat: h.g.lat, lng: h.g.lng }] : [] })));
    setPanel(`
      <div class="r-text">${esc(TW.regionName(SP.s.counties))}・${(SP.s.move === 'nmpz' ? 'NMPZ' : '可移動')}</div>
      <div class="r-score"><span data-count="${SP.total}">0</span> <small>/ ${TW.fmtNum(max)} 分</small></div>
      <div class="r-bar"><i data-w="${SP.total / max * 100}%"></i></div>
      <table class="rounds-table"><tr><th>#</th><th>地點</th><th>距離</th><th>分數</th></tr>
      ${SP.hist.map((h, i) => `<tr><td>${i + 1}</td><td>${esc(h.loc.county)} ${esc(h.loc.town)}</td><td>${h.g ? TW.fmtDist(h.d) : '—'}</td><td>${TW.fmtNum(h.sc)}</td></tr>`).join('')}</table>
      <div class="r-actions"><button class="btn ghost" id="rHome">回主選單</button><button class="btn primary big" id="rAgain">再玩一次</button></div>`);
    $('#rHome').onclick = () => show('home');
    $('#rAgain').onclick = () => startSolo(SP.kind, SP.s);
    if (SP.total >= max * 0.8) setTimeout(() => FX.confetti(120), 1400);
  }
  /* ---------- 單人：縣市連勝 ---------- */
  function streakResult(loc, g) {
    const isTown = SP.sub === 'town';
    const ans = isTown ? loc.town : loc.county, got = g ? (isTown ? g.town : g.county) : null;
    const ok = got === ans;
    if (ok) SP.streak++;
    const key = 'twgeo_best_' + (isTown ? 'town_' + SP.s.counties[0] : TW.regionName(SP.s.counties));
    const best = Math.max(Number(localStorage.getItem(key) || 0), SP.streak); localStorage.setItem(key, best);
    const areas = [{ county: loc.county, town: isTown ? loc.town : null, color: '#6cb928' }];
    if (got && !ok) areas.push({ county: isTown ? loc.county : got, town: isTown ? got : null, color: '#ff5d5d' });
    drawResult([{ loc, entries: [] }], { areas });
    setPanel(ok ? `
      <div class="verdict ok">${IC.ic('check')}答對了</div>
      <div class="r-text">這裡是 <b>${esc(loc.county)} ${esc(loc.town)}</b></div>
      <div class="streak-big bump">${SP.streak}</div><div class="r-text">目前連勝・最佳 ${best}</div>
      <div class="r-actions"><button class="btn ghost" id="rHome">結束</button><button class="btn primary big" id="rNext">下一題</button></div>`
      : `
      <div class="verdict no">${IC.ic('cross')}${got ? '猜錯了' : '時間到'}</div>
      <div class="r-text">你猜 <b>${esc(got || '—')}</b>，正確是 <b>${esc(loc.county)} ${esc(loc.town)}</b></div>
      <div class="streak-big">${SP.streak}</div><div class="r-text">${isTown ? '鄉鎮' : '縣市'}連勝・最佳紀錄 ${best}</div>
      <div class="r-actions"><button class="btn ghost" id="rHome">回主選單</button><button class="btn primary big" id="rAgain">再挑戰</button></div>`);
    $('#rHome').onclick = () => show('home');
    if (ok) $('#rNext').onclick = nextSolo; else $('#rAgain').onclick = () => startSolo('streak', SP.s);
    if (ok && SP.streak % 5 === 0) setTimeout(() => FX.confetti(), 600);
  }

  /* ---------- 首頁 / 設定頁 ---------- */
  let soloKind = 'classic', soloSettings = JSON.parse(localStorage.getItem('twgeo_solo') || 'null') || defaultSettings();
  let soloUI = null;
  $$('.mode-card').forEach(c => c.onclick = () => {
    const m = c.dataset.mode;
    if (m === 'party' || m === 'duel') return NET.openLobby(m);
    soloKind = m; $('#setupTitle').textContent = m === 'streak' ? '縣市連勝' : '經典模式';
    show('setup');
    if (!soloUI) soloUI = mountSettings($('#setupSettings'), soloSettings, { kind: m, onChange: s => localStorage.setItem('twgeo_solo', JSON.stringify(s)) });
    else soloUI.setKind(m);
  });
  $$('[data-back]').forEach(b => b.onclick = () => show('home'));
  $('#btnStartSolo').onclick = () => {
    if (!soloSettings.counties.length) return toast('請至少選一個縣市');
    startSolo(soloKind, soloSettings);
  };

  window.UI = { $, $$, esc, show, toast, loading, defaultSettings, mountSettings, startRound, setHurry,
    showWait, lockGuess, endRoundUI, setHurryUntil, renderPlayerStrip, drawResult, setPanel, submitGuess };
})();

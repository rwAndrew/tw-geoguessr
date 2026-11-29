/* 核心：地理資料、出題、計分 */
(function () {
  'use strict';
  const D = window.TW_DATA;
  const ORDER = ['基隆市','臺北市','新北市','桃園市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣',
    '嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣'];
  const REGIONS = {
    all: { name: '全台灣', c: ORDER },
    main: { name: '台灣本島', c: ORDER.slice(0, 19) },
    six: { name: '六都', c: ['臺北市','新北市','桃園市','臺中市','臺南市','高雄市'] },
    north: { name: '北部', c: ['基隆市','臺北市','新北市','桃園市','新竹市','新竹縣','宜蘭縣'] },
    central: { name: '中部', c: ['苗栗縣','臺中市','彰化縣','南投縣','雲林縣'] },
    south: { name: '南部', c: ['嘉義市','嘉義縣','臺南市','高雄市','屏東縣'] },
    east: { name: '東部', c: ['花蓮縣','臺東縣'] },
    islands: { name: '離島', c: ['澎湖縣','金門縣','連江縣'] }
  };
  // 全台模式時各縣市被抽到的權重（大致依人口與街道量，但不讓六都獨佔）
  const CW = { '臺北市':4,'新北市':5,'桃園市':3,'臺中市':4,'臺南市':3,'高雄市':4,'基隆市':1,'新竹市':1,'新竹縣':1.2,
    '苗栗縣':1.2,'彰化縣':2,'南投縣':1.3,'雲林縣':1.3,'嘉義市':0.8,'嘉義縣':1.2,'屏東縣':1.8,'宜蘭縣':1.3,
    '花蓮縣':1.3,'臺東縣':1.2,'澎湖縣':0.6,'金門縣':0.5,'連江縣':0.3 };

  const toRad = x => x * Math.PI / 180;
  function distKm(a, b) {
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  function bboxOf(P) {
    let a = [180, 90, -180, -90];
    for (const p of P) for (const [x, y] of p[0]) { if (x < a[0]) a[0] = x; if (y < a[1]) a[1] = y; if (x > a[2]) a[2] = x; if (y > a[3]) a[3] = y; }
    return a;
  }
  function inRing(x, y, r) {
    let c = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  const inPolys = (x, y, P) => P.some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));
  const inBB = (x, y, b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

  // 解開出題點：TW_BANK[縣市] = { b:[lat0,lng0](1e-5度), p:[dlat,dlng,...] }
  D.bank = {};
  for (const [c, o] of Object.entries(window.TW_BANK || {})) {
    const arr = []; for (let i = 0; i < o.p.length; i += 2) arr.push([(o.b[0] + o.p[i]) / 1e5, (o.b[1] + o.p[i + 1]) / 1e5]);
    D.bank[c] = arr;
  }
  D.counties.forEach(c => c.bb = bboxOf(c.p));
  D.towns.forEach(t => t.bb = bboxOf(t.p));
  const CMAP = Object.fromEntries(D.counties.map(c => [c.n, c]));

  function countyAt(lat, lng) {
    for (const c of D.counties) if (inBB(lng, lat, c.bb) && inPolys(lng, lat, c.p)) return c.n;
    return null;
  }
  function townAt(lat, lng, county) {
    for (const t of D.towns) if ((!county || t.c === county) && inBB(lng, lat, t.bb) && inPolys(lng, lat, t.p)) return t.n;
    return null;
  }
  // 點不在任何多邊形內（例如點到海上）時，找最近的縣市/鄉鎮
  function nearestOf(list, lat, lng) {
    let best = null, bd = Infinity;
    for (const c of list) for (const p of c.p) for (let i = 0; i < p[0].length; i += 3) {
      const [x, y] = p[0][i]; const d = (x - lng) ** 2 + (y - lat) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  const countyAtOrNear = (lat, lng, allowed) => {
    const c = countyAt(lat, lng); if (c && (!allowed || allowed.includes(c))) return c;
    const n = nearestOf(D.counties.filter(c => !allowed || allowed.includes(c.n)), lat, lng); return n && n.n;
  };
  const townAtOrNear = (lat, lng, county) => townAt(lat, lng, county) || (nearestOf(D.towns.filter(t => t.c === county), lat, lng) || {}).n;

  function regionBounds(counties) {
    let a = [180, 90, -180, -90];
    for (const n of counties) { const b = CMAP[n].bb; a = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; }
    return [[a[1], a[0]], [a[3], a[2]]];
  }
  // 地圖預設範圍：用出題熱點（市區/聚落）而不是行政區界，避免把山區、外島都框進來
  function focusBounds(counties) {
    let a = [180, 90, -180, -90];
    // 有選本島縣市時，預設畫面不把金門、馬祖框進來（太遠會讓本島變很小），需要時再自己滑過去
    const far = ['金門縣', '連江縣'], main = counties.filter(n => !far.includes(n));
    if (main.length && main.some(n => n !== '澎湖縣')) counties = main;
    for (const n of counties) for (const h of (D.hotspots[n] || [])) {
      const dLat = h[2] / 111, dLng = h[2] / (111 * Math.cos(toRad(h[0])));
      a = [Math.min(a[0], h[1] - dLng), Math.min(a[1], h[0] - dLat), Math.max(a[2], h[1] + dLng), Math.max(a[3], h[0] + dLat)];
    }
    if (a[0] > a[2]) return regionBounds(counties);
    return [[a[1], a[0]], [a[3], a[2]]];
  }
  // 計分尺度：以「所選縣市的出題熱點範圍」對角線為基準，類似 GeoGuessr 依地圖大小調整
  function scoreScale(counties) {
    let a = [180, 90, -180, -90];
    for (const n of counties) for (const h of D.hotspots[n]) {
      a = [Math.min(a[0], h[1]), Math.min(a[1], h[0]), Math.max(a[2], h[1]), Math.max(a[3], h[0])];
    }
    const d = distKm({ lat: a[1], lng: a[0] }, { lat: a[3], lng: a[2] });
    return Math.max(25, d);
  }
  function score(dKm, scale) {
    if (dKm <= 0.03) return 5000;
    return Math.max(0, Math.round(5000 * Math.exp(-10 * dKm / scale)));
  }
  function regionName(counties) {
    const set = [...counties].sort().join();
    for (const r of Object.values(REGIONS)) if ([...r.c].sort().join() === set) return r.name;
    if (counties.length === 1) return counties[0];
    if (counties.length <= 3) return counties.join('、');
    return counties.length + ' 個縣市';
  }

  const pick = (arr, w) => {
    const tot = arr.reduce((s, x) => s + w(x), 0); let r = Math.random() * tot;
    for (const x of arr) { r -= w(x); if (r <= 0) return x; } return arr[arr.length - 1];
  };
  function randInCircle(lat, lng, rKm) {
    const r = rKm * Math.sqrt(Math.random()), t = Math.random() * 2 * Math.PI;
    return { lat: lat + (r * Math.cos(t)) / 111, lng: lng + (r * Math.sin(t)) / (111 * Math.cos(toRad(lat))) };
  }

  /* ---------- 出題（Google 街景） ---------- */
  // D.bank[縣市] = 預先從 OpenStreetMap 取樣、落在市區/聚落道路上的點，保證有 Google 街景且不在山區
  async function findLocation(counties, opts = {}) {
    const used = opts.used || new Set();
    for (let attempt = 0; attempt < 60; attempt++) {
      const cn = counties.length === 1 ? counties[0] : pick(counties, n => CW[n] || 1);
      const list = D.bank[cn] || [];
      if (!list.length) continue;
      const [lat, lng] = list[Math.floor(Math.random() * list.length)];
      const id = lat + ',' + lng;
      if (used.has(id) && attempt < 50) continue;
      used.add(id);
      return { id, lat, lng, county: cn, town: townAt(lat, lng, cn) || '', heading: Math.floor(Math.random() * 360) };
    }
    throw new Error('這個範圍沒有可用的題目');
  }
  const svUrl = (loc) => `https://maps.google.com/maps?layer=c&cbll=${loc.lat},${loc.lng}&cbp=11,${loc.heading || 0},0,0,0&output=svembed&hl=zh-TW`;

  // GeoJSON 給 Leaflet
  const toFeature = (o, props) => ({ type: 'Feature', properties: props,
    geometry: { type: 'MultiPolygon', coordinates: o.p } });
  const countyGeo = names => ({ type: 'FeatureCollection', features: D.counties.filter(c => !names || names.includes(c.n)).map(c => toFeature(c, { name: c.n })) });
  const townGeo = county => ({ type: 'FeatureCollection', features: D.towns.filter(t => t.c === county).map(t => toFeature(t, { name: t.n, county: t.c })) });

  const fmtDist = d => d < 1 ? Math.round(d * 1000) + ' 公尺' : (d < 10 ? d.toFixed(1) : Math.round(d)) + ' 公里';
  const fmtNum = n => Math.round(n).toLocaleString('en-US');

  window.TW = { ORDER, REGIONS, distKm, countyAt, townAt, countyAtOrNear, townAtOrNear, regionBounds, focusBounds, scoreScale, score,
    regionName, findLocation, svUrl, countyGeo, townGeo, fmtDist, fmtNum };
})();

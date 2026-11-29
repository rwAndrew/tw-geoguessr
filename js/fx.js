/* 動畫工具：數字跳動、彩帶、回合開場、地圖連線動畫 */
(function () {
  const reduce = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ease = t => 1 - Math.pow(1 - t, 3);
  const fmt = n => Math.round(n).toLocaleString('en-US');

  // 數字從 0 跳到目標值
  function countUp(el, to, ms = 1100, f = fmt) {
    if (!el) return;
    if (reduce() || !to) { el.textContent = f(to || 0); return; }
    const t0 = performance.now();
    const step = now => {
      const k = Math.min(1, (now - t0) / ms);
      el.textContent = f(to * ease(k));
      if (k < 1) requestAnimationFrame(step); else el.classList.add('pop');
    };
    requestAnimationFrame(step);
  }
  function countAll(root, delay = 250) {
    setTimeout(() => root.querySelectorAll('[data-count]').forEach(el => countUp(el, Number(el.dataset.count))), delay);
  }

  // 彩帶
  function confetti(n = 80) {
    if (reduce()) return;
    const box = document.createElement('div'); box.className = 'confetti';
    const colors = ['#ffd43b', '#ff922b', '#51cf66', '#4dabf7', '#cc5de8', '#ff6b6b', '#fff'];
    for (let i = 0; i < n; i++) {
      const s = document.createElement('i');
      s.style.cssText = `left:${Math.random() * 100}%;background:${colors[i % colors.length]};` +
        `animation-delay:${Math.random() * .4}s;animation-duration:${1.6 + Math.random() * 1.4}s;` +
        `--dx:${(Math.random() - .5) * 240}px;--r:${(Math.random() - .5) * 1080}deg;width:${6 + Math.random() * 6}px;height:${8 + Math.random() * 8}px`;
      box.appendChild(s);
    }
    document.getElementById('app').appendChild(box);
    setTimeout(() => box.remove(), 3500);
  }

  // 回合開場橫幅
  function roundIntro(title, sub) {
    const el = document.getElementById('roundIntro'); if (!el || reduce()) return Promise.resolve();
    el.querySelector('.ri-title').textContent = title;
    el.querySelector('.ri-sub').textContent = sub || '';
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    return new Promise(r => setTimeout(() => { el.classList.remove('show'); r(); }, 1500));
  }

  // 地圖上從 a 畫到 b 的虛線（逐步延伸）
  function drawLine(map, group, a, b, opts = {}, ms = 700) {
    const line = L.polyline([a, a], Object.assign({ color: '#14102e', weight: 3, dashArray: '6 8', opacity: .85 }, opts)).addTo(group);
    if (reduce()) { line.setLatLngs([a, b]); return Promise.resolve(line); }
    return new Promise(res => {
      const t0 = performance.now();
      const step = now => {
        const k = ease(Math.min(1, (now - t0) / ms));
        line.setLatLngs([a, [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]]);
        if (k < 1) requestAnimationFrame(step); else res(line);
      };
      requestAnimationFrame(step);
    });
  }
  const wait = ms => new Promise(r => setTimeout(r, reduce() ? 0 : ms));

  window.FX = { countUp, countAll, confetti, roundIntro, drawLine, wait, reduce };
})();

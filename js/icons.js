/* 自繪線條圖示（24×24，線寬 2，圓角端點） */
(function () {
  const P = {
    map: '<path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4z"/><path d="M9 4v14M15 6v14"/>',
    flame: '<path d="M12 3c.8 3.2 5.5 5.4 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2.8 1.3-4.6 2.8-5.6.2 1.6 1 2.7 2.1 3.2.6-3.2-.6-5.6.6-8.1z"/>',
    users: '<circle cx="9" cy="8" r="3.3"/><path d="M2.8 20c.6-3.5 3.1-5.6 6.2-5.6s5.6 2.1 6.2 5.6"/><path d="M15.8 4.7a3.3 3.3 0 0 1 0 6.6M17.6 14.9c2 .8 3.2 2.5 3.6 5.1"/>',
    swords: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M14.5 6.5 18 3h3v3l-3.5 3.5"/><path d="M5 14l4 4M7 17l-3 3M3 19l2 2"/>',
    arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    skip: '<path d="M5.5 5.5 14 12l-8.5 6.5z"/><path d="M18 5.5v13"/>',
    rotate: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5V9H9"/>',
    pin: '<path d="M9 3.5h6l-1 5.5 3 3V14H7v-2l3-3z"/><path d="M12 14v6.5"/>',
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5"/>',
    shrink: '<path d="M14 4v6h6M10 20v-6H4M14 10l6.5-6.5M10 14l-6.5 6.5"/>',
    check: '<path d="M5 12.5 9.5 17 19 7.5"/>',
    cross: '<path d="M7 7l10 10M17 7 7 17"/>',
    trophy: '<path d="M8 4h8v5.5a4 4 0 0 1-8 0z"/><path d="M8 6H5.2a3 3 0 0 0 3 4.2M16 6h2.8a3 3 0 0 1-3 4.2M12 13.5V17M8.5 20.5h7M10 17h4v3.5h-4z"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z"/>',
    skull: '<path d="M12 3.5a7 7 0 0 0-7 7c0 2.5 1.3 4.1 3 5V19h8v-3.5c1.7-.9 3-2.5 3-5a7 7 0 0 0-7-7z"/><circle cx="9.4" cy="11" r="1.4"/><circle cx="14.6" cy="11" r="1.4"/><path d="M10.6 19v1.5M13.4 19v1.5"/>',
    crown: '<path d="M4 8.5l4 3.5 4-6 4 6 4-3.5-1.6 9.5H5.6z"/>',
    target: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M15.5 8.5V6.2a1.7 1.7 0 0 0-1.7-1.7H6.2a1.7 1.7 0 0 0-1.7 1.7v7.6a1.7 1.7 0 0 0 1.7 1.7h2.3"/>',
    play: '<path d="M7 5l12 7-12 7z"/>'
  };
  const ic = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  // 結果地圖上的正確位置旗標
  const flag = n => `<svg class="flag-svg" viewBox="0 0 34 40" width="34" height="40"><path d="M8 37V5" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M8 37V5" stroke="#1d1640" stroke-width="2.2" stroke-linecap="round"/><path d="M9 5.5h18.5l-4.3 6.3 4.3 6.3H9z" fill="#ff5252" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>${n ? `<circle cx="26" cy="31" r="7" fill="#1d1640" stroke="#fff" stroke-width="2"/><text x="26" y="34.6" text-anchor="middle" font-size="10" font-weight="900" fill="#fff" font-family="system-ui">${n}</text>` : ''}</svg>`;
  const logo = '<svg class="logo-svg" viewBox="0 0 40 40" width="34" height="34"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe066"/><stop offset="1" stop-color="#ffb01f"/></linearGradient></defs><circle cx="20" cy="20" r="18" fill="url(#lg)"/><path d="M20 31s-7.5-6.8-7.5-12.5a7.5 7.5 0 0 1 15 0C27.5 24.2 20 31 20 31z" fill="#2a1b6e"/><circle cx="20" cy="18.5" r="2.8" fill="#ffd43b"/></svg>';
  window.IC = { ic, flag, logo };
  // 把 HTML 裡的 data-ic 佔位換成圖示（放在文字前面）
  document.querySelectorAll('[data-ic]').forEach(el => el.insertAdjacentHTML('afterbegin', ic(el.dataset.ic)));
  document.querySelectorAll('.logo-mark').forEach(el => el.outerHTML = logo);
})();

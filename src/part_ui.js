  // ------------------------------------------------------------ interface
  var S = {
    tab: 'home', driver: null, fp: null, ready: false, needLogin: false, loginMsg: '', busy: '',
    status: null, devices: [], lock: null,
    scan: { running: false, step: '', progress: 0, results: [], best: null, done: false },
    speed: { running: false, live: 0, result: null, ping: null },
    game: { on: store.get('game_on', false), picks: store.get('game_picks', null), kbps: store.get('game_kbps', 1024), busy: false, step: '' },
    homeBand: store.get('home_band', 38),
    modal: null, toast: '',
    native: !!NATIVE, away: false,
    guest: null, guestDur: pref('guest_dur', 3600000), guestUntil: store.get('guest_until', 0), guestBusy: '',
    histRange: 24, alerts: { offSince: 0, weakSince: 0, buzzed: '' }, quietUntil: 0,
    guestChecked: false, guestPending: null, unreachable: 0, showPast: false, showHidden: false, gameSince: store.get('game_since', 0)
  };
  // Ancienne version : un seul appareil de jeu
  if (!S.game.picks) {
    var oldMac = store.get('game_mac', '');
    S.game.picks = oldMac ? [{ mac: oldMac, name: store.get('game_name', '') || oldMac }] : [];
  }
  function unnamed(d) { return !d.name || d.name.toLowerCase() === d.mac || /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i.test(d.name); }
  function devName(d) { return unnamed(d) ? 'Appareil sans nom' : d.name; }
  // Réglage d'antenne : 'home' (fréquence Maison), 'auto' (la box choisit), 'other' (autre fréquence gardée)
  function lockMode() {
    if (!S.lock) return '';
    if (!S.lock.active) return 'auto';
    return S.lock.bands && S.lock.bands.length === 1 && S.lock.bands[0] === S.homeBand ? 'home' : 'other';
  }
  // Un même téléphone peut laisser plusieurs entrées (adresse Wi-Fi aléatoire) : on les regroupe par nom.
  function groupPast(list) {
    var seen = {}, out = [];
    list.forEach(function (d) {
      var k = devName(d).toLowerCase();
      if (unnamed(d)) { out.push(d); return; }
      if (seen[k]) { seen[k].count++; return; }
      seen[k] = { d: d, count: 1 }; out.push(seen[k]);
    });
    return out.map(function (x) { return x.d ? (x.d.count = x.count, x.d) : x; });
  }
  function isPick(mac) { return S.game.picks.some(function (p) { return p.mac === mac; }); }
  function pickNames() {
    var n = S.game.picks.map(function (p) { var d = findDev(p.mac); return d ? devName(d) : p.name; });
    return n.length <= 1 ? (n[0] || '') : n.slice(0, -1).join(', ') + ' et ' + n[n.length - 1];
  }
  function togglePick(d) {
    var on = isPick(d.mac);
    S.game.picks = on ? S.game.picks.filter(function (p) { return p.mac !== d.mac; }) : S.game.picks.concat([{ mac: d.mac, name: d.name }]);
    store.set('game_picks', S.game.picks);
    return !on;
  }

  // Polices (intégrées : le favori marche même si la box n'a pas internet)
  (function () {
    if (document.getElementById('mabox-fonts')) return;
    var st = document.createElement('style');
    st.id = 'mabox-fonts';
    st.textContent = __FONT_CSS__;
    (document.head || document.documentElement).appendChild(st);
  })();

  var host = document.createElement('div');
  host.id = 'mabox-root';
  // Les touches tapées dans MaBox ne doivent pas déclencher les raccourcis de la page de la box
  ['keydown', 'keyup', 'keypress'].forEach(function (t) { host.addEventListener(t, function (e) { e.stopPropagation(); }); });
  var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  document.documentElement.appendChild(host);

  (function () {
    var vp = document.querySelector('meta[name=viewport]');
    if (!vp) { vp = document.createElement('meta'); vp.name = 'viewport'; (document.head || document.documentElement).appendChild(vp); }
    vp.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
  })();

  // Palette : nuit bleue, et les trois couleurs du signal (rouge, or, vert).
  var C = { nuit: '#0E1324', encre: '#161C31', relief: '#1E2640', ligne: '#2A3352', texte: '#EEF1FA', brume: '#8D97B7', or: '#FCD116', vert: '#1DC17C', rouge: '#F0444C', jeu: '#8C7BFF', ciel: '#5BB8FF' };
  function qColor(stars) { return stars >= 3 ? C.vert : stars === 2 ? C.or : stars === 1 ? C.rouge : C.brume; }

  var ICON = {
    home: '<path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z"/>',
    game: '<path d="M7 8h10a5 5 0 0 1 4.6 7l-.5 1.2A2.5 2.5 0 0 1 16.8 17L15 15H9l-1.8 2a2.5 2.5 0 0 1-4.3-.8L2.4 15A5 5 0 0 1 7 8zm0 3v1.5H5.5V14H7v1.5h1.5V14H10v-1.5H8.5V11zm9 .5a1 1 0 1 0 0 2 1 1 0 0 0 0-2zm2 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/>',
    antenna: '<path d="M12 10a2 2 0 0 1 1 3.7V21h-2v-7.3A2 2 0 0 1 12 10zm-4.2-2.8 1.4 1.4a4 4 0 0 0 0 5.6l-1.4 1.4a6 6 0 0 1 0-8.4zm8.4 0a6 6 0 0 1 0 8.4l-1.4-1.4a4 4 0 0 0 0-5.6zM5 4.4l1.4 1.4a8 8 0 0 0 0 11.3L5 18.6a10 10 0 0 1 0-14.2zm14 0a10 10 0 0 1 0 14.2l-1.4-1.4a8 8 0 0 0 0-11.3z"/>',
    devices: '<path d="M3 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2h-2V6H5v9h8v2H2v-2h1zm13 4h5a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zm1 2v6h3v-6z"/>',
    close: '<path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/>',
    speed: '<path d="M12 4a10 10 0 0 1 8.7 15H3.3A10 10 0 0 1 12 4zm0 2a8 8 0 0 0-7.4 11h14.8A8 8 0 0 0 12 6zm4.2 2.4 1.4 1.4-4.2 4.2a1.6 1.6 0 1 1-1.4-1.4z"/>',
    search: '<path d="M10.5 3a7.5 7.5 0 0 1 6 12l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/>',
    chev: '<path d="m9.3 5.3 6.7 6.7-6.7 6.7-1.4-1.4 5.3-5.3-5.3-5.3z"/>',
    wifi: '<path d="M12 18.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 14a6 6 0 0 1 4.2 1.8l-1.4 1.4a4 4 0 0 0-5.6 0l-1.4-1.4A6 6 0 0 1 12 14zm0-4.5a10.5 10.5 0 0 1 7.4 3.1L18 14a8.5 8.5 0 0 0-12 0l-1.4-1.4A10.5 10.5 0 0 1 12 9.5zM12 5a15 15 0 0 1 10.6 4.4L21.2 10.8a13 13 0 0 0-18.4 0L1.4 9.4A15 15 0 0 1 12 5z"/>',
    cable: '<path d="M7 2h2v3h2V2h2v3h1a1 1 0 0 1 1 1v4a4 4 0 0 1-3 3.9V22h-2v-8.1A4 4 0 0 1 7 10V6a1 1 0 0 1 1-1V2z"/>',
    phone: '<path d="M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm0 2v16h10V4zm5 13a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/>',
    block: '<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm6.3 5.1L7.1 18.3A8 8 0 0 0 18.3 7.1zM12 4a8 8 0 0 0-6.3 12.9L16.9 5.7A8 8 0 0 0 12 4z"/>',
    globe: '<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm2.9 11H9.1c.2 2.9 1.3 5.6 2.9 6.9 1.6-1.3 2.7-4 2.9-6.9zm5 0h-3c-.1 2.3-.7 4.5-1.6 6.2A8 8 0 0 0 19.9 13zM7.1 13h-3a8 8 0 0 0 4.6 6.2c-.9-1.7-1.5-3.9-1.6-6.2zM12 4.1C10.4 5.4 9.3 8.1 9.1 11h5.8c-.2-2.9-1.3-5.6-2.9-6.9zm3.3.7c.9 1.7 1.5 3.9 1.6 6.2h3a8 8 0 0 0-4.6-6.2zm-6.6 0A8 8 0 0 0 4.1 11h3c.1-2.3.7-4.5 1.6-6.2z"/>',
    slow: '<path d="M4 18h16v2H4zM6 16a6 6 0 0 1 12 0h-2a4 4 0 0 0-8 0zm6-6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/>',
    edit: '<path d="M15.6 3.6a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8L9 19.8 4 21l1.2-5zM14.2 7.8 6.9 15.1l-.6 2.6 2.6-.6 7.3-7.3z"/>',
    trash: '<path d="M9 3h6l1 2h4v2H4V5h4zm-3 6h12l-1 12H7zm2 2 .8 8h6.4l.8-8z"/>',
    reboot: '<path d="M12 4a8 8 0 1 1-7.7 10.1l1.9-.6A6 6 0 1 0 8 7.3V10H3V5h2v1.3A8 8 0 0 1 12 4z"/>',
    check: '<path d="m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6L21 7.4 19.6 6z"/>',
    chart: '<path d="M4 20V10h3v10zm6.5 0V4h3v16zM17 20v-7h3v7z"/>',
    back: '<path d="M14.7 5.3 8 12l6.7 6.7 1.4-1.4L10.8 12l5.3-5.3z"/>',
    bell: '<path d="M12 3a6 6 0 0 1 6 6v4.5l1.8 2.7A1.2 1.2 0 0 1 18.8 18H5.2a1.2 1.2 0 0 1-1-1.8L6 13.5V9a6 6 0 0 1 6-6zm0 2a4 4 0 0 0-4 4v5.1L6.9 16h10.2L16 14.1V9a4 4 0 0 0-4-4zm-2 14h4a2 2 0 0 1-4 0z"/>',
    gear: '<path d="M10.6 2h2.8l.5 2.6 1.6.7 2.2-1.5 2 2-1.5 2.2.7 1.6 2.6.5v2.8l-2.6.5-.7 1.6 1.5 2.2-2 2-2.2-1.5-1.6.7-.5 2.6h-2.8l-.5-2.6-1.6-.7-2.2 1.5-2-2 1.5-2.2-.7-1.6L2 13.4v-2.8l2.6-.5.7-1.6-1.5-2.2 2-2 2.2 1.5 1.6-.7zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"/>',
    share: '<path d="M12 3 7.6 7.4 9 8.8l2-2V15h2V6.8l2 2 1.4-1.4zM5 11h2v8h10v-8h2v10H5z"/>',
    plus: '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>',
    power: '<path d="M11 3h2v9h-2zM7.1 5.6l1.4 1.4a6 6 0 1 0 7 0l1.4-1.4a8 8 0 1 1-9.8 0z"/>',
    key: '<path d="M8 8a5 5 0 0 1 9.6 2H22v3h-2v3h-3v-3h-.4A5 5 0 1 1 8 8zm5 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/>',
    finger: '<path d="M12 3a8 8 0 0 1 8 8v2h-2v-2a6 6 0 0 0-12 0v5H4v-5a8 8 0 0 1 8-8zm0 4a4 4 0 0 1 4 4v3c0 3-1 5.5-2.6 7.2l-1.5-1.3C13.3 18.5 14 16.5 14 14v-3a2 2 0 0 0-4 0v4c0 1.6-.4 3-1.2 4.2L7.1 18C7.7 17.2 8 16.2 8 15v-4a4 4 0 0 1 4-4zm-1 4h2v3.5c0 2-.6 3.9-1.8 5.4l-1.6-1.2c.9-1.1 1.4-2.6 1.4-4.2z"/>',
    guest: '<path d="M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 8c3.3 0 6 1.6 6 4v2H3v-2c0-2.4 2.7-4 6-4zm0 2c-2.2 0-3.7.9-4 2h8c-.3-1.1-1.8-2-4-2zm8-5h2v2h2v2h-2v2h-2v-2h-2v-2h2z"/>'
  };
  function svg(name, size, color) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 22) + '" height="' + (size || 22) + '" fill="' + (color || 'currentColor') + '" aria-hidden="true">' + ICON[name] + '</svg>';
  }

  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;margin:0}',
    'button{font:inherit;color:inherit;cursor:pointer}',
    'button:focus-visible,input:focus-visible{outline:2px solid ' + C.or + ';outline-offset:2px}',
    '.wrap{position:fixed;inset:0;z-index:2147483647;background:' + C.nuit + ';color:' + C.texte + ';font:16px/1.45 "MB Manrope",-apple-system,system-ui,sans-serif;display:flex;flex-direction:column;-webkit-font-smoothing:antialiased}',
    '.disp{font-family:"MB Unbounded","MB Manrope",system-ui,sans-serif}',
    '.top{display:flex;align-items:center;gap:10px;padding:calc(env(safe-area-inset-top) + 16px) 20px 4px}',
    '.brand{font:700 21px/1 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.4px;flex:1}',
    '.brand em{font-style:normal;color:' + C.or + '}',
    '.state{display:flex;align-items:center;gap:7px;font-size:13px;font-weight:700;color:' + C.brume + '}',
    '.state i{width:8px;height:8px;border-radius:50%}',
    '.x{background:' + C.encre + ';border:1px solid ' + C.ligne + ';color:' + C.brume + ';width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center}',
    '.main{flex:1;overflow-y:auto;padding:0 20px 32px;-webkit-overflow-scrolling:touch}',
    '.h1{font:700 26px/1.15 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.6px;margin:18px 0 6px}',
    '.lead{color:' + C.brume + ';font-size:15px;max-width:34em}',
    /* héros : les ondes */
    '.hero{display:flex;flex-direction:column;align-items:center;text-align:center;padding:14px 0 6px}',
    '.waves{position:relative;width:220px;height:150px}',
    '.waves span{position:absolute;left:50%;bottom:22px;border:3px solid var(--q);border-bottom-color:transparent;border-left-color:transparent;border-radius:50%;transform:translateX(-50%) rotate(-45deg);opacity:.9}',
    '.waves span.off{border-color:' + C.relief + ';border-bottom-color:transparent;border-left-color:transparent;opacity:1}',
    '.waves b{position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:54px;height:30px;border-radius:9px;background:' + C.relief + ';border:1px solid ' + C.ligne + '}',
    '.waves b:after{content:"";position:absolute;left:12px;top:12px;width:6px;height:6px;border-radius:50%;background:var(--q);box-shadow:10px 0 0 var(--q)}',
    '@keyframes pulse{0%,100%{opacity:.35}50%{opacity:1}}',
    '.waves span.on{animation:pulse 2.4s ease-in-out infinite}',
    '@media (prefers-reduced-motion:reduce){.waves span.on{animation:none}}',
    '.qword{font:800 48px/1 "MB Unbounded",system-ui,sans-serif;letter-spacing:-1.5px;margin-top:14px}',
    '.qsub{color:' + C.brume + ';font-size:15px;margin-top:10px}',
    '.qsub strong{color:' + C.texte + ';font-weight:700}',
    /* bande de chiffres */
    '.strip{display:grid;grid-template-columns:repeat(3,1fr);margin:22px 0 8px;border-top:1px solid ' + C.ligne + ';border-bottom:1px solid ' + C.ligne + '}',
    '.strip div{padding:14px 4px;text-align:center}.strip div+div{border-left:1px solid ' + C.ligne + '}',
    '.strip b{display:block;font:700 19px/1.2 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.4px}',
    '.strip span{font-size:12px;color:' + C.brume + '}',
    /* liste d'actions */
    '.sec{font-size:13px;font-weight:700;color:' + C.brume + ';margin:26px 2px 10px}',
    '.list{background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-radius:20px;overflow:hidden}',
    '.li{display:flex;align-items:center;gap:14px;width:100%;background:none;border:0;padding:15px 16px;text-align:left}',
    '.li+.li{border-top:1px solid ' + C.ligne + '}',
    '.li .ic{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;flex:none}',
    '.li .t{flex:1;min-width:0}.li .t b{display:block;font-weight:700;font-size:16px;overflow-wrap:anywhere}.li .t span{display:block;font-size:13px;color:' + C.brume + '}',
    '.li .go{color:' + C.brume + '}',
    '.sw{width:46px;height:28px;border-radius:14px;background:' + C.relief + ';border:1px solid ' + C.ligne + ';position:relative;flex:none}',
    '.sw:after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:' + C.brume + ';transition:transform .2s}',
    '.sw.on{background:' + C.jeu + ';border-color:' + C.jeu + '}.sw.on:after{transform:translateX(18px);background:#fff}',
    /* sélecteur à deux positions */
    '.seg{display:grid;grid-template-columns:1fr 1fr;gap:4px;background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-radius:16px;padding:4px}',
    '.seg button{border:0;background:none;border-radius:12px;padding:12px 6px;font-weight:700;font-size:15px;color:' + C.brume + '}',
    '.seg button.on{background:' + C.or + ';color:#1A1500}',
    '.hint{font-size:13px;color:' + C.brume + ';margin:8px 4px 0}',
    '.link{display:block;margin:22px auto 0;background:none;border:0;color:' + C.brume + ';font-weight:600;font-size:15px;text-decoration:underline;text-underline-offset:3px}',
    /* boutons */
    '.btn{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;border:0;border-radius:16px;padding:16px;font-weight:800;font-size:16px;background:' + C.or + ';color:#1A1500;margin-top:14px}',
    '.btn.ghost{background:' + C.encre + ';border:1px solid ' + C.ligne + ';color:' + C.texte + '}',
    '.btn.danger{background:' + C.rouge + ';color:#fff}',
    '.btn:disabled{opacity:.5}',
    '.panel{background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-radius:20px;padding:18px;margin-top:14px}',
    '.note{color:' + C.brume + ';font-size:14px;border-left:3px solid ' + C.ligne + ';padding:2px 0 2px 12px;margin:18px 2px}',
    '.banner{display:flex;align-items:center;gap:12px;background:rgba(140,123,255,.12);border:1px solid rgba(140,123,255,.45);border-radius:16px;padding:12px 14px;margin-top:14px;font-size:14px}',
    '.banner b{color:' + C.jeu + '}',
    '.speed{display:flex;align-items:baseline;gap:8px;margin-top:4px}.speed b{font:800 40px/1 "MB Unbounded",system-ui,sans-serif;letter-spacing:-1px}.speed span{color:' + C.brume + '}',
    '.prog{height:6px;background:' + C.relief + ';border-radius:6px;overflow:hidden;margin-top:12px}.prog i{display:block;height:100%;background:' + C.or + ';transition:width .4s}',
    '.prog.run i{width:40%;animation:slide 1.2s ease-in-out infinite}@keyframes slide{0%{margin-left:-40%}100%{margin-left:100%}}',
    /* jeu */
    '.gamebtn{width:188px;height:188px;border-radius:50%;margin:16px auto 8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border:2px solid ' + C.ligne + ';background:' + C.encre + ';box-shadow:inset 0 0 0 10px ' + C.nuit + ',inset 0 0 0 11px ' + C.ligne + '}',
    '.gamebtn b{font:800 19px/1 "MB Unbounded",system-ui,sans-serif;letter-spacing:.2px}',
    '.gamebtn span{font-size:13px;color:' + C.brume + ';max-width:140px;text-align:center;line-height:1.3}',
    '.gamebtn.on{border-color:' + C.jeu + ';background:rgba(140,123,255,.14);box-shadow:inset 0 0 0 10px ' + C.nuit + ',inset 0 0 0 11px ' + C.jeu + ',0 0 44px rgba(140,123,255,.35)}',
    '.gamebtn.on b{color:' + C.jeu + '}',
    '.levels{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}',
    '.levels button{border:1px solid ' + C.ligne + ';background:' + C.encre + ';border-radius:14px;padding:12px 4px;text-align:center}',
    '.levels button b{display:block;font-size:15px}.levels button span{font-size:12px;color:' + C.brume + '}',
    '.levels button.on{border-color:' + C.jeu + ';background:rgba(140,123,255,.15)}.levels button.on b{color:' + C.jeu + '}',
    '.levels.gold button.on{border-color:' + C.or + ';background:rgba(252,209,22,.12)}.levels.gold button.on b{color:' + C.or + '}',
    /* appareils */
    '.dev .av{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:none}',
    '.tag{display:inline-block;font-size:12px;font-weight:700;padding:2px 8px;border-radius:999px;margin:4px 4px 0 0}',
    /* formulaires */
    'input,textarea{width:100%;background:' + C.nuit + ';border:1px solid ' + C.ligne + ';border-radius:14px;padding:15px;color:' + C.texte + ';font:16px "MB Manrope",system-ui,sans-serif;margin-top:10px;outline:none}',
    'input:focus{border-color:' + C.or + '}',
    'label{display:block;font-size:13px;font-weight:700;color:' + C.brume + ';margin-top:14px}',
    /* fenêtres */
    '.modalbg{position:fixed;inset:0;background:rgba(5,8,18,.66);display:flex;align-items:flex-end;justify-content:center;z-index:5}',
    '.modal{background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-bottom:0;border-radius:28px 28px 0 0;width:100%;max-width:520px;padding:10px 20px calc(env(safe-area-inset-bottom) + 20px);max-height:86vh;overflow-y:auto}',
    '.grab{width:40px;height:5px;border-radius:3px;background:' + C.ligne + ';margin:0 auto 16px}',
    '.mt{font:700 20px/1.2 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.4px}',
    '.act{display:flex;align-items:center;gap:14px;width:100%;background:none;border:0;padding:14px 2px;text-align:left;font-size:16px;font-weight:600}',
    '.act+.act{border-top:1px solid ' + C.ligne + '}',
    '.toast{position:fixed;left:16px;right:16px;bottom:calc(env(safe-area-inset-bottom) + 84px);background:' + C.texte + ';color:' + C.nuit + ';padding:14px 16px;border-radius:16px;font-size:15px;font-weight:600;z-index:6;box-shadow:0 10px 30px rgba(0,0,0,.45)}',
    '.overlay{position:fixed;inset:0;background:rgba(14,19,36,.82);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:4;gap:16px;font-weight:600}',
    '.spin{width:36px;height:36px;border:3px solid ' + C.ligne + ';border-top-color:' + C.or + ';border-radius:50%;animation:s 1s linear infinite}@keyframes s{to{transform:rotate(360deg)}}',
    /* navigation */
    '.nav{display:flex;background:' + C.encre + ';border-top:1px solid ' + C.ligne + ';padding:6px 6px calc(env(safe-area-inset-bottom) + 6px)}',
    '.nav button{flex:1;background:none;border:0;color:' + C.brume + ';padding:6px 0;display:flex;flex-direction:column;align-items:center;gap:3px;font-size:11px;font-weight:700;border-radius:12px}',
    '.nav button.on{color:' + C.or + '}',
    '.nav button.on svg{filter:drop-shadow(0 0 8px rgba(252,209,22,.45))}',
    '.foot{font-size:12px;color:' + C.brume + ';text-align:center;margin-top:26px;opacity:.7}',
    /* ordinateur : une colonne centrée, lisible sur grand écran */
    '@media (min-width:720px){.top,.main{padding-left:calc((100% - 600px) / 2);padding-right:calc((100% - 600px) / 2)}.top{padding-top:22px}' +
      '.nav{padding-left:calc((100% - 600px) / 2);padding-right:calc((100% - 600px) / 2)}.toast{max-width:480px;margin:0 auto}' +
      '.li:hover,.act:hover,.levels button:hover,.seg button:not(.on):hover{background:rgba(255,255,255,.03)}.nav button:hover{color:' + C.texte + '}}',
    /* alertes */
    '.alert{border-radius:18px;padding:14px 16px;margin-top:14px;font-size:14px;border:1px solid}',
    '.alert b{display:block;font-size:16px;margin-bottom:2px}',
    '.alert.red{background:rgba(240,68,76,.12);border-color:rgba(240,68,76,.5)}.alert.red b{color:#FF7A80}',
    '.alert.gold{background:rgba(252,209,22,.09);border-color:rgba(252,209,22,.42)}.alert.gold b{color:' + C.or + '}',
    '.alert .row{display:flex;gap:8px;margin-top:12px}',
    '.alert .row button{flex:1;border-radius:12px;padding:11px 8px;font-weight:800;font-size:14px;border:0;background:' + C.texte + ';color:' + C.nuit + '}',
    '.alert .row button.sec2{background:transparent;border:1px solid ' + C.ligne + ';color:' + C.texte + '}',
    /* sous-pages */
    '.backrow{display:flex;align-items:center;gap:6px;margin:14px 0 0;background:none;border:0;color:' + C.brume + ';font-weight:700;font-size:15px;padding:4px 0}',
    /* graphique heure par heure */
    '.bars{display:flex;align-items:flex-end;gap:3px;height:132px;padding-top:8px}',
    '.bars div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;height:100%;position:relative}',
    '.bars i{display:block;border-radius:4px 4px 2px 2px;min-height:3px}',
    '.bars i.off{background:' + C.rouge + ';border-radius:2px;margin-bottom:2px}',
    '.bars i.none{background:' + C.relief + '}',
    '.bars div.hard i{box-shadow:0 0 0 1px ' + C.texte + '55}',
    '.axis{display:flex;justify-content:space-between;font-size:11px;color:' + C.brume + ';margin-top:6px}',
    '.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:' + C.brume + ';margin-top:12px}',
    '.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:10px;height:10px;border-radius:3px;display:inline-block}',
    '.tl{display:flex;height:26px;border-radius:8px;overflow:hidden;gap:1px;background:' + C.nuit + '}',
    '.tl i{flex:1}',
    '.verdict{font:700 17px/1.35 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.3px;margin-top:2px}',
    '.ev{display:flex;align-items:center;gap:12px;padding:13px 16px}.ev+.ev{border-top:1px solid ' + C.ligne + '}',
    '.ev .d{flex:1;font-size:15px}.ev .d span{display:block;font-size:13px;color:' + C.brume + '}',
    '.ev .v{font-weight:800;font-size:15px;text-align:right}',
    /* wi-fi invité */
    '.qrcard{background:#fff;color:' + C.nuit + ';border-radius:26px;padding:20px 20px 18px;margin-top:16px;text-align:center}',
    '.qrcard svg{display:block;margin:0 auto}',
    '.qrcard .nm{font:700 18px/1.2 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.3px;margin-top:12px;word-break:break-all}',
    '.qrcard .pw{display:inline-block;margin-top:8px;background:#EEF1FA;border-radius:10px;padding:6px 12px;font-weight:800;font-size:18px;letter-spacing:1.5px}',
    '.qrcard .cap{font-size:13px;color:#4A5370;margin-top:10px}',
    '.timer{display:flex;align-items:center;gap:12px;background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-radius:18px;padding:14px 16px;margin-top:14px}',
    '.timer .tt{flex:1}.timer .tt b{display:block;font:700 18px/1.2 "MB Unbounded",system-ui,sans-serif}.timer .tt span{font-size:13px;color:' + C.brume + '}',
    '.chip{border:1px solid ' + C.ligne + ';background:' + C.relief + ';border-radius:12px;padding:10px 12px;font-weight:800;font-size:14px;display:flex;align-items:center;gap:6px}',
    '.levels.four{grid-template-columns:repeat(4,1fr)}',
    '.levels.ciel button.on{border-color:' + C.ciel + ';background:rgba(91,184,255,.13)}.levels.ciel button.on b{color:' + C.ciel + '}',
    /* bouton pour rouvrir MaBox */
    '.pill{position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom) + 18px);z-index:2147483647;display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:12px 18px;background:' + C.or + ';color:#1A1500;font:800 15px "MB Manrope",system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35)}'
  ].join('');

  function fr(n, d) { return n.toFixed(d).replace('.', ','); }
  function rateParts(bps) {
    var m = bps * 8 / 1e6;
    if (m >= 10) return [fr(m, 0), 'Mbit/s'];
    if (m >= 0.1) return [fr(m, 1), 'Mbit/s'];
    return [String(Math.round(bps * 8 / 1000)), 'kbit/s'];
  }

  function waves(q) {
    var col = qColor(q.stars), h = '';
    var phase = -(Date.now() % 2400);
    for (var i = 1; i <= 4; i++) {
      var size = 34 + i * 38;
      h += '<span class="' + (i <= q.stars ? 'on' : 'off') + '" style="width:' + size + 'px;height:' + size + 'px;margin-bottom:' + (-size / 2) + 'px;animation-delay:' + (phase + (i - 1) * 300) + 'ms"></span>';
    }
    return '<div class="waves" style="--q:' + col + '">' + h + '<b></b></div>';
  }
  function miniBars(q) {
    var col = qColor(q.stars), h = '';
    for (var i = 1; i <= 4; i++) h += '<i style="display:block;width:6px;height:' + (5 + i * 4) + 'px;border-radius:2px;background:' + (i <= q.stars ? col : C.relief) + '"></i>';
    return '<span style="display:inline-flex;align-items:flex-end;gap:3px">' + h + '</span>';
  }
  function li(action, color, icon, title, sub, end) {
    return '<button class="li" data-a="' + action + '"><span class="ic" style="background:' + color + '22;color:' + color + '">' + svg(icon) + '</span>' +
      '<span class="t"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span></span>' + (end || '<span class="go">' + svg('chev', 20) + '</span>') + '</button>';
  }

  function ago(ms) { return dur((Date.now() - ms) / 60000); }
  function alertBanners() {
    if (!S.status || S.scan.running || Date.now() < S.quietUntil) return '';
    var A = S.alerts, now = Date.now(), h = '';
    if (pref('alert_off', true) && A.offSince && now - A.offSince >= 30000) {
      h += '<div class="alert red" role="alert"><b>Ta box n\'a plus internet</b>Depuis ' + ago(A.offSince) + '. Le signal Orange est peut-être coupé dans le quartier, ou la box est bloquée.' +
        '<div class="row"><button data-a="reconnect">Reconnecter</button><button class="sec2" data-a="reboot">Redémarrer</button></div></div>';
    } else if (pref('alert_weak', true) && A.weakSince && now - A.weakSince >= 180000) {
      h += '<div class="alert gold" role="status"><b>Signal faible</b>Depuis ' + ago(A.weakSince) + '. Les vidéos et les jeux peuvent ramer.' +
        '<div class="row"><button data-a="scan">Chercher une meilleure antenne</button></div></div>';
    }
    return h;
  }

  function guestSub() {
    var g = S.guest;
    if (!g) return 'Pour tes amis, avec un QR code';
    if (!g.on) return 'Éteint. Pour tes amis, avec un QR code';
    return S.guestUntil ? 'Allumé, s\'éteint dans ' + dur((S.guestUntil - Date.now()) / 60000) : 'Allumé, sans limite de temps';
  }

  function viewHome() {
    var s = S.status || {};
    var q = quality(s.sinr, s.rsrp);
    var col = qColor(q.stars);
    var where = s.antenna ? 'Antenne <strong>' + esc(s.antenna) + '</strong> sur <strong>' + bandLabel(s.band) + '</strong>' : 'Lecture du signal…';
    var lockTxt = S.lock ? (S.lock.active ? 'fréquence gardée' : 'choix automatique') : '';
    var r = rateParts(s.down || 0);
    if (S.unreachable >= 2) {
      return (S.guestPending || Date.now() < S.quietUntil
        ? '<div class="alert gold" role="status"><b>Le Wi-Fi de la box redémarre</b>Ton téléphone se reconnecte tout seul, en 20 à 30 secondes. Sinon, choisis le Wi-Fi de ta box dans les réglages du téléphone.</div>'
        : '<div class="alert red" role="alert"><b>Je ne joins plus la box</b>Ton téléphone a peut-être quitté son Wi-Fi, ou la box redémarre. MaBox réessaie toute seule.</div>') +
        '<div class="hero">' + waves({ stars: 0 }) + '<div class="qword" style="color:' + C.brume + '">…</div><div class="qsub">En attente de la box</div></div>';
    }
    var h = alertBanners() + '<div class="hero">' + waves(s.connected === false ? { stars: 0 } : q) +
      '<div class="qword" style="color:' + (s.connected === false ? C.rouge : col) + '">' + (s.connected === false ? 'Coupé' : q.label) + '</div>' +
      '<div class="qsub">' + where + (lockTxt ? '<br>' + lockTxt : '') + '</div></div>' +
      '<div class="strip"><div><b>' + r[0] + '</b><span>' + r[1] + ' maintenant</span></div>' +
      '<div><b>' + (s.devices || 0) + '</b><span>appareil' + ((s.devices || 0) > 1 ? 's' : '') + '</span></div>' +
      '<div><b>' + (s.month ? fmtBytes(s.month).replace('.', ',') : '—') + '</b><span>ce mois-ci</span></div></div>';
    if (S.game.on) h += '<button class="banner" data-a="tab:game" style="width:100%;text-align:left;color:inherit;font:inherit">' + svg('game', 22, C.jeu) + '<div><b>Mode jeu actif' + (S.gameSince ? ' depuis ' + dur((Date.now() - S.gameSince) / 60000) : '') + '</b><br>Priorité à ' + esc(pickNames() || 'ton appareil de jeu') + (S.speed.ping ? ', délai ' + S.speed.ping + ' ms' : '') + '</div></button>';
    h += speedPanel();
    h += '<div class="sec">Que veux-tu faire ?</div><div class="list">' +
      li('tab:game', C.jeu, 'game', 'Mode jeu', S.game.on ? 'Actif : ' + (pickNames() || 'ton appareil') + ' en premier' : 'Priorité à l\'appareil de ton choix', '<span class="sw' + (S.game.on ? ' on' : '') + '"></span>') +
      li('tab:guest', C.ciel, 'guest', 'Wi-Fi invité', guestSub()) +
      li('scan', C.or, 'antenna', 'Trouver la meilleure antenne', 'Teste chaque fréquence, environ 3 minutes') +
      li('speed', C.vert, 'speed', 'Tester ma vitesse', S.speed.running ? 'Mesure en cours…' : 'Environ 10 secondes') + '</div>' +
      '<div class="sec">Où est la box en ce moment ?</div>' +
      '<div class="seg"><button class="' + (lockMode() === 'home' ? 'on' : '') + '" data-a="home">À la maison</button>' +
      '<button class="' + (lockMode() === 'auto' ? 'on' : '') + '" data-a="auto">Ailleurs</button></div>' +
      '<div class="hint">' + (lockMode() === 'other' ? 'La box garde la fréquence ' + bandLabel((S.lock.bands || [])[0]) + ', trouvée par la recherche. ' : '') +
      'À la maison, elle garde ta fréquence Maison (' + bandLabel(S.homeBand) + '). Ailleurs, elle choisit seule.</div>' +
      '<div class="list" style="margin-top:26px">' + li('tab:settings', C.brume, 'gear', 'Réglages', 'Alertes, historique' + (S.native ? ', empreinte' : '')) +
      li('reboot', C.brume, 'reboot', 'Redémarrer la box', 'Internet coupé 1 à 2 minutes') + '</div>';
    return h;
  }

  function speedPanel() {
    var sp = S.speed;
    if (!sp.running && sp.result == null) return '';
    var v = sp.running ? sp.live : sp.result;
    var verdict = v >= 10 ? 'Très rapide.' : v >= 4 ? 'Bon pour la HD et les jeux.' : v >= 1.5 ? 'Correct pour la vidéo en qualité moyenne.' : 'Lent : réseau chargé ou antenne faible.';
    return '<div class="panel"><div style="font-size:13px;font-weight:700;color:' + C.brume + '">' + (sp.running ? 'Mesure de ta vitesse…' : 'Ta vitesse') + '</div>' +
      '<div class="speed"><b>' + fr(v, 1) + '</b><span>Mbit/s</span></div>' +
      (sp.running ? '<div class="prog run"><i></i></div>' : '<div style="color:' + C.brume + ';margin-top:6px">' + verdict + (sp.ping ? ' Délai ' + sp.ping + ' ms.' : '') + '</div>') + '</div>';
  }

  function viewUniversal() {
    var fp = S.fp || {};
    var known = fp.family && fp.family !== 'inconnue';
    return '<div class="h1">' + (known ? esc(fp.family) : 'Box non reconnue') + '</div>' +
      '<div class="lead">' + esc(fp.details || fp.title || fp.host || '') + '</div>' +
      '<div class="note">MaBox ne sait pas encore piloter cette box. Le test de vitesse marche déjà. Envoie la fiche de ta box à Rachid : il pourra ajouter le contrôle des appareils, des antennes et le mode jeu.</div>' +
      speedPanel() +
      '<button class="btn" data-a="speed"' + (S.speed.running ? ' disabled' : '') + '>' + svg('speed', 20) + (S.speed.running ? 'Mesure en cours…' : 'Tester ma vitesse') + '</button>' +
      '<button class="btn ghost" data-a="report">Copier la fiche de ma box</button>' +
      '<button class="btn ghost" data-a="close">Revenir à la page de la box</button>';
  }

  function viewGame() {
    var g = S.game, h = '';
    var known = S.devices.filter(function (d) { return !d.excluded; });
    var online = known.filter(function (d) { return d.online; }), before = groupPast(known.filter(function (d) { return !d.online && (isPick(d.mac) || (!unnamed(d) && !isHidden(d))); }));
    var names = pickNames();
    h += '<div class="lead" style="margin-top:14px">Les appareils que tu choisis gardent toute la vitesse. Les autres sont ralentis tant que le mode jeu est actif.</div>';
    h += '<button class="gamebtn' + (g.on ? ' on' : '') + '" data-a="game"' + (g.busy ? ' disabled' : '') + '>' + svg('game', 46, g.on ? C.jeu : C.brume) +
      '<b>' + (g.busy ? '…' : g.on ? 'Actif' : 'Activer') + '</b><span>' + (g.on ? 'Touche pour arrêter' : (names ? 'Priorité à ' + esc(names) : 'Choisis un appareil')) + '</span></button>';
    if (g.step) h += '<div class="hint" style="text-align:center">' + esc(g.step) + '</div>';
    if (g.on) h += '<div class="strip"><div><b>' + (S.speed.ping || '…') + '</b><span>ms de délai</span></div><div><b>' + quality((S.status || {}).sinr, (S.status || {}).rsrp).label + '</b><span>signal</span></div><div><b>' + FB.rules.filter(function (r) { return r.comment === RULE_TAG; }).length + '</b><span>ralentis</span></div></div>';
    function row(d) {
      var sel = isPick(d.mac);
      return '<button class="li" data-a="pickgame:' + esc(d.mac) + '" aria-pressed="' + sel + '"><span class="ic" style="background:' + (sel ? C.jeu : C.brume) + '22;color:' + (sel ? C.jeu : C.brume) + '">' + svg(d.me ? 'phone' : d.wired ? 'cable' : 'wifi') + '</span>' +
        '<span class="t"><b>' + esc(devName(d)) + '</b><span>' + (d.online ? (d.wired ? 'Câble' : 'Wi-Fi') + (d.ip ? ', ' + esc(d.ip) : '') : 'Pas connecté en ce moment') + '</span></span>' +
        '<span class="sw' + (sel ? ' on' : '') + '" aria-hidden="true"></span></button>';
    }
    h += '<div class="sec">Quel appareil passe en premier ? Un ou plusieurs</div>';
    if (!known.length) h += '<div class="note">Aucun appareil trouvé. Allume ta console ou ton PC et connecte-le à la box.</div>';
    if (online.length) h += '<div class="list">' + online.map(row).join('') + '</div>';
    if (before.length) h += '<div class="sec">Pas connectés en ce moment</div><div class="list">' + before.map(row).join('') + '</div>';
    h += '<div class="sec">Combien ralentir les autres ?</div><div class="levels">' +
      [[2048, 'Un peu', '2 Mbit/s chacun'], [1024, 'Moyen', '1 Mbit/s chacun'], [512, 'Beaucoup', '0,5 Mbit/s chacun']].map(function (o) {
        return '<button class="' + (g.kbps === o[0] ? 'on' : '') + '" data-a="kbps:' + o[0] + '"><b>' + o[1] + '</b><span>' + o[2] + '</span></button>';
      }).join('') + '</div>' +
      '<div class="note">Garde MaBox ouverte pendant la partie : les appareils qui arrivent sont ralentis aussi. Le mode jeu ne peut pas aller plus vite que l\'antenne Orange.</div>';
    return h;
  }

  function viewAntenna() {
    var s = S.status || {}, sc = S.scan, h = '';
    var q = quality(s.sinr, s.rsrp);
    h += '<div class="panel" style="display:flex;align-items:center;gap:14px"><div style="flex:1"><div style="font-size:13px;font-weight:700;color:' + C.brume + '">En ce moment</div>' +
      '<div class="disp" style="font-weight:700;font-size:20px;margin-top:4px">' + (s.antenna ? 'Antenne ' + esc(s.antenna) : '—') + '</div>' +
      '<div style="color:' + C.brume + ';font-size:14px">' + bandLabel(s.band) + ', ' + (bandNick(s.band) || '—').toLowerCase() + '<br>' + ({ home: 'Fréquence Maison gardée', other: 'Fréquence gardée', auto: 'Choix automatique' })[lockMode()] + '</div></div>' +
      '<div style="text-align:center">' + miniBars(q) + '<div style="color:' + qColor(q.stars) + ';font-weight:800;margin-top:4px">' + q.label + '</div></div></div>';
    h += '<button class="btn" data-a="scan"' + (sc.running ? ' disabled' : '') + '>' + svg('search', 20) + (sc.running ? 'Recherche en cours…' : 'Chercher la meilleure antenne') + '</button>';
    if (sc.running || sc.done) {
      h += '<div class="panel"><div style="font-weight:700">' + esc(sc.step) + '</div><div class="prog"><i style="width:' + Math.round(sc.progress * 100) + '%"></i></div>' +
        (sc.running ? '<div class="hint" style="margin-left:0">Internet se coupe quelques secondes à chaque test. Garde cette page ouverte.</div>' : '') + '</div>';
    }
    if (sc.results.length) {
      h += '<div class="sec">Résultats, du meilleur au moins bon</div><div class="list">';
      sc.results.slice().sort(function (a, b) { return scoreOf(b) - scoreOf(a); }).forEach(function (r) {
        var qq = quality(r.sinr, r.rsrp), chosen = sc.best === r.band;
        h += '<div class="li" style="' + (chosen ? 'background:rgba(29,193,124,.08)' : '') + '"><span class="t"><b>' + bandLabel(r.band) + (chosen ? ' <span class="tag" style="background:rgba(29,193,124,.18);color:' + C.vert + '">gardée</span>' : '') + '</b>' +
          '<span>' + (r.available ? 'Antenne ' + esc(r.antenna) + ', ' + bandNick(r.band).toLowerCase() : "Pas d'antenne ici") + '</span></span>' +
          (r.available ? '<span style="text-align:center">' + miniBars(qq) + '<span style="display:block;font-size:12px;font-weight:700;color:' + qColor(qq.stars) + '">' + qq.label + '</span></span>' : '<span class="go">—</span>') + '</div>';
      });
      h += '</div>';
      if (sc.done && sc.best && sc.best !== S.homeBand)
        h += '<button class="btn ghost" data-a="homeband:' + sc.best + '">Garder ' + bandLabel(sc.best) + ' comme fréquence Maison</button>';
    }
    h += '<div class="sec">Ma fréquence « Maison »</div><div class="levels gold">' + BANDS.map(function (b) {
      return '<button class="' + (S.homeBand === b ? 'on' : '') + '" data-a="homeband:' + b + '"><b>' + bandLabel(b).replace(' (FDD)', '') + '</b><span>bande ' + b + '</span></button>';
    }).join('') + '</div>' +
      '<div class="note">La recherche teste chaque fréquence 4G et garde la plus propre et la moins chargée. Avant d\'emporter la box ailleurs, touche « Ailleurs » sur l\'accueil.</div>';
    return h;
  }

  function isHidden(d) { return store.get('hidden', []).indexOf(d.mac) >= 0; }
  function viewDevices() {
    var hiddenList = S.devices.filter(function (d) { return isHidden(d) && !d.online; });
    var shown = S.devices.filter(function (d) { return d.online || !isHidden(d); });
    var c = shown.filter(function (d) { return d.online && !d.excluded; }),
      x = shown.filter(function (d) { return d.excluded; }),
      p = shown.filter(function (d) { return !d.online && !d.excluded; });
    function row(d) {
      var col = d.excluded ? C.rouge : d.blocked ? C.or : d.online ? C.vert : C.brume;
      var tags = [];
      if (d.me) tags.push(['Cet appareil', C.texte]);
      if (d.count > 1) tags.push(['vu ' + d.count + ' fois', C.brume]);
      if (isPick(d.mac)) tags.push(['Jeu', C.jeu]);
      if (d.excluded) tags.push(['Exclu du Wi-Fi', C.rouge]);
      if (d.blocked) tags.push(['Internet coupé', C.or]);
      if (FB.isLimited(d)) tags.push(['Ralenti', C.or]);
      var icon = d.me ? 'phone' : d.excluded || d.blocked ? 'block' : d.wired ? 'cable' : 'wifi';
      return '<button class="li dev" data-a="dev:' + esc(d.mac) + '"><span class="av" style="background:' + col + '22;color:' + col + '">' + svg(icon, 20) + '</span>' +
        '<span class="t"><b>' + esc(devName(d)) + '</b>' + (d.online && d.ip ? '<span>' + esc(d.ip) + '</span>' : unnamed(d) ? '<span>' + esc(d.mac.toUpperCase()) + '</span>' : '') +
        (tags.length ? '<span>' + tags.map(function (t) { return '<span class="tag" style="background:' + t[1] + '1f;color:' + t[1] + '">' + esc(t[0]) + '</span>'; }).join('') + '</span>' : '') +
        '</span><span class="go">' + svg('chev', 20) + '</span></button>';
    }
    var h = '<div class="lead" style="margin-top:14px">Touche un appareil pour lui couper internet, l\'exclure du Wi-Fi, le renommer ou le supprimer.</div>';
    h += '<div class="sec">Connectés maintenant, ' + c.length + '</div>' + (c.length ? '<div class="list">' + c.map(row).join('') + '</div>' : '<div class="note">Aucun appareil connecté pour l\'instant.</div>');
    if (x.length) h += '<div class="sec">Exclus du Wi-Fi, ' + x.length + '</div><div class="list">' + x.map(row).join('') + '</div>';
    if (p.length) {
      var named = groupPast(p.filter(function (d) { return !unnamed(d); })), anon = p.filter(unnamed);
      h += '<div class="sec">Déjà venus, ' + (named.length + anon.length) + '</div>';
      if (named.length) h += '<div class="list">' + named.map(row).join('') + '</div>';
      if (anon.length) {
        if (S.showPast) h += '<div class="list" style="margin-top:10px">' + anon.map(row).join('') + '</div>';
        h += '<button class="link" data-a="showpast">' + (S.showPast ? 'Masquer les appareils sans nom' : 'Voir ' + anon.length + ' appareil' + (anon.length > 1 ? 's' : '') + ' sans nom') + '</button>';
      }
    }
    if (hiddenList.length) {
      if (S.showHidden) h += '<div class="sec">Masqués dans MaBox, ' + hiddenList.length + '</div><div class="list">' + hiddenList.map(row).join('') + '</div>';
      h += '<button class="link" data-a="showhidden">' + (S.showHidden ? 'Cacher les appareils masqués' : 'Voir les appareils masqués (' + hiddenList.length + ')') + '</button>';
    }
    return h;
  }

  function qrSvg(text, px) {
    var q = qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), d = '', m = 3;
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + c + ' ' + r + 'h1v1h-1z';
    return '<svg viewBox="' + (-m) + ' ' + (-m) + ' ' + (n + 2 * m) + ' ' + (n + 2 * m) + '" width="' + px + '" height="' + px + '" shape-rendering="crispEdges" role="img" aria-label="QR code du Wi-Fi invité">' +
      '<rect x="' + (-m) + '" y="' + (-m) + '" width="' + (n + 2 * m) + '" height="' + (n + 2 * m) + '" fill="#fff"/><path d="' + d + '" fill="' + C.nuit + '"/></svg>';
  }

  function backRow() { return '<button class="backrow" data-a="tab:home">' + svg('back', 20) + 'Accueil</button>'; }

  var GUEST_DUR = [[1800000, '30 min'], [3600000, '1 h'], [7200000, '2 h'], [0, 'Sans limite']];

  function guestQrCard(ssid, pass, hidden, cap) {
    return '<div class="qrcard">' + qrSvg(wifiQrText(ssid, pass, hidden), 216) +
      '<div class="nm">' + esc(ssid) + '</div><div class="pw">' + esc(pass) + '</div>' +
      '<div class="cap">' + cap + '</div></div>';
  }
  function viewGuest() {
    var g = S.guest, p = S.guestPending, h = backRow() + '<div class="h1">Wi-Fi invité</div>';
    if (p && (S.guestBusy || p)) {
      var wait = '<div class="timer"><span class="spin" style="width:26px;height:26px;flex:none"></span><span class="tt"><b style="font-size:16px">' +
        (p.action === 'off' ? 'Extinction en cours' : 'Le Wi-Fi de la box redémarre') + '</b><span>' +
        'Ton téléphone se déconnecte quelques secondes puis revient tout seul. Je vérifie ensuite que tout est en place.</span></span></div>';
      if (p.action === 'off') return h + wait;
      return h + guestQrCard(p.ssid, p.pass, p.hidden, 'Ton ami pourra scanner ce code dès que le Wi-Fi est revenu (20 à 30 secondes).') + wait;
    }
    if (S.guestBusy) return h + '<div class="panel" style="text-align:center"><div class="spin" style="margin:6px auto 14px"></div><b>' + esc(S.guestBusy) + '</b></div>';
    if (!g && !S.guestChecked) return h + '<div class="panel" style="text-align:center"><div class="spin" style="margin:6px auto"></div></div>';
    if (!g) return h + '<div class="note">Je n\'arrive pas à lire le Wi-Fi invité de ta box pour l\'instant.</div><button class="btn ghost" data-a="tab:guest">Réessayer</button>';
    if (!g.on) {
      h += '<div class="lead">Un réseau à part pour tes amis. Ils ont internet sans connaître le mot de passe de ton Wi-Fi, et il s\'éteint tout seul.</div>' +
        '<div class="sec">Pendant combien de temps ?</div><div class="levels four ciel">' + GUEST_DUR.map(function (o) {
          return '<button class="' + (S.guestDur === o[0] ? 'on' : '') + '" data-a="guestdur:' + o[0] + '"><b>' + o[1] + '</b></button>';
        }).join('') + '</div>' +
        '<button class="btn" style="background:' + C.ciel + ';color:#04121F" data-a="guest-on">' + svg('power', 20) + 'Allumer le Wi-Fi invité</button>' +
        '<div class="note">À l\'allumage, le Wi-Fi de la box redémarre 20 à 30 secondes : ton téléphone se déconnecte puis revient tout seul. Le QR code s\'affiche tout de suite.</div>';
      return h;
    }
    var left = S.guestUntil ? S.guestUntil - Date.now() : 0;
    h += guestQrCard(g.ssid, g.pass, g.hideRaw === '1', 'Ton ami ouvre l\'appareil photo et vise ce code : il est connecté.');
    h += '<div class="timer"><span class="tt"><b>' + (S.guestUntil ? dur(left / 60000) : 'Sans limite') + '</b><span>' +
      (S.guestUntil ? 'avant qu\'il s\'éteigne, à ' + hhmm(new Date(S.guestUntil)) : 'reste allumé jusqu\'à ce que tu l\'éteignes') + '</span></span>' +
      '<button class="chip" data-a="guest-more">' + (S.guestUntil ? svg('plus', 16) + '30 min' : 'Limiter à 30 min') + '</button></div>';
    h += '<div class="list" style="margin-top:14px">' +
      li('guest-newpass', C.ciel, 'key', 'Nouveau mot de passe', 'Les invités actuels sont déconnectés') +
      li('guest-rename', C.ciel, 'edit', 'Renommer le réseau', g.ssid) +
      li('guest-off', C.rouge, 'power', 'Éteindre maintenant', 'Les invités sont déconnectés', '') + '</div>';
    h += '<div class="note">' + (S.native ? 'Ton téléphone l\'éteint à l\'heure s\'il est sur le Wi-Fi de la box. Sinon, il l\'éteint dès son retour.'
      : 'Garde MaBox ouverte pour qu\'il s\'éteigne pile à l\'heure. Sinon, il s\'éteint dès que tu rouvres MaBox.') + '</div>';
    return h;
  }

  function starsColor(avg) { return avg == null ? C.relief : avg >= 2.9 ? C.vert : avg >= 2 ? C.or : C.rouge; }

  function viewHistory() {
    var hours = S.histRange, rows = periodRows(hours), h = '';
    h += '<div class="seg" style="margin-top:14px"><button class="' + (hours === 24 ? 'on' : '') + '" data-a="hrange:24">24 heures</button><button class="' + (hours === 168 ? 'on' : '') + '" data-a="hrange:168">7 jours</button></div>';
    var known = rows.filter(function (r) { return rowStars(r) != null; });
    var sp = HIST.speeds().filter(function (x) { return x[0] >= Date.now() - hours * 3600000; });
    var outs = outages(rows);
    if (known.length < 6 && !sp.length) {
      h += '<div class="panel"><div class="verdict">Le suivi commence.</div><div class="lead" style="margin-top:8px">MaBox note le signal toutes les 5 minutes' +
        (S.native ? ', même app fermée quand ton téléphone est sur le Wi-Fi de la box.' : ' tant qu\'elle est ouverte.') + ' Reviens dans quelques heures pour voir à quels moments ça rame.</div></div>';
      return h + historyFoot();
    }
    var good = known.filter(function (r) { return rowStars(r) >= 3; }).length;
    var med = median(sp.map(function (x) { return x[1]; }));
    var offMin = outs.reduce(function (a, o) { return a + o.slots * 5; }, 0);
    h += '<div class="strip"><div><b>' + (known.length ? Math.round(good / known.length * 100) + ' %' : '—') + '</b><span>du temps, bon signal</span></div>' +
      '<div><b>' + outs.length + '</b><span>coupure' + (outs.length > 1 ? 's' : '') + (offMin ? ', ' + dur(offMin) : '') + '</span></div>' +
      '<div><b>' + (med != null ? fr(med, 1) : '—') + '</b><span>Mbit/s mesurés</span></div></div>';

    var hh = byHour(rows), hard = hardHours(hh);
    h += '<div class="sec">Heure par heure</div><div class="panel">';
    h += '<div class="verdict">' + (hard ? 'Ça rame surtout entre ' + hard[0] + ' h et ' + (hard[1] + 1) + ' h.' : known.length < 36 ? 'Encore un peu tôt pour repérer les mauvaises heures.' : 'Pas d\'heure vraiment difficile repérée.') + '</div>';
    h += '<div class="bars" aria-label="Qualité moyenne du signal pour chaque heure de la journée">' + hh.map(function (o, i) {
      var isHard = hard && i >= hard[0] && i <= hard[1];
      if (!o.n) return '<div title="' + i + ' h : pas de relevé"><i class="none" style="height:3px"></i></div>';
      var hgt = o.avg == null ? 0 : Math.max(8, Math.round(o.avg / 4 * 100));
      return '<div class="' + (isHard ? 'hard' : '') + '" title="' + i + ' h">' + (o.offRate > 0 ? '<i class="off" style="height:' + Math.max(4, Math.round(o.offRate * 40)) + 'px"></i>' : '') +
        (o.avg != null ? '<i style="height:' + hgt + '%;background:' + starsColor(o.avg) + '"></i>' : '') + '</div>';
    }).join('') + '</div>';
    h += '<div class="axis"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div>';
    h += '<div class="legend"><span><i style="background:' + C.vert + '"></i>Bon</span><span><i style="background:' + C.or + '"></i>Moyen</span><span><i style="background:' + C.rouge + '"></i>Faible ou coupé</span></div></div>';

    if (hours === 24) {
      var start = since(24), cells = '';
      var map = {}; rows.forEach(function (r) { map[r[H_T]] = r; });
      for (var t = start; t < start + 288; t += 3) {
        var worst = null;
        for (var k = 0; k < 3; k++) { var rr = map[t + k]; if (rr) { var st = rowStars(rr); if (st != null && (worst == null || st < worst)) worst = st; } }
        cells += '<i style="background:' + (worst == null ? C.relief : worst === 0 ? C.rouge : worst >= 3 ? C.vert : worst === 2 ? C.or : C.rouge) + (worst === 0 ? ';opacity:1' : worst == null ? ';opacity:.6' : '') + '"></i>';
      }
      h += '<div class="sec">Les dernières 24 heures</div><div class="tl">' + cells + '</div>' +
        '<div class="axis"><span>' + hhmm(new Date(start * SLOT)) + '</span><span>il y a 12 h</span><span>maintenant</span></div>';
    }

    h += '<div class="sec">Coupures d\'internet</div>';
    if (!outs.length) h += '<div class="note" style="margin-top:0">Aucune coupure enregistrée sur cette période.</div>';
    else h += '<div class="list">' + outs.slice().reverse().slice(0, 8).map(function (o) {
      var a = new Date(o.from * SLOT), b = new Date(o.to * SLOT);
      return '<div class="ev"><span class="d">' + dayLabel(a) + '<span>de ' + hhmm(a) + ' à ' + hhmm(b) + '</span></span><span class="v" style="color:#FF7A80">' + dur(o.slots * 5) + '</span></div>';
    }).join('') + '</div>';

    h += '<div class="sec">Tests de vitesse</div>';
    if (!sp.length) h += '<div class="note" style="margin-top:0">Pas encore de mesure sur cette période.</div>';
    else h += '<div class="list">' + sp.slice().reverse().slice(0, 6).map(function (x) {
      var d = new Date(x[0]);
      return '<div class="ev"><span class="d">' + dayLabel(d) + ' à ' + hhmm(d) + '<span>' + (x[3] ? 'Mesure automatique' : 'Mesure lancée par toi') + (x[2] ? ', délai ' + x[2] + ' ms' : '') + '</span></span>' +
        '<span class="v" style="color:' + (x[1] >= 4 ? C.vert : x[1] >= 1.5 ? C.or : '#FF7A80') + '">' + fr(x[1], 1) + ' Mbit/s</span></div>';
    }).join('') + '</div>';
    h += '<button class="btn ghost" data-a="speed"' + (S.speed.running ? ' disabled' : '') + '>' + svg('speed', 20) + (S.speed.running ? 'Mesure en cours…' : 'Mesurer maintenant') + '</button>';
    h += '<button class="btn" data-a="orange">' + svg('share', 20) + 'Rapport pour Orange</button>';
    return h + historyFoot();
  }
  function historyFoot() {
    return '<div class="note">' + (S.native ? 'L\'app note le signal même fermée, toutes les 15 minutes, quand ton téléphone est sur le Wi-Fi de la box.'
      : 'Sur iPhone, le suivi ne tourne que quand MaBox est ouverte : les moments où elle est fermée restent en gris.') + '</div>';
  }

  function toggleRow(action, color, icon, title, sub, on) {
    return li(action, color, icon, title, sub, '<span class="sw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + on + '"></span>');
  }
  function viewSettings() {
    var h = backRow() + '<div class="h1">Réglages</div>';
    h += '<div class="sec">Alertes</div><div class="list">' +
      toggleRow('pref:alert_off', C.rouge, 'bell', 'Box sans internet', 'Quand la connexion Orange tombe', pref('alert_off', true)) +
      toggleRow('pref:alert_weak', C.or, 'bell', 'Signal faible', 'Quand ça dure plus de 3 minutes', pref('alert_weak', true)) + '</div>' +
      '<div class="hint">' + (S.native ? 'Tu reçois une notification même app fermée, si ton téléphone est sur le Wi-Fi de la box.' : 'Les alertes s\'affichent quand MaBox est ouverte.') + '</div>';
    h += '<div class="sec">Historique</div><div class="list">' +
      toggleRow('pref:auto_speed', C.vert, 'speed', 'Tests de vitesse automatiques', 'Toutes les 30 min, environ 10 Mo, jamais en mode jeu', pref('auto_speed', true)) +
      li('hist-clear', C.brume, 'trash', 'Effacer l\'historique', 'Signal, coupures et vitesses notés') + '</div>';
    if (S.native) {
      h += '<div class="sec">Sécurité</div><div class="list">' +
        toggleRow('pref:biometric', C.jeu, 'finger', 'Ouvrir avec l\'empreinte', 'Sinon, MaBox s\'ouvre directement', pref('biometric', true)) +
        li('forget', C.rouge, 'key', 'Oublier le mot de passe de la box', 'Tu le retaperas à la prochaine ouverture') + '</div>';
    }
    return h;
  }

  function viewAway() {
    return '<div class="alert gold" style="margin-top:18px"><b>Pas connecté à ta box</b>Ton téléphone n\'est pas sur le Wi-Fi de la Flybox. Voici le suivi déjà enregistré.' +
      '<div class="row"><button data-a="retry">Réessayer</button></div></div>';
  }

  // ---- Connexion : formulaire dans la page elle-même (hors Shadow DOM) pour que
  // Safari puisse enregistrer le mot de passe et le remplir avec Face ID.
  var loginEl = null;
  var LOGIN_CSS = [
    '#mabox-login{position:fixed;inset:0;z-index:2147483647;background:' + C.nuit + ';color:' + C.texte + ';font:16px/1.45 "MB Manrope",-apple-system,system-ui,sans-serif;overflow-y:auto;-webkit-overflow-scrolling:touch;-webkit-font-smoothing:antialiased;text-align:left}',
    '#mabox-login *{box-sizing:border-box;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;line-height:inherit;letter-spacing:normal;text-transform:none;box-shadow:none;float:none;text-align:inherit}',
    '#mabox-login .in{max-width:460px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 16px) 22px calc(env(safe-area-inset-bottom) + 36px)}',
    '#mabox-login .brand{font:700 21px/1 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.4px}#mabox-login .brand em{font-style:normal;color:' + C.or + '}',
    '#mabox-login .face{display:block;margin:42px 0 20px}',
    '#mabox-login h1{display:block;font:700 27px/1.15 "MB Unbounded",system-ui,sans-serif;letter-spacing:-.6px}',
    '#mabox-login p{display:block;color:' + C.brume + ';margin-top:10px;font-size:15px}',
    '#mabox-login p strong{color:' + C.texte + ';font-weight:700}',
    '#mabox-login label{display:block;font-size:13px;font-weight:700;color:' + C.brume + ';margin-top:18px}',
    '#mabox-login input{display:block;width:100%;background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-radius:14px;padding:15px;font-size:16px;margin-top:8px;-webkit-appearance:none;appearance:none;outline:none}',
    '#mabox-login input:focus{border-color:' + C.or + '}',
    '#mabox-login .msg{display:block;color:#FF7A80;font-weight:700;font-size:14px;margin-top:14px}',
    '#mabox-login button{display:block;width:100%;border-radius:16px;padding:16px;font-weight:800;font-size:16px;text-align:center;cursor:pointer}',
    '#mabox-login .go{background:' + C.or + ';color:#1A1500;margin-top:18px}',
    '#mabox-login .go:disabled{opacity:.55}',
    '#mabox-login .lnk{color:' + C.brume + ';text-decoration:underline;text-underline-offset:3px;font-weight:600;font-size:15px;padding:12px;margin-top:10px}',
    '#mabox-login .help{display:none;background:' + C.encre + ';border:1px solid ' + C.ligne + ';border-radius:16px;padding:14px 16px;margin-top:8px;font-size:14px;color:' + C.brume + '}',
    '#mabox-login .gq .card{display:block;background:#fff;color:' + C.nuit + ';border-radius:20px;padding:16px;margin-top:16px;text-align:center}',
    '#mabox-login .gq svg{display:block;margin:0 auto}#mabox-login .gq b{display:block;font-weight:800;margin-top:8px;word-break:break-all}#mabox-login .gq span{display:block;font-size:13px;color:#4A5370;margin-top:4px}',
    '#mabox-login .help.on{display:block}#mabox-login .help b{color:' + C.texte + '}#mabox-login .help ol{margin:8px 0 0 18px;padding:0}#mabox-login .help li{display:list-item;margin-top:6px}'
  ].join('');
  var FACE = '<svg class="face" width="58" height="58" viewBox="0 0 58 58" fill="none" stroke="' + C.or + '" stroke-width="3" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M4 17V9a5 5 0 0 1 5-5h8M41 4h8a5 5 0 0 1 5 5v8M54 41v8a5 5 0 0 1-5 5h-8M17 54H9a5 5 0 0 1-5-5v-8"/>' +
    '<path d="M20 22v4M38 22v4M29 23v10h-3M21 39c4.5 4 11.5 4 16 0"/></svg>';

  function buildLogin() {
    var el = document.createElement('div');
    el.id = 'mabox-login';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Connexion à la box');
    var ios = !S.native;
    el.innerHTML = '<style>' + LOGIN_CSS + '</style><div class="in"><div class="brand">Ma<em>Box</em></div>' + FACE +
      '<h1>Connecte-toi à ta box</h1>' +
      '<p>' + (S.native ? 'Tu ne tapes le mot de passe qu\'une fois : ensuite ton empreinte suffit.'
        : 'Touche le champ <strong>mot de passe</strong> : Safari le remplit avec <strong>Face ID</strong> et MaBox se connecte.') + '</p>' +
      '<form autocomplete="on">' +
      '<label for="mabox-user">Identifiant</label><input id="mabox-user" name="username" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" value="admin">' +
      '<label for="mabox-pass">Mot de passe de la box</label><input id="mabox-pass" name="password" type="password" autocomplete="current-password">' +
      '<span class="msg" role="alert"></span><div class="gq"></div>' +
      '<button class="go" type="submit">Se connecter</button></form>' +
      (ios ? '<button class="lnk" type="button" data-help>Face ID ne se propose pas ?</button>' +
        '<div class="help"><b>Enregistre le mot de passe une fois :</b><ol>' +
        '<li>Tape-le ici et connecte-toi : Safari propose de l\'enregistrer, accepte.</li>' +
        '<li>Sinon, ouvre l\'app <b>Mots de passe</b> (ou Réglages, Mots de passe), touche <b>+</b> et ajoute le site <b>' + esc(location.host) + '</b>, l\'identifiant <b>admin</b> et le mot de passe écrit sous la box.</li>' +
        '<li>La prochaine fois, touche le champ mot de passe puis la suggestion avec la clé : Face ID remplit tout.</li></ol></div>' : '') +
      '<button class="lnk" type="button" data-close>Fermer MaBox</button></div>';
    var form = el.querySelector('form'), pass = el.querySelector('#mabox-pass'), user = el.querySelector('#mabox-user');
    var last = '';
    // Remplissage par Safari (Face ID) : le mot de passe arrive d'un coup, on se connecte tout seul.
    pass.addEventListener('input', function () {
      var v = pass.value;
      if (v.length - last.length >= 4 && user.value) setTimeout(function () { if (!S.busy) submitLogin(); }, 250);
      last = v;
    });
    // Rien ne part sur le réseau en clair : MaBox se connecte elle-même, puis retire le formulaire,
    // ce que Safari reconnaît comme une connexion réussie (il propose alors d'enregistrer le mot de passe).
    form.addEventListener('submit', function (e) { e.preventDefault(); submitLogin(); });
    el.querySelector('[data-close]').addEventListener('click', function () { hide(); });
    ['keydown', 'keyup', 'keypress', 'input'].forEach(function (t) { el.addEventListener(t, function (e) { e.stopPropagation(); }); });
    var hb = el.querySelector('[data-help]');
    if (hb) hb.addEventListener('click', function () { el.querySelector('.help').classList.toggle('on'); });
    return el;
  }

  var loginBusy = false;
  async function submitLogin() {
    if (loginBusy || !loginEl) return;
    var u = loginEl.querySelector('#mabox-user').value.trim(), pw = loginEl.querySelector('#mabox-pass').value;
    var msg = loginEl.querySelector('.msg'), btn = loginEl.querySelector('.go');
    if (!pw) { msg.textContent = 'Entre le mot de passe de la box.'; return; }
    loginBusy = true; btn.disabled = true; btn.textContent = 'Connexion…'; msg.textContent = '';
    var r;
    try { r = await FB.login(u || 'admin', pw); } catch (e) { r = { ok: false, msg: 'La box ne répond pas. Vérifie le Wi-Fi.' }; }
    loginBusy = false; btn.disabled = false; btn.textContent = 'Se connecter';
    if (r.ok) {
      S.needLogin = false; S.loginMsg = ''; S.autoFailed = false;
      nat('saveCredentials', u || 'admin', pw);
      syncLogin();
      await refreshStatus(); await resumeScan(); await refreshLock(); await refreshDevices(); await refreshGuest();
      render();
    } else { S.loginMsg = r.msg; msg.textContent = r.msg; }
  }

  // Affiche ou retire le formulaire selon l'état. Retiré du document (pas seulement caché)
  // après la connexion : Safari y voit la fin d'une connexion réussie.
  function syncLogin() {
    var want = S.ready && S.driver && S.needLogin && !S.away && host.style.display !== 'none';
    if (want) {
      if (!loginEl) loginEl = buildLogin();
      if (!loginEl.parentNode) document.documentElement.appendChild(loginEl);
      var m = loginEl.querySelector('.msg');
      if (m && !loginBusy && S.loginMsg && m.textContent !== S.loginMsg) m.textContent = S.loginMsg;
      var gq = loginEl.querySelector('.gq'), p = S.guestPending, key = p && p.action !== 'off' ? p.ssid + '|' + p.pass : '';
      if (gq && gq.getAttribute('data-k') !== key) {
        gq.setAttribute('data-k', key);
        gq.innerHTML = key ? '<div class="card">' + qrSvg(wifiQrText(p.ssid, p.pass, p.hidden), 170) + '<b>' + esc(p.ssid) + '</b><span>Mot de passe : ' + esc(p.pass) + '</span><span>Ton ami peut déjà scanner ce code.</span></div>' : '';
      }
    } else if (loginEl && loginEl.parentNode) {
      loginEl.parentNode.removeChild(loginEl);
      loginEl = null;
    }
  }

  function act(name, icon, label, color) {
    return '<button class="act" data-m="' + name + '" style="' + (color ? 'color:' + color : '') + '">' + svg(icon, 22, color || C.brume) + esc(label) + '</button>';
  }

  function modalHtml() {
    var m = S.modal; if (!m) return '';
    var d = m.d, h = '<div class="grab"></div>';
    if (m.type === 'dev') {
      var lim = FB.isLimited(d), isGame = isPick(d.mac);
      h += '<div class="mt">' + esc(devName(d)) + '</div><div style="color:' + C.brume + ';font-size:14px;margin-top:6px">' + (d.online ? 'Connecté' : 'Pas connecté') + (d.online && d.ip ? ', ' + esc(d.ip) : '') + '<br>' + esc(d.mac.toUpperCase()) + '</div>';
      if (d.me) h += '<div class="note" style="margin:12px 0 0">C\'est l\'appareil que tu utilises : MaBox ne le bloque jamais.</div>';
      if (d.group && d.group.length > 1) h += '<div class="note" style="margin:12px 0 0">Cet appareil a laissé ' + d.group.length + ' entrées (il change d\'adresse Wi-Fi). « Supprimer » les efface toutes.</div>';
      h += '<div style="margin-top:8px">';
      if (!d.excluded) h += isGame ? act('game', 'game', 'Retirer du mode jeu', C.jeu) : act('game', 'game', 'Mode jeu sur cet appareil', C.jeu);
      if (d.online && !isGame && !d.excluded) h += act(lim ? 'unlimit' : 'limit', 'slow', lim ? 'Rendre toute la vitesse' : 'Ralentir');
      if (!d.me && !d.excluded) h += d.blocked ? act('internet-on', 'globe', 'Rendre internet', C.vert) : act('internet-off', 'block', 'Couper internet');
      if (!d.me) h += d.excluded ? act('allow', 'wifi', 'Autoriser de nouveau sur le Wi-Fi', C.vert) : act('ask-exclude', 'block', 'Exclure du Wi-Fi', C.rouge);
      h += act('ask-rename', 'edit', 'Renommer');
      if (isHidden(d)) h += act('unhide', 'check', 'Afficher de nouveau dans la liste');
      else if (!d.me && !d.online && store.get('del_refused', false)) h += act('hide', 'trash', 'Masquer dans MaBox');
      if (!d.me) h += act('ask-delete', 'trash', 'Supprimer', C.rouge);
      h += '</div><button class="btn ghost" data-m="close">Fermer</button>';
    } else if (m.type === 'exclude') {
      h += '<div class="mt">Exclure ' + esc(d.name) + ' du Wi-Fi ?</div><div class="lead" style="margin-top:10px">Il est déconnecté tout de suite et ne pourra plus revenir, même avec le mot de passe du Wi-Fi. Tu pourras l\'autoriser de nouveau depuis la liste.</div>' +
        '<button class="btn danger" data-m="do-exclude">Exclure du Wi-Fi</button><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'delete') {
      h += '<div class="mt">Supprimer ' + esc(d.name) + ' ?</div><div class="lead" style="margin-top:10px">' +
        (d.online && !d.excluded ? 'Il est connecté : il sera d\'abord exclu du Wi-Fi, sinon il reviendrait aussitôt, puis retiré de la liste.'
          : d.group && d.group.length > 1 ? 'Ses ' + d.group.length + ' entrées seront retirées de la liste des appareils de la box.' : 'Il sera retiré de la liste des appareils de la box.') + '</div>' +
        '<button class="btn danger" data-m="do-delete">Supprimer</button><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'rename') {
      h += '<div class="mt">Renommer</div><form data-f="rename"><label>Nouveau nom</label><input name="name" maxlength="32" value="' + esc(d.name) + '">' +
        '<button class="btn" type="submit">Enregistrer</button></form><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'reboot') {
      h += '<div class="mt">Redémarrer la box ?</div><div class="lead" style="margin-top:10px">Internet sera coupé 1 à 2 minutes pour tous les appareils.</div>' +
        '<button class="btn" data-m="do-reboot">' + svg('reboot', 20) + 'Redémarrer</button><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'orange') {
      h += '<div class="mt">Rapport pour Orange</div><div class="lead" style="margin-top:8px">Les coupures, les heures difficiles et les vitesses mesurées. Envoie-le au service client (WhatsApp, e-mail) comme preuve.</div>' +
        '<textarea readonly style="height:230px;font:14px/1.5 \"MB Manrope\",system-ui,sans-serif">' + esc(m.text) + '</textarea>' +
        (S.native ? '<button class="btn" data-m="share-report">' + svg('share', 20) + 'Partager le rapport</button>' : '<button class="btn" data-m="copy">Copier le rapport</button>') +
        '<button class="btn ghost" data-m="csv">Télécharger le tableau détaillé (CSV)</button><button class="btn ghost" data-m="close">Fermer</button>';
    } else if (m.type === 'cantdelete') {
      h += '<div class="mt">Ta box refuse de supprimer ' + esc(devName(d)) + '</div><div class="lead" style="margin-top:10px">' +
        (m.some ? m.some + ' entrée(s) supprimée(s), mais pas toutes. ' : '') +
        'Ta Flybox ne laisse pas toujours retirer un appareil de sa liste : sa propre page ne propose pas non plus de le faire. ' +
        'Tu peux le masquer dans MaBox' + (d.excluded || (d.online === false) ? '.' : ', ou l\'exclure du Wi-Fi pour qu\'il ne se connecte plus.') + '</div>' +
        '<button class="btn" data-m="hide">Masquer dans MaBox</button>' +
        (!d.excluded && d.online ? '<button class="btn ghost" data-m="ask-exclude">Exclure du Wi-Fi</button>' : '') +
        '<button class="btn ghost" data-m="close">Fermer</button>';
    } else if (m.type === 'guestconfirm') {
      var T = { on: ['Allumer le Wi-Fi invité ?', 'Allumer'], off: ['Éteindre le Wi-Fi invité ?', 'Éteindre'], newpass: ['Changer le mot de passe ?', 'Changer'] }[m.act];
      h += '<div class="mt">' + T[0] + '</div><div class="lead" style="margin-top:10px">Le Wi-Fi de la box va redémarrer pendant 20 à 30 secondes : ton téléphone et tes appareils se déconnectent, puis se reconnectent tout seuls.' +
        (m.act === 'on' ? ' Le QR code s\'affiche tout de suite.' : m.act === 'off' ? ' Tes invités seront déconnectés.' : ' Les invités actuels devront scanner le nouveau code.') +
        (S.native ? '' : ' Si MaBox se ferme, touche de nouveau ton favori : elle reprendra où elle en était.') + '</div>' +
        '<button class="btn" style="' + (m.act === 'off' ? 'background:' + C.rouge + ';color:#fff' : 'background:' + C.ciel + ';color:#04121F') + '" data-m="guest-go">' + T[1] + '</button><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'guestname') {
      h += '<div class="mt">Renommer le Wi-Fi invité</div><form data-f="guestname"><label>Nom du réseau</label><input name="name" maxlength="32" value="' + esc(m.name) + '">' +
        '<div class="hint" style="margin:10px 2px 0">Le Wi-Fi de la box redémarrera 20 à 30 secondes : ton téléphone se reconnecte tout seul.</div>' +
        '<button class="btn" type="submit">Enregistrer</button></form><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'forget') {
      h += '<div class="mt">Oublier le mot de passe ?</div><div class="lead" style="margin-top:10px">MaBox le supprime de ce téléphone. Tu devras le retaper à la prochaine ouverture.</div>' +
        '<button class="btn danger" data-m="do-forget">Oublier</button><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'histclear') {
      h += '<div class="mt">Effacer l\'historique ?</div><div class="lead" style="margin-top:10px">Le signal, les coupures et les vitesses notés sont supprimés. Impossible de revenir en arrière.</div>' +
        '<button class="btn danger" data-m="do-histclear">Effacer</button><button class="btn ghost" data-m="close">Annuler</button>';
    } else if (m.type === 'report') {
      h += '<div class="mt">Fiche de ta box</div><div class="lead" style="margin-top:8px">Copie ce texte et envoie-le à Rachid.</div>' +
        '<textarea readonly style="height:150px;font:13px ui-monospace,Menlo,monospace">' + esc(m.text) + '</textarea>' +
        '<button class="btn" data-m="copy">Copier la fiche</button><button class="btn ghost" data-m="close">Fermer</button>';
    }
    return '<div class="modalbg" data-m="bg"><div class="modal" role="dialog" aria-modal="true">' + h + '</div></div>';
  }

  var TABS = [['home', 'Accueil', 'home'], ['game', 'Jeu', 'game'], ['antenna', 'Antennes', 'antenna'], ['devices', 'Appareils', 'devices'], ['history', 'Historique', 'chart']];
  var AWAY_TABS = [['history', 'Historique', 'chart'], ['settings', 'Réglages', 'gear']];

  function render() {
    var s = S.status, body, tabs = TABS;
    if (!S.ready) body = '<div class="overlay" style="position:static;background:none;height:62vh"><div class="spin"></div><div style="color:' + C.brume + '">Je reconnais ta box…</div></div>';
    else if (S.away) {
      tabs = AWAY_TABS;
      body = viewAway() + (S.tab === 'settings' ? viewSettings().replace(backRow(), '') : '<div class="h1">Historique</div>' + viewHistory());
    }
    else if (S.driver && S.needLogin) body = '<div style="height:60vh"></div>';
    else if (!S.driver) body = viewUniversal();
    else {
      var titles = { game: 'Mode jeu', antenna: 'Antennes', devices: 'Appareils', history: 'Historique' };
      var views = { game: viewGame, antenna: viewAntenna, devices: viewDevices, history: viewHistory, guest: viewGuest, settings: viewSettings };
      body = (titles[S.tab] ? '<div class="h1">' + titles[S.tab] + '</div>' : '') + (views[S.tab] || viewHome)();
    }
    var state = '';
    if (S.driver && s && !S.needLogin) state = S.unreachable >= 2 ? '<span class="state"><i style="background:' + C.brume + '"></i>Box injoignable</span>'
      : '<span class="state"><i style="background:' + (s.connected ? C.vert : C.rouge) + '"></i>' + (s.connected ? 'En ligne' : 'Hors ligne') + '</span>';
    var navOn = S.ready && (S.away || (S.driver && !S.needLogin));
    var cur = S.tab === 'guest' || S.tab === 'settings' ? (S.away ? S.tab : 'home') : S.tab;
    var nav = navOn ? '<nav class="nav">' + tabs.map(function (t) {
      return '<button class="' + (cur === t[0] ? 'on' : '') + '" data-a="tab:' + t[0] + '"' + (cur === t[0] ? ' aria-current="page"' : '') + '>' + svg(t[2]) + t[1] + '</button>';
    }).join('') + '</nav>' : '';
    var scrollEl = root.querySelector && root.querySelector('.main');
    var scrollTop = scrollEl && S.lastTab === S.tab ? scrollEl.scrollTop : 0;
    S.lastTab = S.tab;
    root.innerHTML = '<style>' + CSS + '</style><div class="wrap"><div class="top"><div class="brand">Ma<em>Box</em></div>' + state +
      (S.away ? '' : '<button class="x" data-a="close" aria-label="' + (S.native ? 'Voir la page de la box' : 'Fermer MaBox') + '">' + svg('close', 18) + '</button>') + '</div>' +
      '<div class="main">' + body + '<div class="foot">MaBox ' + VERSION + (S.fp && !S.away ? ', ' + esc(S.fp.family) : '') + '</div></div>' + nav +
      (S.busy ? '<div class="overlay"><div class="spin"></div><div>' + esc(S.busy) + '</div></div>' : '') +
      modalHtml() + (S.toast ? '<div class="toast" role="status">' + esc(S.toast) + '</div>' : '') + '</div>';
    var ne = root.querySelector('.main'); if (ne) ne.scrollTop = scrollTop;
    syncLogin();
  }

  var toastTimer = null;
  function toast(msg) {
    S.toast = msg; render();
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { S.toast = ''; render(); }, 3500);
  }
  async function busy(label, fn) {
    if (S.busy) return;
    S.busy = label; render();
    try { await fn(); } catch (e) { toast('Erreur : ' + (e && e.message ? e.message : e)); }
    S.busy = ''; render();
  }
  function findDev(mac) { return S.devices.filter(function (d) { return d.mac === mac; })[0]; }


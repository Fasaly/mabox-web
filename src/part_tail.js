  // --------------------------------------------------------------- actions
  function quiet(ms) { S.quietUntil = Date.now() + ms; S.alerts.offSince = 0; S.alerts.weakSince = 0; }

  function trackAlerts(st) {
    var A = S.alerts, now = Date.now();
    if (S.scan.running || now < S.quietUntil) { A.offSince = 0; A.weakSince = 0; return; }
    if (!st.connected) { if (!A.offSince) A.offSince = now; } else A.offSince = 0;
    if (st.connected && quality(st.sinr, st.rsrp).stars === 1) { if (!A.weakSince) A.weakSince = now; } else A.weakSince = 0;
  }

  // Relevé de 5 minutes : moyenne des lectures faites pendant le créneau
  var REC = { slot: 0 };
  function record(st) {
    if (S.scan.running || Date.now() < S.quietUntil) return;
    var slot = Math.floor(Date.now() / SLOT);
    if (REC.slot !== slot) { flushRec(); REC = { slot: slot, n: 0, on: 0, s: 0, sn: 0, p: 0, pn: 0, band: null, ant: '' }; }
    REC.n++; if (st.connected) REC.on++;
    if (st.sinr != null) { REC.s += st.sinr; REC.sn++; }
    if (st.rsrp != null) { REC.p += st.rsrp; REC.pn++; }
    if (st.band) REC.band = st.band;
    if (st.antenna) REC.ant = st.antenna;
    if (REC.n === 1 || REC.n % 20 === 0) flushRec();
  }
  function flushRec() {
    if (!REC.slot || !REC.n) return;
    HIST.add([REC.slot, REC.sn ? Math.round(REC.s / REC.sn * 10) : null, REC.pn ? Math.round(REC.p / REC.pn) : null,
      Math.round(REC.on / REC.n * 100), REC.band, REC.ant, S.native ? 'app' : 'web']);
  }

  async function refreshStatus() {
    if (!S.driver) return;
    try {
      var st = await S.driver.status();
      S.unreachable = 0;
      S.status = st;
      if (!st.loggedIn) { S.needLogin = true; await nativeAutoLogin(); return; }
      S.needLogin = false;
      trackAlerts(st); record(st);
    } catch (e) { S.unreachable++; }
  }
  // App Android : le mot de passe enregistré sert à se reconnecter tout seul (jamais en boucle)
  async function nativeAutoLogin() {
    if (!S.native || S.autoFailed || Date.now() - (S.autoAt || 0) < 60000) return;
    var c = null;
    try { c = JSON.parse(nat('getCredentials') || 'null'); } catch (e) {}
    if (!c || !c.p) return;
    S.autoAt = Date.now();
    var r = await FB.login(c.u || 'admin', c.p);
    if (r.ok) { S.needLogin = false; S.loginMsg = ''; try { S.status = await S.driver.status(); } catch (e) {} }
    else { S.autoFailed = true; S.loginMsg = r.msg; nat('credentialsRejected'); }
  }
  async function refreshDevices() {
    if (!S.driver || S.needLogin) return;
    try { S.devices = await S.driver.devices(); } catch (e) {}
    if (S.game.on && !S.scan.running) await keepGameLimits();
  }
  async function refreshLock() {
    if (!S.driver || S.needLogin) return;
    try { S.lock = await S.driver.lockInfo(); } catch (e) {}
  }
  async function refreshGuest() {
    if (!S.driver || S.needLogin || S.guestBusy) return;
    try { S.guest = await FB.guestInfo(); } catch (e) { S.guest = null; }
    S.guestChecked = true;
    if (resolvePending()) return;
    if (S.guest && !S.guest.on && S.guestUntil) setGuestUntil(0);
  }
  // Un réglage du Wi-Fi invité était en cours (le Wi-Fi de la box a redémarré) : est-il en place ?
  function resolvePending() {
    var p = S.guestPending;
    if (!p || !S.guest) return !!p;
    var g = S.guest;
    var done = p.action === 'on' ? g.on : p.action === 'off' ? !g.on : (g.ssid === p.ssid && g.pass === p.pass);
    if (done) {
      setPending(null);
      if (p.action === 'off') setGuestUntil(0);
      toast(p.action === 'on' ? 'Wi-Fi invité allumé.' : p.action === 'off' ? 'Wi-Fi invité éteint.' : 'Wi-Fi invité mis à jour : fais scanner le nouveau code.');
      return false;
    }
    if (Date.now() - p.at > 150000) {
      setPending(null);
      if (p.action === 'on') setGuestUntil(0);
      toast("La box n'a pas pris le réglage du Wi-Fi invité. Réessaie.");
      return false;
    }
    return true;
  }

  async function runScan() {
    var sc = S.scan = { running: true, step: 'Préparation…', progress: 0, results: [], best: null, done: false };
    render();
    if (!S.lock) await refreshLock();
    store.set('scan_prev', S.lock ? { active: S.lock.active, bands: S.lock.bands || [] } : { active: false, bands: [] });
    for (var i = 0; i < BANDS.length; i++) {
      sc.step = 'Test ' + (i + 1) + '/' + BANDS.length + ' : fréquence ' + bandLabel(BANDS[i]) + '…';
      sc.progress = i / BANDS.length; render();
      sc.results.push(await FB.measureBand(BANDS[i])); render();
    }
    var ok = sc.results.filter(function (r) { return r.available && (r.rsrp == null || r.rsrp > -112); });
    ok.sort(function (a, b) { return scoreOf(b) - scoreOf(a); });
    if (ok.length) {
      sc.best = ok[0].band; sc.step = 'On garde la meilleure : ' + bandLabel(sc.best) + '…'; sc.progress = 0.97; render();
      await FB.setBands('yes', [sc.best]); await FB.waitBand(sc.best, 45);
      sc.step = 'Terminé. Ta box est sur la meilleure antenne trouvée.';
    } else {
      sc.step = "Aucune fréquence nette : retour au mode automatique…"; render();
      await FB.setBands('no', BANDS); await FB.waitConnected(45);
      sc.step = 'Terminé : mode automatique.';
    }
    sc.running = false; sc.done = true; sc.progress = 1; quiet(60000);
    store.set('scan_prev', null);
    await refreshLock(); await refreshStatus(); render();
  }

  async function runSpeed() {
    if (S.speed.running) return;
    S.speed = { running: true, live: 0, result: null, ping: null }; render();
    var p = await Speed.ping();
    S.speed.ping = p;
    var last = 0;
    var r = await Speed.download(function (v) { S.speed.live = v; if (Date.now() - last > 400) { last = Date.now(); render(); } });
    S.speed.running = false; S.speed.result = r; S.speed.live = r;
    if (r > 0) HIST.addSpeed([Date.now(), Math.round(r * 10) / 10, p, 0]);
    render();
  }
  // Petite mesure automatique (toutes les 30 min, jamais en mode jeu)
  var autoRunning = false;
  async function autoSpeed() {
    if (!pref('auto_speed', true) || S.game.on || S.speed.running || S.scan.running || S.busy || autoRunning) return;
    if (!S.status || !S.status.connected || Date.now() - S.openedAt < 120000) return;
    var l = HIST.speeds(), lastAt = l.length ? l[l.length - 1][0] : 0;
    if (Date.now() - Math.max(lastAt, store.get('auto_try', 0)) < 30 * 60000) return;
    autoRunning = true; store.set('auto_try', Date.now());
    try {
      var p = await Speed.ping(), r = await Speed.download(null, 5000, 10e6);
      if (r > 0) HIST.addSpeed([Date.now(), Math.round(r * 10) / 10, p, 1]);
    } catch (e) {}
    autoRunning = false;
  }

  async function applyGameLimits() {
    var n = 0;
    var target = String(Math.max(1, Math.min(10000, Math.floor(S.game.kbps / 8))));
    for (var i = 0; i < S.devices.length; i++) {
      var d = S.devices[i];
      if (!d.online || d.excluded || isPick(d.mac) || !d.ip) continue;
      // déjà ralenti à la bonne vitesse : rien à faire ; sinon FB.limit remplace la règle
      if (FB.rules.some(function (r) { return r.ip === d.ip && r.down === target; })) { n++; continue; }
      if (await FB.limit(d, S.game.kbps)) n++;
    }
    return n;
  }
  var keeping = false;
  async function keepGameLimits() { if (keeping) return; keeping = true; try { await applyGameLimits(); } finally { keeping = false; } }

  async function toggleGame() {
    var g = S.game;
    if (g.busy) return;
    if (!g.on) {
      if (!g.picks.length) { if (S.tab !== 'game') { S.tab = 'game'; render(); } toast("Choisis d'abord l'appareil qui passe en premier."); return; }
      g.busy = true; g.step = 'Priorité à ' + pickNames() + '…'; render();
      await refreshDevices();
      for (var i = 0; i < S.devices.length; i++) { var d = S.devices[i]; if (isPick(d.mac) && FB.isLimited(d)) await FB.unlimit(d); }
      var n = await applyGameLimits();
      g.on = true; store.set('game_on', true); setPref('game_on', true);
      S.gameSince = Date.now(); store.set('game_since', S.gameSince);
      g.busy = false; g.step = ''; render();
      toast(n ? 'Mode jeu activé : ' + n + ' autre(s) appareil(s) ralenti(s).' : 'Mode jeu activé. Aucun autre appareil connecté.');
      S.speed.ping = await Speed.ping(); render();
    } else {
      g.busy = true; g.step = 'Retour à la normale…'; render();
      await FB.unlimitAllMine();
      g.on = false; store.set('game_on', false); setPref('game_on', false);
      S.gameSince = 0; store.set('game_since', 0);
      g.busy = false; g.step = ''; render();
      toast('Mode normal : tout le monde a de nouveau toute la vitesse.');
    }
  }
  // Choisir ou retirer un appareil ; si le mode jeu tourne, on ajuste tout de suite
  async function pick(d, activate) {
    var now = togglePick(d);
    render();
    if (S.game.on) {
      await busy('Un instant…', async function () {
        if (now) { if (FB.isLimited(d)) await FB.unlimit(d); }
        else if (d.online && d.ip && !d.excluded) await FB.limit(d, S.game.kbps);
        await refreshDevices();
      });
      if (!S.game.picks.length) await toggleGame();
      else toast(now ? d.name + ' passe en premier.' : d.name + ' est retiré du mode jeu.');
    } else if (now && activate) await toggleGame();
    else toast(now ? d.name + ' passera en premier en mode jeu.' : d.name + ' est retiré du mode jeu.');
  }

  // Recherche d'antenne coupée en route (page fermée) : la box est restée sur une fréquence de test.
  async function resumeScan() {
    var prev = store.get('scan_prev', null);
    if (!prev) return;
    store.set('scan_prev', null);
    quiet(90000);
    if (prev.active && prev.bands && prev.bands.length) await FB.setBands('yes', prev.bands);
    else await FB.setBands('no', BANDS);
    setTimeout(function () { toast("La recherche d'antenne avait été interrompue : j'ai remis le réglage d'avant."); }, 800);
  }

  // ---- Wi-Fi invité
  function setGuestUntil(ms) { S.guestUntil = ms; store.set('guest_until', ms); nat('guestSchedule', String(ms)); }
  async function relogin() {
    if (!S.native || S.autoFailed) return false;
    S.autoAt = 0;
    await nativeAutoLogin();
    return FB.loggedIn();
  }
  function loggedOutDuringWifi() {
    S.needLogin = true;
    S.loginMsg = 'Le Wi-Fi de la box a redémarré et elle t\'a déconnecté. Reconnecte-toi : MaBox vérifiera le Wi-Fi invité.';
  }
  // Réglage en cours, gardé en mémoire : si le téléphone perd la box (redémarrage du Wi-Fi),
  // MaBox rouverte affiche le QR code et termine la vérification.
  function setPending(p) { S.guestPending = p; store.set('guest_pending', p); }
  function getPending() { var p = store.get('guest_pending', null); return p && Date.now() - p.at < 15 * 60000 ? p : null; }
  function notVerified() { toast("Ton téléphone se reconnecte à la box : je vérifierai dès que possible."); }
  async function guestRun(label, fn) {
    if (S.guestBusy) return;
    S.guestBusy = label; quiet(90000); render();
    try { await fn(); } catch (e) { toast('La box a refusé ce réglage.'); }
    S.guestBusy = ''; render();
  }
  async function guestOn() {
    await guestRun('Allumage du Wi-Fi invité…', async function () {
      var g = S.guest || await FB.guestInfo();
      if (!g) { toast('Cette box ne propose pas de Wi-Fi invité.'); return; }
      var secure = FB.guestSecure(g), ssid = g.ssid || 'MaBox-Invites', pass = secure ? g.pass : newGuestPass();
      // Le QR code est connu avant même d'allumer : on l'affiche tout de suite et on le garde.
      setPending({ action: 'on', ssid: ssid, pass: pass, hidden: g.hideRaw === '1', at: Date.now() });
      setGuestUntil(S.guestDur ? Date.now() + S.guestDur : 0);
      render();
      if (!secure) {
        g = await FB.guestConfig(g, ssid, pass, relogin);
        if (g === 'logout') { S.guest = null; loggedOutDuringWifi(); return; }
        if (!g) { notVerified(); return; }
      }
      var r = await FB.guestSwitch(true, relogin);
      if (r === 'logout') { S.guest = null; loggedOutDuringWifi(); return; }
      if (!r) { notVerified(); return; }
      S.guest = r; setPending(null);
      toast('Wi-Fi invité allumé.');
    });
  }
  async function guestOff(auto) {
    await guestRun('Extinction du Wi-Fi invité…', async function () {
      setPending({ action: 'off', at: Date.now() });
      var r = await FB.guestSwitch(false, relogin);
      // Déconnectés : MaBox revérifiera après la reconnexion (et la minuterie reste en filet).
      if (r === 'logout') { S.guest = null; if (!S.guestUntil) setGuestUntil(Date.now()); loggedOutDuringWifi(); return; }
      if (!r) { if (!S.guestUntil) setGuestUntil(Date.now()); notVerified(); return; }
      S.guest = r; setPending(null); setGuestUntil(0);
      toast(auto ? 'Wi-Fi invité éteint : le temps est écoulé.' : 'Wi-Fi invité éteint.');
    });
  }
  // Nouveau nom ou nouveau mot de passe (le Wi-Fi de la box redémarre aussi)
  async function guestConfigure(ssid, pass, label) {
    var g = S.guest; if (!g) return;
    await guestRun(label, async function () {
      setPending({ action: 'config', ssid: ssid, pass: pass, hidden: g.hideRaw === '1', at: Date.now() });
      render();
      var r = await FB.guestConfig(g, ssid, pass, relogin);
      if (r === 'logout') { S.guest = null; loggedOutDuringWifi(); return; }
      if (!r) { notVerified(); return; }
      S.guest = r; setPending(null);
      toast('Wi-Fi invité mis à jour : fais scanner le nouveau code.');
    });
  }
  async function guestTick() {
    if (!S.driver || S.needLogin || !S.guestUntil || Date.now() < S.guestUntil || S.guestBusy) return;
    if (!S.guest) await refreshGuest();
    if (S.guest && S.guest.on) await guestOff(true);
    else if (S.guest) setGuestUntil(0);
  }

  // ---- rapport pour Orange
  function speedsIn(hours) { var m = Date.now() - hours * 3600000; return HIST.speeds().filter(function (x) { return x[0] >= m; }); }
  function orangeReport() {
    var hours = 168, rows = periodRows(hours), known = rows.filter(function (r) { return rowStars(r) != null; });
    var sp = speedsIn(hours), outs = outages(rows), hard = hardHours(byHour(rows)), st = S.status || {}, L = [];
    var first = rows.length ? new Date(rows[0][H_T] * SLOT) : new Date(Date.now() - hours * 3600000);
    L.push('Rapport de connexion de ma Flybox 4G Orange');
    L.push('Période : du ' + dateFull(first) + ' au ' + dateFull(new Date()));
    L.push('Relevés du signal : ' + rows.length + ' (un toutes les 5 minutes quand l\'application était active)');
    var ants = {};
    rows.forEach(function (r) { if (r[H_ANT]) { var k = r[H_ANT] + ' (bande ' + r[H_BAND] + ', ' + bandLabel(r[H_BAND]) + ')'; ants[k] = (ants[k] || 0) + 1; } });
    var ak = Object.keys(ants).sort(function (a, b) { return ants[b] - ants[a]; });
    if (ak.length) L.push('Antennes utilisées : ' + ak.slice(0, 3).map(function (k) { return k + ', ' + Math.round(ants[k] / rows.length * 100) + ' %'; }).join(' ; '));
    L.push('');
    var offMin = outs.reduce(function (a, o) { return a + o.slots * 5; }, 0);
    L.push('Coupures d\'internet : ' + outs.length + (outs.length ? ' (durée totale ' + dur(offMin) + ')' : ''));
    outs.slice(-12).forEach(function (o) { var a = new Date(o.from * SLOT), b = new Date(o.to * SLOT); L.push('- ' + dateFull(a) + ' à ' + hhmm(b) + ' (' + dur(o.slots * 5) + ')'); });
    if (known.length) {
      var c = [0, 0, 0, 0, 0]; known.forEach(function (r) { c[rowStars(r)]++; });
      var on = known.length - c[0] || 1;
      L.push('');
      L.push('Qualité du signal (hors coupures) : bonne ' + Math.round((c[3] + c[4]) / on * 100) + ' %, moyenne ' + Math.round(c[2] / on * 100) + ' %, faible ' + Math.round(c[1] / on * 100) + ' % du temps');
      var sn = known.filter(function (r) { return r[H_SINR] != null; }), rp = known.filter(function (r) { return r[H_RSRP] != null; });
      if (sn.length) L.push('Moyennes : SINR ' + fr(sn.reduce(function (a, r) { return a + r[H_SINR] / 10; }, 0) / sn.length, 1) + ' dB, RSRP ' +
        (rp.length ? Math.round(rp.reduce(function (a, r) { return a + r[H_RSRP]; }, 0) / rp.length) + ' dBm' : '—'));
      if (hard) L.push('Heures les plus difficiles : entre ' + hard[0] + ' h et ' + (hard[1] + 1) + ' h');
    }
    if (sp.length) {
      var v = sp.map(function (x) { return x[1]; });
      L.push('');
      L.push('Débit mesuré (test Cloudflare) : médiane ' + fr(median(v), 1) + ' Mbit/s, minimum ' + fr(Math.min.apply(null, v), 1) + ', maximum ' + fr(Math.max.apply(null, v), 1) + ', sur ' + sp.length + ' mesure(s)');
      sp.slice(-10).forEach(function (x) { L.push('- ' + dateFull(new Date(x[0])) + ' : ' + fr(x[1], 1) + ' Mbit/s' + (x[2] ? ', délai ' + x[2] + ' ms' : '')); });
    }
    if (st.antenna) {
      L.push('');
      L.push('En ce moment : antenne ' + st.antenna + ', bande ' + st.band + ', SINR ' + (st.sinr != null ? fr(st.sinr, 1) + ' dB' : '—') + ', RSRP ' + (st.rsrp != null ? st.rsrp + ' dBm' : '—') + ', internet ' + (st.connected ? 'connecté' : 'coupé'));
    }
    L.push('');
    L.push('Relevé automatiquement par l\'application MaBox.');
    return L.join('\n');
  }
  function historyCsv() {
    var hours = 168, lines = ['Date;Heure;Internet;Qualité;SINR (dB);RSRP (dBm);Bande;Antenne'];
    periodRows(hours).forEach(function (r) {
      var d = new Date(r[H_T] * SLOT), stv = rowStars(r);
      lines.push([p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear(), hhmm(d), r[H_ON] >= 50 ? 'oui' : 'non',
        stv == null ? '' : stv === 0 ? 'coupé' : quality(r[H_SINR] / 10, r[H_RSRP]).label, r[H_SINR] == null ? '' : fr(r[H_SINR] / 10, 1),
        r[H_RSRP] == null ? '' : r[H_RSRP], r[H_BAND] || '', r[H_ANT] || ''].join(';'));
    });
    lines.push('', 'Tests de vitesse', 'Date;Heure;Débit (Mbit/s);Délai (ms);Type');
    speedsIn(hours).forEach(function (x) {
      var d = new Date(x[0]);
      lines.push([p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear(), hhmm(d), fr(x[1], 1), x[2] || '', x[3] ? 'automatique' : 'manuel'].join(';'));
    });
    return '\ufeff' + lines.join('\r\n');
  }
  function downloadCsv() {
    var name = 'mabox-historique.csv', csv = historyCsv();
    if (nat('shareFile', name, csv) === true) return;
    try {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
      toast('Tableau enregistré dans tes téléchargements.');
    } catch (e) { toast("Ce navigateur ne permet pas d'enregistrer le fichier."); }
  }

  var PREF_DEFAULT = { alert_off: true, alert_weak: true, auto_speed: true, biometric: true };

  async function onAction(a) {
    var p = a.split(':'), k = p[0], v = p.slice(1).join(':');
    if (k === 'close') { hide(); return; }
    if (k === 'tab') {
      S.tab = v;
      if (v === 'history') HIST.all(true);
      render();
      if (v === 'devices' || v === 'game') { await refreshDevices(); render(); }
      if (v === 'guest') { await refreshGuest(); render(); }
      return;
    }
    if (k === 'showpast') { S.showPast = !S.showPast; render(); return; }
    if (k === 'showhidden') { S.showHidden = !S.showHidden; render(); return; }
    if (S.scan.running && /^(speed|home|auto|reboot|reconnect|guest-on|guest-off|guest-newpass|guest-rename|game)$/.test(k)) {
      toast("Attends la fin de la recherche d'antenne (quelques minutes).");
      return;
    }
    if (k === 'speed') { runSpeed(); return; }
    if (k === 'report') { S.modal = { type: 'report', text: report() }; render(); return; }
    if (k === 'hrange') { S.histRange = parseInt(v, 10); render(); return; }
    if (k === 'orange') { S.modal = { type: 'orange', text: orangeReport() }; render(); return; }
    if (k === 'pref') { setPref(v, !pref(v, PREF_DEFAULT[v])); render(); return; }
    if (k === 'hist-clear') { S.modal = { type: 'histclear' }; render(); return; }
    if (k === 'forget') { S.modal = { type: 'forget' }; render(); return; }
    if (k === 'retry') { nat('retry'); return; }
    if (!S.driver) return;
    if (k === 'scan') { if (S.tab !== 'antenna') { S.tab = 'antenna'; } if (!S.scan.running) runScan(); else render(); return; }
    if (k === 'reboot') { S.modal = { type: 'reboot' }; render(); return; }
    if (k === 'reconnect') {
      await busy('Reconnexion à Orange…', async function () {
        quiet(60000);
        var ok = await FB.reconnect(); await refreshStatus();
        toast(ok ? 'Internet est revenu.' : "Toujours pas d'internet. Essaie de redémarrer la box.");
      });
      return;
    }
    if (k === 'home') {
      await busy('Passage en mode Maison…', async function () {
        quiet(90000);
        var ok = (await FB.setBands('yes', [S.homeBand])) && (await FB.waitBand(S.homeBand, 45));
        if (!ok) { await FB.setBands('no', BANDS); await FB.waitConnected(45); }
        await refreshLock(); await refreshStatus();
        toast(ok ? 'Mode Maison : fréquence ' + bandLabel(S.homeBand) + ' gardée.' : 'La fréquence Maison ne capte pas ici : mode automatique.');
      });
      return;
    }
    if (k === 'auto') {
      await busy('Passage en mode automatique…', async function () {
        quiet(90000);
        await FB.setBands('no', BANDS); await FB.waitConnected(45); await refreshLock(); await refreshStatus();
        toast('Mode automatique : la box choisit seule son antenne.');
      });
      return;
    }
    if (k === 'homeband') { S.homeBand = parseInt(v, 10); store.set('home_band', S.homeBand); render(); return; }
    if (k === 'game') { toggleGame(); return; }
    if (k === 'kbps') {
      S.game.kbps = parseInt(v, 10); store.set('game_kbps', S.game.kbps); render();
      if (S.game.on) await busy('Nouvelle vitesse pour les autres…', async function () { await refreshDevices(); await applyGameLimits(); });
      return;
    }
    if (k === 'pickgame') { var d = findDev(v); if (d) await pick(d, false); return; }
    if (k === 'dev') {
      var dd = findDev(v); if (!dd) return;
      if (!dd.online && !dd.excluded && !unnamed(dd)) {
        var grp = S.devices.filter(function (x) { return !x.online && !x.excluded && !x.me && devName(x).toLowerCase() === devName(dd).toLowerCase(); });
        if (grp.length > 1) dd = Object.assign({}, dd, { group: grp });
      }
      S.modal = { type: 'dev', d: dd }; render(); return;
    }
    if (k === 'guestdur') { S.guestDur = parseInt(v, 10); setPref('guest_dur', S.guestDur); render(); return; }
    if (k === 'guest-on') { S.modal = { type: 'guestconfirm', act: 'on' }; render(); return; }
    if (k === 'guest-off') { S.modal = { type: 'guestconfirm', act: 'off' }; render(); return; }
    if (k === 'guest-more') { var base = S.guestUntil && S.guestUntil > Date.now() ? S.guestUntil : Date.now(); setGuestUntil(base + 30 * 60000); render(); toast("Le Wi-Fi invité s'éteindra à " + hhmm(new Date(S.guestUntil)) + '.'); return; }
    if (k === 'guest-newpass') { S.modal = { type: 'guestconfirm', act: 'newpass' }; render(); return; }
    if (k === 'guest-rename') { S.modal = { type: 'guestname', name: S.guest ? S.guest.ssid : '' }; render(); }
  }

  async function onModal(a) {
    var m = S.modal; if (!m) return;
    var d = m.d;
    if (a === 'bg' || a === 'close') { S.modal = null; render(); return; }
    if (a === 'copy') {
      var ta = root.querySelector('textarea');
      try { await navigator.clipboard.writeText(m.text); toast('Texte copié.'); }
      catch (e) { if (ta) { ta.focus(); ta.select(); try { document.execCommand('copy'); toast('Texte copié.'); } catch (e2) { toast('Sélectionne le texte et copie-le.'); } } }
      return;
    }
    if (a === 'share-report') { nat('shareText', m.text); return; }
    if (a === 'csv') { downloadCsv(); return; }
    if (a === 'ask-exclude') { S.modal = { type: 'exclude', d: d }; render(); return; }
    if (a === 'ask-delete') { S.modal = { type: 'delete', d: d }; render(); return; }
    if (a === 'ask-rename') { S.modal = { type: 'rename', d: d }; render(); return; }
    S.modal = null;
    if (a === 'game') { await pick(d, true); return; }
    if (a === 'guest-go') {
      if (m.act === 'on') guestOn();
      else if (m.act === 'off') guestOff(false);
      else if (m.act === 'newpass') guestConfigure(S.guest.ssid, newGuestPass(), 'Nouveau mot de passe…');
      return;
    }
    if (a === 'hide' || a === 'unhide') {
      var macs = (m.left || m.d.group || [m.d]).map(function (x) { return x.mac; });
      var hid = store.get('hidden', []).filter(function (x) { return macs.indexOf(x) < 0; });
      if (a === 'hide') hid = hid.concat(macs);
      store.set('hidden', hid); S.modal = null; render();
      toast(a === 'hide' ? devName(m.d) + ' est masqué dans MaBox.' : devName(m.d) + ' est de nouveau affiché.');
      return;
    }
    if (a === 'do-forget') { nat('forgetCredentials'); render(); toast('Mot de passe oublié sur ce téléphone.'); return; }
    if (a === 'do-histclear') { HIST.clear(); render(); toast('Historique effacé.'); return; }
    if (a === 'do-reboot') { await busy('Redémarrage…', async function () { quiet(240000); await FB.reboot(); toast('La box redémarre. Elle revient dans 1 à 2 minutes.'); }); return; }
    await busy('Un instant…', async function () {
      var ok, r;
      if (a === 'limit') { ok = await FB.limit(d, S.game.kbps); toast(ok ? d.name + ' est ralenti.' : 'La box a refusé ce réglage.'); }
      else if (a === 'unlimit') { ok = await FB.unlimit(d); toast(ok ? d.name + ' a de nouveau toute la vitesse.' : 'La box a refusé ce réglage.'); }
      else if (a === 'internet-off') { ok = await FB.setInternet(d, false); toast(ok ? 'Internet coupé pour ' + d.name + '.' : 'La box a refusé ce réglage.'); }
      else if (a === 'internet-on') { ok = await FB.setInternet(d, true); toast(ok ? d.name + ' a de nouveau internet.' : 'La box a refusé ce réglage.'); }
      else if (a === 'allow') { r = await FB.setExcluded(d, false); toast(r.ok ? d.name + ' peut de nouveau se connecter.' : r.msg); }
      else if (a === 'do-exclude') { r = await FB.setExcluded(d, true); toast(r.ok ? d.name + ' est exclu du Wi-Fi.' : r.msg); }
      else if (a === 'do-delete') {
        var targets = d.group && d.group.length > 1 ? d.group : [d], n = 0, left = [];
        if (d.online && !d.excluded) {
          // La box ne supprime que les appareils hors ligne : on l'exclut d'abord, puis on attend qu'il parte.
          r = await FB.setExcluded(d, true); if (!r.ok) { toast(r.msg); return; }
          S.busy = 'Attente de la déconnexion de ' + devName(d) + '…'; render();
          await FB.waitOffline(d.mac, 24);
        }
        for (var gi = 0; gi < targets.length; gi++) {
          if (await FB.remove(targets[gi])) { n++; if (isPick(targets[gi].mac)) togglePick(targets[gi]); }
          else left.push(targets[gi]);
        }
        if (!left.length) toast(devName(d) + ' est supprimé' + (targets.length > 1 ? ' (' + n + ' entrées).' : '.'));
        else {
          store.set('del_refused', true);
          S.modal = { type: 'cantdelete', d: d, left: left, some: n };
        }
      }
      await refreshDevices();
    });
  }

  async function onSubmit(form) {
    var f = form.getAttribute('data-f');
    if (f === 'rename') {
      var m = S.modal, name = form.querySelector('[name=name]').value.trim();
      S.modal = null;
      if (!name) { render(); return; }
      await busy('Renommage…', async function () {
        var ok = await FB.rename(m.d, name);
        toast(ok ? 'Nouveau nom : ' + name : 'La box a refusé le nouveau nom.');
        await refreshDevices();
      });
    } else if (f === 'guestname') {
      var raw = form.querySelector('[name=name]').value, nm = cleanSsid(raw);
      S.modal = null;
      if (!S.guest) { render(); return; }
      if (!nm) { render(); toast('Choisis un nom avec des lettres ou des chiffres.'); return; }
      await guestConfigure(nm, S.guest.pass, 'Renommage du Wi-Fi invité…');
    }
  }

  function report() {
    var fp = S.fp || {};
    return ['Fiche MaBox ' + VERSION, 'Adresse : ' + fp.host, 'Titre : ' + fp.title, 'Chemin : ' + fp.path,
      'Famille : ' + fp.family, 'Détails : ' + fp.details, 'Navigateur : ' + navigator.userAgent].join('\n');
  }

  root.addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== root && !(el.getAttribute && (el.getAttribute('data-a') || el.getAttribute('data-m')))) el = el.parentNode;
    if (!el || el === root || !el.getAttribute) return;
    var m = el.getAttribute('data-m');
    if (m) {
      if (m === 'bg' && e.target !== el) return; // clic dans la fenêtre, pas sur le fond
      e.preventDefault(); onModal(m); return;
    }
    var a = el.getAttribute('data-a');
    if (a && !el.disabled) { e.preventDefault(); onAction(a); }
  });
  root.addEventListener('submit', function (e) { e.preventDefault(); onSubmit(e.target); });

  // ------------------------------------------------------------ cycle de vie
  var poll = null, tick = 0;
  function editing() {
    var ae = root.activeElement;
    return !!S.modal || (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA'));
  }
  function startPoll() {
    if (poll) return;
    poll = setInterval(async function () {
      if (!S.driver) return;
      if (S.scan.running || S.busy || S.guestBusy) return;
      await refreshStatus();
      if (host.style.display !== 'none') {
        if (tick % 4 === 0) await refreshDevices();
        if (tick % 10 === 0) await refreshLock();
        if ((S.guestPending && tick % 2 === 0) || (tick % 20 === 0 && S.tab === 'guest')) await refreshGuest();
        if (S.game.on && tick % 3 === 0 && !S.speed.running) S.speed.ping = await Speed.ping();
      }
      if (tick % 5 === 0) { await guestTick(); autoSpeed(); }
      tick++;
      if (!editing() && host.style.display !== 'none') render();
    }, 3000);
  }

  // Bouton pour revenir à MaBox quand on regarde la page de la box
  var pillHost = null;
  function showPill() {
    if (!pillHost) {
      pillHost = document.createElement('div');
      var pr = pillHost.attachShadow ? pillHost.attachShadow({ mode: 'open' }) : pillHost;
      pr.innerHTML = '<style>:host{all:initial}.pill{position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom) + 18px);z-index:2147483647;display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:12px 18px;background:' + C.or + ';color:#1A1500;font:800 15px "MB Manrope",system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.35);cursor:pointer}</style>' +
        '<button class="pill" aria-label="Revenir à MaBox">' + svg('wifi', 18) + 'MaBox</button>';
      pr.querySelector('button').addEventListener('click', show);
      document.documentElement.appendChild(pillHost);
    }
    pillHost.style.display = '';
  }
  function hide() {
    flushRec();
    host.style.display = 'none';
    syncLogin();
    document.documentElement.style.overflow = '';
    showPill();
  }
  function show() {
    if (pillHost) pillHost.style.display = 'none';
    host.style.display = '';
    document.documentElement.style.overflow = 'hidden';
    render();
  }
  // Bouton « retour » d'Android
  function back() {
    if (host.style.display === 'none') { show(); return true; }
    if (S.modal) { S.modal = null; render(); return true; }
    var home = S.away ? 'history' : 'home';
    if (S.tab !== home) { S.tab = home; render(); return true; }
    return false;
  }
  window.__MABOX__ = { show: show, hide: hide, back: back };
  window.addEventListener('pagehide', flushRec);
  document.addEventListener('visibilitychange', function () { if (document.hidden) flushRec(); });

  S.openedAt = Date.now();
  show();
  (async function init() {
    if (S.native) Object.keys(PREF_DEFAULT).concat(['game_on']).forEach(function (k) { nat('setPref', k, String(k === 'game_on' ? S.game.on : pref(k, PREF_DEFAULT[k]))); });
    if (S.native && location.protocol === 'file:') { S.away = true; S.tab = 'history'; S.ready = true; render(); return; }
    S.guestPending = getPending();
    if (S.guestPending) S.tab = 'guest';
    var det = await detect();
    S.driver = det.driver; S.fp = det.fp;
    if (S.native && !S.driver) { S.away = true; S.tab = 'history'; S.ready = true; render(); return; }
    if (S.driver) {
      await refreshStatus();
      if (!S.needLogin) { await resumeScan(); await refreshLock(); await refreshDevices(); await refreshGuest(); }
    }
    S.ready = true; render();
    startPoll();
    guestTick();
  })();
})();

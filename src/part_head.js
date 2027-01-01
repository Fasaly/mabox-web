/*!
 * MaBox — version « favori magique » (sans installation).
 * S'affiche par-dessus la page d'administration de la box, dans Safari ou tout navigateur.
 * Contrôle complet : Flybox 4G Orange (logiciel Tozed « reqproc »).
 * Autres box : mode universel (vitesse, délai, fiche du modèle).
 */
(function () {
  'use strict';
  // Favori touché sur la page d'installation : on confirme simplement qu'il marche.
  if (/(^|\.)github\.io$/.test(location.hostname) && typeof window.maboxInstalled === 'function') { window.maboxInstalled(); return; }
  if (window.__MABOX__) { window.__MABOX__.show(); return; }

  var VERSION = '1.2';
  var RULE_TAG = 'MaBox';

  // ------------------------------------------------------------------ outils
  function utf8(s) { return unescape(encodeURIComponent(s)); }
  function b64(s) { return btoa(utf8(s)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) { var n = parseFloat(v); return isNaN(n) ? null : n; }

  // SHA-256 (crypto.subtle n'existe pas sur une page http://)
  function sha256(str) {
    var ascii = utf8(str);
    function r(v, a) { return (v >>> a) | (v << (32 - a)); }
    var mp = Math.pow, mw = mp(2, 32), res = '', w = [], L = ascii.length * 8, h = [], k = [], pc = 0, ic = {}, i, j;
    for (var c = 2; pc < 64; c++) {
      if (!ic[c]) { for (i = 0; i < 313; i += c) ic[i] = c; h[pc] = (mp(c, 0.5) * mw) | 0; k[pc++] = (mp(c, 1 / 3) * mw) | 0; }
    }
    h = h.slice(0, 8);
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) { j = ascii.charCodeAt(i); w[i >> 2] |= j << ((3 - i) % 4) * 8; }
    w[w.length] = ((L / mw) | 0); w[w.length] = L;
    for (j = 0; j < w.length;) {
      var W = w.slice(j, j += 16), oh = h;
      h = h.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = W[i - 15], w2 = W[i - 2], a = h[0], e = h[4];
        var t1 = h[7] + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & h[5]) ^ ((~e) & h[6])) + k[i] +
          (W[i] = (i < 16) ? W[i] : (W[i - 16] + (r(w15, 7) ^ r(w15, 18) ^ (w15 >>> 3)) + W[i - 7] + (r(w2, 17) ^ r(w2, 19) ^ (w2 >>> 10))) | 0);
        var t2 = (r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
        h = [(t1 + t2) | 0].concat(h);
        h[4] = (h[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) h[i] = (h[i] + oh[i]) | 0;
    }
    for (i = 0; i < 8; i++) for (j = 3; j + 1; j--) { var b = (h[i] >> (j * 8)) & 255; res += ((b < 16) ? 0 : '') + b.toString(16); }
    return res;
  }

  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('mabox_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('mabox_' + k, JSON.stringify(v)); } catch (e) {} }
  };

  // --------------------------------------------- pont avec l'app Android
  // Dans l'app Android, window.MaBoxNative existe : identifiants chiffrés, historique
  // partagé avec la surveillance en arrière-plan, partage, notifications.
  var NATIVE = (function () { try { return window.MaBoxNative || null; } catch (e) { return null; } })();
  function nat(name, a, b) {
    if (!NATIVE || typeof NATIVE[name] !== 'function') return undefined;
    try {
      // Appel direct (les méthodes Java du pont Android n'aiment pas toujours .apply)
      var n = arguments.length - 1;
      return n === 0 ? NATIVE[name]() : n === 1 ? NATIVE[name](a) : NATIVE[name](a, b);
    } catch (e) { return undefined; }
  }
  function pref(k, d) {
    var v = nat('getPref', k);
    if (typeof v === 'string' && v !== '') { try { return JSON.parse(v); } catch (e) { return v; } }
    return store.get('pref_' + k, d);
  }
  function setPref(k, v) { store.set('pref_' + k, v); nat('setPref', k, String(v)); }

  // ------------------------------------------------------------ historique
  // Un relevé par créneau de 5 minutes :
  // [créneau, SINR x10, RSRP, % du temps avec internet, bande, antenne, source]
  var SLOT = 300000, KEEP_SLOTS = 14 * 288;
  var H_T = 0, H_SINR = 1, H_RSRP = 2, H_ON = 3, H_BAND = 4, H_ANT = 5;
  var HIST = {
    _rows: null, _at: 0,
    all: function (force) {
      if (!force && HIST._rows && Date.now() - HIST._at < 60000) return HIST._rows;
      var rows, raw = nat('histGet');
      if (typeof raw === 'string') { try { rows = JSON.parse(raw); } catch (e) { rows = []; } }
      else rows = store.get('hist', []);
      rows = (rows || []).filter(function (r) { return r && typeof r[0] === 'number'; });
      rows.sort(function (a, b) { return a[0] - b[0]; });
      HIST._rows = rows; HIST._at = Date.now();
      return rows;
    },
    add: function (row) {
      if (HIST._rows) {
        HIST._rows = HIST._rows.filter(function (r) { return r[0] !== row[0]; });
        HIST._rows.push(row);
      }
      if (nat('histAdd', JSON.stringify(row)) === true) return;
      var min = Math.floor(Date.now() / SLOT) - KEEP_SLOTS;
      var h = store.get('hist', []).filter(function (r) { return r[0] >= min && r[0] !== row[0]; });
      h.push(row); store.set('hist', h);
    },
    speeds: function () {
      var raw = nat('speedGet');
      if (typeof raw === 'string') { try { return JSON.parse(raw) || []; } catch (e) { return []; } }
      return store.get('speeds', []);
    },
    addSpeed: function (row) { // [heure en ms, Mbit/s, délai ms, automatique 0/1]
      if (nat('speedAdd', JSON.stringify(row)) === true) return;
      var l = store.get('speeds', []); l.push(row); store.set('speeds', l.slice(-300));
    },
    clear: function () { nat('histClear'); store.set('hist', []); store.set('speeds', []); HIST._rows = []; }
  };

  function rowStars(r) { // 0 = pas d'internet, 1 à 4 = qualité, null = inconnu
    if (r[H_ON] != null && r[H_ON] < 50) return 0;
    if (r[H_SINR] == null) return null;
    return quality(r[H_SINR] / 10, r[H_RSRP]).stars;
  }
  function since(hours) { return Math.floor((Date.now() - hours * 3600000) / SLOT); }
  function periodRows(hours) { var m = since(hours); return HIST.all().filter(function (r) { return r[H_T] >= m; }); }

  function byHour(rows) {
    var out = [];
    for (var i = 0; i < 24; i++) out.push({ n: 0, sum: 0, q: 0, off: 0 });
    rows.forEach(function (r) {
      var h = new Date(r[H_T] * SLOT).getHours(), st = rowStars(r), o = out[h];
      if (st == null) return;
      o.n++;
      if (st === 0) o.off++; else { o.sum += st; o.q++; }
    });
    out.forEach(function (o) { o.avg = o.q ? o.sum / o.q : null; o.offRate = o.n ? o.off / o.n : 0; });
    return out;
  }
  // Plages consécutives où test(relevé) est vrai
  function runs(rows, test) {
    var res = [], cur = null;
    rows.forEach(function (r) {
      if (test(r)) {
        // un trou de 10 min au plus entre deux relevés identiques compte dans la même plage
        if (cur && r[H_T] <= cur.to + 2) { cur.to = r[H_T] + 1; cur.slots = cur.to - cur.from; }
        else { cur = { from: r[H_T], to: r[H_T] + 1, slots: 1 }; res.push(cur); }
      } else cur = null;
    });
    return res;
  }
  function outages(rows) { return runs(rows, function (r) { return rowStars(r) === 0; }); }
  function weakRuns(rows) { return runs(rows, function (r) { return rowStars(r) === 1; }); }
  function median(a) { if (!a.length) return null; var b = a.slice().sort(function (x, y) { return x - y; }); var m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  // La plage horaire la plus difficile (au moins 1 h, signal nettement sous la moyenne)
  function hardHours(hours) {
    var known = hours.filter(function (h) { return h.n >= 2; });
    if (known.length < 6) return null;
    function bad(h) { return h.n >= 2 && ((h.avg != null && h.avg < 2.6) || h.offRate > 0.1); }
    var best = null, i = 0;
    while (i < 24) {
      if (bad(hours[i])) { var j = i; while (j + 1 < 24 && bad(hours[j + 1])) j++; if (!best || (j - i) > (best[1] - best[0])) best = [i, j]; i = j + 1; }
      else i++;
    }
    return best; // [heure de début, heure de fin] inclusives
  }

  var JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function hhmm(d) { return p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  function dayLabel(d) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var x = new Date(d); x.setHours(0, 0, 0, 0);
    var diff = Math.round((today - x) / 86400000);
    if (diff === 0) return "aujourd'hui";
    if (diff === 1) return 'hier';
    return JOURS[d.getDay()] + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()];
  }
  function dateFull(d) { return p2(d.getDate()) + '/' + p2(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + hhmm(d); }
  function dur(min) {
    min = Math.max(1, Math.round(min));
    if (min < 60) return min + ' min';
    var h = Math.floor(min / 60), m = min % 60;
    return h + ' h' + (m ? ' ' + p2(m) : '');
  }

  function fmtRate(bps) { // octets/s
    var m = bps * 8 / 1e6;
    if (m >= 10) return m.toFixed(0) + ' Mbit/s';
    if (m >= 0.1) return m.toFixed(1) + ' Mbit/s';
    return Math.round(bps * 8 / 1000) + ' kbit/s';
  }
  function fmtBytes(b) {
    if (b >= 1e9) return (b / 1e9).toFixed(1) + ' Go';
    if (b >= 1e6) return Math.round(b / 1e6) + ' Mo';
    if (b >= 1e3) return Math.round(b / 1e3) + ' Ko';
    return b + ' o';
  }

  var BANDS = [3, 7, 20, 38, 40, 41];
  function bandLabel(b) {
    return ({ 3: '1800 MHz', 7: '2600 MHz (FDD)', 20: '800 MHz', 38: '2600 MHz', 40: '2300 MHz', 41: '2500 MHz' })[b] || (b ? 'Bande ' + b : '—');
  }
  function bandNick(b) { return b === 20 ? 'Longue portée' : b === 3 ? 'Polyvalente' : b ? 'Haut débit' : ''; }
  function bandListParam(list) {
    var bytes = [0, 0, 0, 0, 0, 0, 0, 0];
    list.forEach(function (b) { var bit = b - 1; bytes[Math.floor(bit / 8)] |= (1 << (bit % 8)); });
    return bytes.join(',');
  }
  function quality(sinr, rsrp) {
    if (sinr == null) return { label: '—', stars: 0, color: '#9A9FB0' };
    var q = sinr >= 13 ? 4 : sinr >= 8 ? 3 : sinr >= 3 ? 2 : 1;
    if (rsrp != null && rsrp < -110 && q > 1) q = 1;
    else if (rsrp != null && rsrp < -103 && q > 2) q = 2;
    return [null,
      { label: 'Faible', stars: 1, color: '#FF5C6C' },
      { label: 'Moyen', stars: 2, color: '#FFC857' },
      { label: 'Bon', stars: 3, color: '#3DDC97' },
      { label: 'Excellent', stars: 4, color: '#3DDC97' }][q];
  }
  function scoreOf(r) {
    if (!r.available || r.sinr == null) return -1;
    var s = Math.max(-10, Math.min(25, r.sinr)), q = Math.max(-20, Math.min(-3, r.rsrq == null ? -12 : r.rsrq)),
      p = Math.max(-120, Math.min(-60, r.rsrp == null ? -110 : r.rsrp));
    return (s + 10) / 35 * 60 + (q + 20) / 17 * 25 + (p + 120) / 60 * 15;
  }

  // ------------------------------------------------------ test de vitesse
  var Speed = {
    ping: async function () {
      var t = [];
      for (var i = 0; i < 4; i++) {
        try {
          var t0 = performance.now();
          await fetch('https://speed.cloudflare.com/__down?bytes=0&r=' + Math.random(), { cache: 'no-store', mode: 'cors' });
          t.push(performance.now() - t0);
        } catch (e) {}
      }
      if (!t.length) return null;
      t.sort(function (a, b) { return a - b; });
      return Math.round(t[0]); // le meilleur essai (sans le temps d'ouverture de la connexion)
    },
    download: async function (onLive, maxMs, maxBytes, streams) {
      var start = performance.now(), end = start + (maxMs || 8000), total = 0, cap = maxBytes || 1e12, failed = 0;
      async function one() {
        while (performance.now() < end && total < cap) {
          try {
            var want = Math.min(25000000, Math.max(100000, cap - total));
            var r = await fetch('https://speed.cloudflare.com/__down?bytes=' + want + '&r=' + Math.random(), { cache: 'no-store', mode: 'cors' });
            if (!r.body || !r.body.getReader) { var buf = await r.arrayBuffer(); total += buf.byteLength; continue; }
            var rd = r.body.getReader();
            while (performance.now() < end && total < cap) {
              var x = await rd.read();
              if (x.done) break;
              total += x.value.length;
              var s = (performance.now() - start) / 1000;
              if (s > 0.4 && onLive) onLive(total * 8 / s / 1e6);
            }
            try { rd.cancel(); } catch (e) {}
          } catch (e) { failed++; return; }
        }
      }
      var jobs = [];
      for (var i = 0; i < (streams || 3); i++) jobs.push(one());
      await Promise.all(jobs);
      var secs = (performance.now() - start) / 1000;
      return secs > 0 ? total * 8 / secs / 1e6 : 0;
    }
  };

  // ------------------------------------------------ pilote Flybox (reqproc)
  var postQueue = Promise.resolve();
  var FB = {
    id: 'flybox',
    name: 'Flybox 4G Orange',
    get: async function (cmds) {
      var q = 'isTest=false&multi_data=1&cmd=' + encodeURIComponent(cmds.join(',')) + '&_=' + Date.now();
      var r = await fetch('/reqproc/proc_get?' + q, { cache: 'no-store', credentials: 'same-origin' });
      return r.json();
    },
    single: async function (cmd, extra) {
      var q = 'isTest=false&cmd=' + encodeURIComponent(cmd);
      if (extra) Object.keys(extra).forEach(function (k) { q += '&' + encodeURIComponent(k) + '=' + encodeURIComponent(extra[k]); });
      var r = await fetch('/reqproc/proc_get?' + q + '&_=' + Date.now(), { cache: 'no-store', credentials: 'same-origin' });
      return r.json();
    },
    post: function (fields) {
      var job = postQueue.then(async function () {
        var all = { isTest: 'false' };
        Object.keys(fields).forEach(function (k) { all[k] = fields[k]; });
        try { var t = await FB.single('get_token'); if (t && t.token) all.CSRFToken = sha256(t.token); } catch (e) {}
        var body = Object.keys(all).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(all[k]); }).join('&');
        var r = await fetch('/reqproc/proc_post', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;' }, body: body
        });
        var txt = await r.text();
        try { return JSON.parse(txt); } catch (e) { return {}; }
      });
      postQueue = job.catch(function () {});
      return job;
    },
    loggedIn: async function () {
      try { return (await FB.get(['loginfo'])).loginfo === 'ok'; } catch (e) { return false; }
    },
    login: async function (user, pass) {
      var r1 = await FB.post({ goformId: 'GET_RANDOM_LOGIN' });
      var random = r1.random_login;
      if (!random || r1.result === 'failure') random = (await FB.single('get_random_login')).random_login || '';
      var r = await FB.post({ goformId: 'LOGIN', username: b64(user), password: b64(random + sha256(pass)) });
      if (String(r.result) === '0') {
        try { await FB.single('set_token', { token: Date.now() }); } catch (e) {}
        if (await FB.loggedIn()) return { ok: true };
        return { ok: false, msg: 'La box a refusé la connexion.' };
      }
      var info = {};
      try { info = await FB.get(['psw_fail_num_str', 'login_lock_time']); } catch (e) {}
      if (info.psw_fail_num_str === '0' && info.login_lock_time && info.login_lock_time !== '-1')
        return { ok: false, msg: "Trop d'essais : la box bloque la connexion pendant " + info.login_lock_time + ' secondes.' };
      if (info.psw_fail_num_str) return { ok: false, msg: 'Mot de passe incorrect (' + info.psw_fail_num_str + ' essai(s) restant(s)).' };
      return { ok: false, msg: 'Mot de passe incorrect.' };
    },
    status: async function () {
      var j = await FB.get(['loginfo', 'ppp_status', 'network_type', 'lte_band', 'lte_enodebid', 'lte_rsrp', 'lte_rsrq',
        'lte_sinr', 'CQI', 'sta_count', 'realtime_rx_thrpt', 'realtime_tx_thrpt', 'monthly_rx_bytes', 'monthly_tx_bytes', 'tz_version']);
      return {
        loggedIn: j.loginfo === 'ok',
        connected: j.ppp_status === 'ppp_connected',
        band: num(j.lte_band), antenna: j.lte_enodebid || '',
        rsrp: num(j.lte_rsrp), rsrq: num(j.lte_rsrq), sinr: num(j.lte_sinr),
        down: num(j.realtime_rx_thrpt) || 0, up: num(j.realtime_tx_thrpt) || 0,
        devices: num(j.sta_count) || 0,
        month: (num(j.monthly_rx_bytes) || 0) + (num(j.monthly_tx_bytes) || 0),
        model: j.tz_version || ''
      };
    },
    lockInfo: async function () {
      var j = await FB.post({ multi_data: '1', goformId: 'TZ_GET_LOCK_BAND' });
      return { active: j.band_state === 'yes', bands: BANDS.filter(function (b) { return j['band' + b] === '1'; }) };
    },
    setBands: async function (state, bands) {
      var j = await FB.post({
        goformId: 'TZ_SET_LOCK_BAND', band_state: state, band_list: bandListParam(bands),
        tds_list: '0,0', wcdma_list: '129,0,0', gsm_list: '96', zeact: '2'
      });
      return String(j.result) === '0';
    },
    waitBand: async function (band, secs) {
      for (var i = 0; i < secs; i++) {
        await sleep(1000);
        try { var j = await FB.get(['ppp_status', 'lte_band']); if (j.ppp_status === 'ppp_connected' && String(j.lte_band) === String(band)) return true; } catch (e) {}
      }
      return false;
    },
    waitConnected: async function (secs) {
      for (var i = 0; i < secs; i++) {
        await sleep(1000);
        try { if ((await FB.get(['ppp_status'])).ppp_status === 'ppp_connected') return true; } catch (e) {}
      }
      return false;
    },
    measureBand: async function (band) {
      if (!(await FB.setBands('yes', [band]))) return { band: band, available: false };
      if (!(await FB.waitBand(band, 35))) return { band: band, available: false };
      await sleep(3000);
      var rp = [], rq = [], sn = [], ant = '';
      for (var i = 0; i < 6; i++) {
        try {
          var j = await FB.get(['lte_band', 'lte_enodebid', 'lte_rsrp', 'lte_rsrq', 'lte_sinr']);
          if (String(j.lte_band) === String(band)) {
            if (num(j.lte_rsrp) != null) rp.push(num(j.lte_rsrp));
            if (num(j.lte_rsrq) != null) rq.push(num(j.lte_rsrq));
            if (num(j.lte_sinr) != null) sn.push(num(j.lte_sinr));
            if (j.lte_enodebid) ant = j.lte_enodebid;
          }
        } catch (e) {}
        await sleep(2000);
      }
      function avg(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
      if (!sn.length) return { band: band, available: false };
      return { band: band, available: true, antenna: ant, rsrp: avg(rp), rsrq: avg(rq), sinr: avg(sn) };
    },
    devices: async function () {
      var online = {}, all = {}, me = {};
      try { me = await FB.get(['user_ip_addr', 'client_mac_address']); } catch (e) {}
      try {
        var st = (await FB.single('station_list')).station_list || [];
        st.forEach(function (o) {
          var mac = String(o.mac_addr || '').toLowerCase(); if (!mac) return;
          online[mac] = { name: o.hostname || mac, mac: mac, raw: String(o.mac_addr), ip: o.ip_addr || '', online: true, wired: String(o.dev_type).toLowerCase() !== 'wifi' };
          all[mac] = online[mac];
        });
      } catch (e) {}
      var black = [];
      try {
        var acl = await FB.get(['ACL_mode', 'wifi_mac_black_list']);
        black = String(acl.wifi_mac_black_list || '').split(';').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
      } catch (e) {}
      try {
        var dl = (await FB.single('deviceList_manage')).deviceList_manage || [];
        dl.forEach(function (o) {
          var mac = String(o.macAddress || '').toLowerCase(); if (!mac) return;
          var k = online[mac];
          all[mac] = {
            // « raw » : l'adresse exactement comme la box l'écrit (la page officielle la renvoie telle quelle)
            name: o.deviceName || (k && k.name) || mac, mac: mac, raw: String(o.macAddress), ip: (k && k.ip) || o.ip || '',
            online: !!k || o.isOnline === '1', wired: k ? k.wired : o.type === '1', blocked: o.enable === '0'
          };
        });
      } catch (e) {}
      black.forEach(function (mac) { if (!all[mac]) all[mac] = { name: mac, mac: mac, ip: '', online: false, wired: false }; });
      var myIp = me.user_ip_addr || '', myMac = String(me.client_mac_address || '').toLowerCase();
      var list = Object.keys(all).map(function (k) {
        var d = all[k];
        d.excluded = black.indexOf(d.mac) >= 0;
        d.me = (myMac && d.mac === myMac) || (myIp && d.ip === myIp);
        return d;
      });
      await FB.rateRules();
      list.sort(function (a, b) { return (b.me - a.me) || (b.online - a.online) || a.name.localeCompare(b.name); });
      return list;
    },
    rules: [],
    rateRules: async function () {
      var cmds = ['RateLimitEnable']; for (var i = 0; i < 10; i++) cmds.push('RateLimitRules_' + i);
      try {
        var j = await FB.get(cmds), list = [];
        for (i = 0; i < 10; i++) {
          var raw = j['RateLimitRules_' + i]; if (!raw) continue;
          var p = raw.split(',');
          list.push({ index: i, ip: p[0] || '', down: p[1] || '', up: p[2] || '', comment: p[3] || '' });
        }
        FB.rules = list; FB.rateOn = j.RateLimitEnable === '1';
      } catch (e) {}
      return FB.rules;
    },
    isLimited: function (d) { return !!d.ip && FB.rules.some(function (r) { return r.ip === d.ip; }); },
    delRules: async function (rules) {
      if (!rules.length) return true;
      await FB.post({ goformId: 'DEL_RATE_LIMIT', delete_id: rules.map(function (r) { return r.index; }).join(';') + ';' });
      var left = await FB.rateRules();
      return rules.every(function (r) { return !left.some(function (x) { return x.ip === r.ip; }); });
    },
    limit: async function (d, kbps) { // kbit/s -> Ko/s pour la box
      if (!d.ip) return false;
      var downKB = Math.max(1, Math.min(10000, Math.floor(kbps / 8))), upKB = Math.max(32, Math.min(10000, Math.floor(kbps / 16)));
      var rules = await FB.rateRules(), same = rules.filter(function (r) { return r.ip === d.ip; });
      if (same.length) {
        if (same.some(function (r) { return r.down === String(downKB); })) return true;
        await FB.delRules(same); rules = await FB.rateRules();
      }
      if (rules.length >= 10) return false;
      if (!FB.rateOn) await FB.post({ goformId: 'ADD_RATE_LIMIT', RateLimitEnable: '1' });
      await FB.post({ goformId: 'ADD_RATE_LIMIT', ip_address: d.ip, download_speed: String(downKB), upload_speed: String(upKB), comment: RULE_TAG });
      return (await FB.rateRules()).some(function (r) { return r.ip === d.ip; });
    },
    unlimit: async function (d) {
      var ok = await FB.delRules((await FB.rateRules()).filter(function (r) { return r.ip === d.ip; }));
      if (ok && !FB.rules.length) await FB.post({ goformId: 'ADD_RATE_LIMIT', RateLimitEnable: '0' });
      return ok;
    },
    unlimitAllMine: async function () {
      var ok = await FB.delRules((await FB.rateRules()).filter(function (r) { return r.comment === RULE_TAG; }));
      if (ok && !FB.rules.length) await FB.post({ goformId: 'ADD_RATE_LIMIT', RateLimitEnable: '0' });
      return ok;
    },
    setInternet: async function (d, allowed) {
      var j = await FB.post({ goformId: 'ORANGE_SET_DEVICE_SWITCH', macAddress: d.raw || d.mac, enable: allowed ? '1' : '0', deviceName: '' });
      return j.result === 'success';
    },
    setExcluded: async function (d, excluded) {
      var acl = await FB.get(['ACL_mode', 'wifi_mac_black_list']);
      if (acl.ACL_mode === '1') return { ok: false, msg: 'Ta box est en « liste blanche » : change ce réglage sur la page de la box avant.' };
      var list = String(acl.wifi_mac_black_list || '').split(';').map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean);
      var m = d.mac.toUpperCase();
      if (excluded) { if (list.indexOf(m) < 0) list.push(m); } else list = list.filter(function (x) { return x !== m; });
      await FB.post(list.length ? { goformId: 'WIFI_MAC_FILTER', ACL_mode: '2', wifi_mac_black_list: list.join(';') }
        : { goformId: 'WIFI_MAC_FILTER', ACL_mode: '0' });
      var now = String((await FB.get(['wifi_mac_black_list'])).wifi_mac_black_list || '').toUpperCase();
      var ok = excluded ? now.indexOf(m) >= 0 : now.indexOf(m) < 0;
      return { ok: ok, msg: ok ? '' : 'La box a refusé ce réglage.' };
    },
    // La box ne supprime que les appareils hors ligne (fonction « supprimer un appareil hors ligne »
    // de sa page). On essaie l'adresse telle que la box l'écrit, puis en majuscules, puis en minuscules,
    // et on vérifie dans la liste.
    remove: async function (d) {
      var tries = [d.raw, d.mac.toUpperCase(), d.mac].filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      for (var i = 0; i < tries.length; i++) {
        var j = {};
        try { j = await FB.post({ goformId: 'ORANGE_DEL_DEVICE', macAddress: tries[i] }); } catch (e) {}
        if (j.result === 'success' && !(await FB.inList(d.mac))) return true;
      }
      return !(await FB.inList(d.mac));
    },
    inList: async function (mac) {
      try {
        var dl = (await FB.single('deviceList_manage')).deviceList_manage;
        if (!Array.isArray(dl)) return true; // réponse illisible : on ne conclut pas
        return dl.some(function (o) { return String(o.macAddress || '').toLowerCase() === mac; });
      } catch (e) { return true; }
    },
    // Attend que l'appareil n'apparaisse plus connecté (après l'avoir exclu du Wi-Fi)
    waitOffline: async function (mac, secs) {
      for (var t = 0; t < secs; t += 2) {
        try {
          var st = (await FB.single('station_list')).station_list || [];
          var dl = (await FB.single('deviceList_manage')).deviceList_manage || [];
          var on = st.some(function (o) { return String(o.mac_addr || '').toLowerCase() === mac; });
          var e = dl.filter(function (o) { return String(o.macAddress || '').toLowerCase() === mac; })[0];
          if (!on && (!e || e.isOnline !== '1')) return true;
        } catch (e2) {}
        await sleep(2000);
      }
      return false;
    },
    rename: async function (d, name) {
      // La page officielle envoie l'adresse en majuscules pour renommer
      var j = await FB.post({ goformId: 'EDIT_HOSTNAME', mac: d.mac.toUpperCase(), hostname: name });
      return j.result === 'success' || String(j.result) === '0';
    },
    reboot: async function () { try { await FB.post({ goformId: 'REBOOT_DEVICE' }); } catch (e) {} return true; },
    reconnect: async function () {
      await FB.post({ notCallback: 'true', disconnect_internet: '1', goformId: 'DISCONNECT_NETWORK' });
      await sleep(3000);
      await FB.post({ notCallback: 'true', disconnect_internet: '0', goformId: 'CONNECT_NETWORK' });
      return FB.waitConnected(40);
    },

    // --- Wi-Fi invité : c'est le 2e réseau 2,4 GHz de la box (SSID2)
    guestInfo: async function () {
      var j = await FB.get(['loginfo', 'tz_ssid2_enable', 'SSID2', 'AuthMode2', 'EncrypType2', 'HideSSID2', 'MAX_Access_num2', 'WPAPSK2', 'pmf_status1']);
      // Déconnecté de la box : les valeurs arrivent vides, l'état est inconnu
      if (j.loginfo !== 'ok' || j.tz_ssid2_enable == null || j.tz_ssid2_enable === '') return null;
      return {
        on: j.tz_ssid2_enable === '1', ssid: j.SSID2 || '', pass: j.WPAPSK2 || '', auth: j.AuthMode2 || '',
        hideRaw: j.HideSSID2 || '0', max: j.MAX_Access_num2 || '16', pmf: j.pmf_status1 || '0'
      };
    },
    guestSecure: function (g) { return /WPA/.test(g.auth) && g.pass.length >= 8; },
    guestConfig: async function (g, ssid, pass, relogin) {
      await FB.post({
        goformId: 'SET_WIFI_SSID4_SETTINGS', ssid: ssid, broadcastSsidEnabled: g.hideRaw, MAX_Access_num2: g.max,
        security_mode: 'WPA2PSK', passphrase: b64(pass), cipher: '1', security_shared_mode: '1', show_qrcode_flag: '0',
        wep_default_key: '0', wep_key_1: '12345', wep_key_2: '', wep_key_3: '', wep_key_4: '', WEP1Select: '0',
        pmf_status: g.pmf, guest_timer_select: '0'
      });
      return FB.guestWait(function (x) { return x.ssid === ssid && x.pass === pass; }, relogin);
    },
    guestSwitch: async function (on, relogin) {
      try { await FB.post({ goformId: 'SET_WIFI_INFO2', wifiEnabled: on ? '1' : '0', wifiOrder: '1' }); } catch (e) {}
      return FB.guestWait(function (x) { return x.on === on; }, relogin);
    },
    // Le Wi-Fi de la box redémarre : on attend qu'elle réponde de nouveau avec le bon réglage.
    // Elle peut aussi nous déconnecter : on se reconnecte si on peut, sinon on le dit ('logout').
    guestWait: async function (ok, relogin) {
      for (var i = 0; i < 30; i++) {
        var g = null, li = null;
        try { g = await FB.guestInfo(); } catch (e) {}
        if (g && ok(g)) return g;
        if (!g) {
          try { li = (await FB.get(['loginfo'])).loginfo; } catch (e) { li = null; } // null : box injoignable
          if (li != null && li !== 'ok') {
            if (!relogin || !(await relogin())) return 'logout';
            continue;
          }
        }
        await sleep(2000);
      }
      return null;
    }
  };

  function newGuestPass() {
    var a = 'abcdefghjkmnpqrstuvwxyz23456789', s = '', r = new Uint32Array(10);
    try { crypto.getRandomValues(r); } catch (e) { for (var k = 0; k < 10; k++) r[k] = Math.floor(Math.random() * 1e9); }
    for (var i = 0; i < 10; i++) s += a.charAt(r[i] % a.length);
    return s;
  }
  function wifiQrText(ssid, pass, hidden) {
    function e(x) { return String(x).replace(/([\\;,:"])/g, '\\$1'); }
    return 'WIFI:T:WPA;S:' + e(ssid) + ';P:' + e(pass) + ';' + (hidden ? 'H:true;' : '') + ';';
  }
  // Nom de réseau accepté par la box : lettres sans accents, chiffres, espace, - _ . ; 32 caractères au plus
  function cleanSsid(s) {
    s = String(s || '');
    try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
    return s.replace(/[^A-Za-z0-9 _.-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 32);
  }

  // --------------------------------------------------- détection du modèle
  async function detect() {
    var fp = { host: location.host, title: document.title, path: location.pathname, family: 'inconnue', details: '' };
    async function tryJson(url) {
      try { var r = await fetch(url, { cache: 'no-store', credentials: 'same-origin' }); var t = await r.text(); return { status: r.status, text: t }; }
      catch (e) { return null; }
    }
    var a = await tryJson('/reqproc/proc_get?isTest=false&multi_data=1&cmd=loginfo,tz_version,cr_version&_=' + Date.now());
    if (a && a.text.trim().charAt(0) === '{') {
      fp.family = 'Tozed (reqproc)';
      try { var j = JSON.parse(a.text); fp.details = (j.tz_version || '') + ' ' + (j.cr_version || ''); } catch (e) {}
      return { driver: FB, fp: fp };
    }
    var h = await tryJson('/api/webserver/SesTokInfo');
    if (h && /<response>|<SesInfo>|<TokInfo>/i.test(h.text)) {
      fp.family = 'Huawei (HiLink)';
      var dv = await tryJson('/api/device/basic_information');
      if (dv) { var m = dv.text.match(/<devicename>([^<]*)<\/devicename>/i); if (m) fp.details = m[1]; }
      return { driver: null, fp: fp };
    }
    var z = await tryJson('/goform/goform_get_cmd_process?isTest=false&cmd=loginfo');
    if (z && z.text.trim().charAt(0) === '{') { fp.family = 'ZTE (goform)'; return { driver: null, fp: fp }; }
    var t = await tryJson('/jrd/webapi');
    if (t && t.status !== 404) { fp.family = 'Alcatel/TCL (jrd)'; return { driver: null, fp: fp }; }
    var scripts = [].slice.call(document.scripts).map(function (s) { return (s.src || '').split('/').pop(); }).filter(Boolean).slice(0, 6);
    fp.details = 'scripts: ' + scripts.join(', ');
    return { driver: null, fp: fp };
  }


/* Phone alerts: the bell in the tab bar (index.html). Max, 12-10: "The push notifications is what I want"; asked what
   should send one, "New slip over my EV bar, any book". The server (pushAlerts.js) pushes each new slip at this
   phone's Min EV, on the books and sports picked here, once; sw.js shows it and opens the slip's tab on a tap.
   An iPhone gets pushes only from the site saved to its Home Screen (Share, Add to Home Screen) and opened from
   that icon, on iOS 16.4 or later: in Safari itself the panel says so instead of a switch.
   The owner's only (Max, 12-10: "Hide this for everyone but owner"): shown when this device's two passcodes are the
   owner's (asked of /api/kalshi/group/me, as Synth is); the server refuses anyone else too. The panel is in the top page, not a tab's
   frame, so the phone's "Allow notifications?" is asked straight from the tap. */
(function(){
  var BOOKS = [['novig','Novig'],['kalshi','Kalshi'],['polymarket','Polymarket'],['prophetx','ProphetX']];
  var SPORTS = [['nba','NBA'],['nfl','NFL'],['nhl','NHL'],['cbb','CBB'],['cfb','CFB'],['soccer','Soccer'],['tennis','Tennis']];
  var key = function(){ try { return localStorage.getItem('nbaScanKey') || ''; } catch(_) { return ''; } };
  var kkey = function(){ try { return localStorage.getItem('nbaScanKalshiKey') || ''; } catch(_) { return ''; } };
  var hdr = function(){ var h = { 'Content-Type': 'application/json', 'X-Scan-Key': key() }; if(kkey()) h['X-Kalshi-Key'] = kkey(); return h; };
  var api = function(u, body){ return fetch(u, body ? { method: 'POST', headers: hdr(), body: JSON.stringify(body), cache: 'no-store' } : { headers: hdr(), cache: 'no-store' })
    .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){ if(!r.ok) throw new Error(j.error || ('server answered ' + r.status)); return j; }); }); };
  var canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  var reg = null;
  if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').then(function(r){ reg = r; }).catch(function(){});

  var css = document.createElement('style');
  css.textContent =
    '#pushPanel{position:fixed;z-index:50;left:10px;top:calc(env(safe-area-inset-top) + 52px);width:min(340px,calc(100vw - 20px));background:#161920;border:1px solid #363d52;border-radius:12px;padding:14px;color:#dde1f0;font:14px/1.45 Inter,-apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)}' +
    '#pushPanel h3{font-size:15px;margin-bottom:8px;display:flex;align-items:center}' +
    '#pushPanel h3 button{margin-left:auto;background:none;border:0;color:#9aa6b6;font-size:20px;cursor:pointer;line-height:1}' +
    '#pushPanel .lbl{color:#9aa6b6;font-size:11px;letter-spacing:.05em;text-transform:uppercase;margin:10px 0 5px}' +
    '#pushPanel .chips{display:flex;flex-wrap:wrap;gap:6px}' +
    '#pushPanel .chips button,#pushPanel .act{background:none;border:1px solid #363d52;color:#9aa6b6;border-radius:7px;padding:5px 11px;font-size:13px;cursor:pointer}' +
    '#pushPanel .chips button.on{border-color:#3ecf6e;color:#3ecf6e}' +
    '#pushPanel .act.main{background:#3ecf6e;border-color:#3ecf6e;color:#0d0f14;font-weight:700}' +
    '#pushPanel input{width:70px;background:#0d0f14;border:1px solid #363d52;color:#dde1f0;border-radius:7px;padding:5px 8px;font-size:16px}' +
    '#pushPanel .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:12px}' +
    '#pushPanel .note{color:#9aa6b6;font-size:13px;margin-top:8px}' +
    '#pushPanel ol{margin:6px 0 0 18px;color:#dde1f0;font-size:13px}';
  document.head.appendChild(css);

  // In the ☰ menu, at its foot (Max, 12-15: "Put the notification bell in there too (just for me)"); the panel opens at
  // the top left, under the ☰ button. In the bar beside the EVC label, as before, on a page with no menu.
  var menu = document.getElementById('moreMenu'), bar = document.getElementById('sportBar');
  if(!menu && !bar) return;
  var bell = document.createElement('button');
  bell.className = 'sport-btn'; bell.id = 'pushBell'; bell.type = 'button'; bell.title = 'Phone alerts';
  bell.textContent = menu ? '🔔 PHONE ALERTS' : '🔔'; bell.style.display = 'none';
  if(menu) menu.appendChild(bell);
  else { var lab = document.getElementById('sportLabel'); bar.insertBefore(bell, lab ? lab.nextSibling : bar.firstChild); }
  // Asked again when the passcodes on this device change; hidden until the server says they are the owner's.
  var owner = false, asked = '';
  var check = function(){
    var k = key() + '|' + kkey();
    if(k !== asked){ asked = k; owner = false;
      if(key() && kkey()) api('/api/kalshi/group/me').then(function(j){ if(asked === k) { owner = !!(j && j.me && j.me.owner); show(); } }).catch(function(){}); }
    show();
  };
  var show = function(){ bell.style.display = owner ? '' : 'none'; if(!owner && panel) { panel.remove(); panel = null; } };
  setInterval(check, 3000);

  var panel = null, state = { on: false, minEv: 10, books: BOOKS.map(function(b){ return b[0]; }), sports: SPORTS.map(function(s){ return s[0]; }) }, endpoint = '';
  check();
  var esc = function(s){ return String(s).replace(/[&<>"]/g, function(c){ return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]; }); };
  var b64 = function(s){ s = (s + '===='.slice((s.length % 4) || 4)).replace(/-/g, '+').replace(/_/g, '/'); var raw = atob(s), a = new Uint8Array(raw.length); for(var i = 0; i < raw.length; i++) a[i] = raw.charCodeAt(i); return a; };
  var ready = function(){ return reg ? Promise.resolve(reg) : navigator.serviceWorker.register('/sw.js').then(function(r){ reg = r; return navigator.serviceWorker.ready; }); };

  function draw(msg){
    if(!panel) return;
    var h = '<h3>Phone alerts<button type="button" data-x="close" aria-label="Close">×</button></h3>';
    if(!canPush || (ios && !standalone)){
      h += '<div class="note" style="color:#dde1f0">' + (ios ? 'An iPhone sends alerts only from the app on its Home Screen (iOS 16.4 or later):' : 'This browser can\'t take push alerts.') + '</div>';
      if(ios) h += '<ol><li>In Safari, tap Share, then Add to Home Screen.</li><li>Open Big4Bot from the new icon.</li><li>Tap 🔔 there and switch alerts on.</li></ol>';
    } else {
      h += '<div class="note">' + (state.on ? 'On for this phone: a new slip at your Min EV or better, once each.' : 'Off on this phone.') + '</div>';
      h += '<div class="lbl">Min EV %</div><input type="number" inputmode="decimal" step="0.5" value="' + esc(state.minEv) + '" data-x="ev">';
      h += '<div class="lbl">Books</div><div class="chips">' + BOOKS.map(function(b){ return '<button type="button" data-b="' + b[0] + '" class="' + (state.books.indexOf(b[0]) >= 0 ? 'on' : '') + '">' + b[1] + '</button>'; }).join('') + '</div>';
      h += '<div class="lbl">Sports</div><div class="chips">' + SPORTS.map(function(s){ return '<button type="button" data-s="' + s[0] + '" class="' + (state.sports.indexOf(s[0]) >= 0 ? 'on' : '') + '">' + s[1] + '</button>'; }).join('') + '</div>';
      h += '<div class="row">' + (state.on
        ? '<button type="button" class="act main" data-x="save">Save</button><button type="button" class="act" data-x="test">Send a test</button><button type="button" class="act" data-x="off">Turn off</button>'
        : '<button type="button" class="act main" data-x="on">Turn on alerts</button>') + '</div>';
    }
    if(msg) h += '<div class="note" style="color:' + (msg.bad ? '#ef5b5b' : '#3ecf6e') + '">' + esc(msg.text) + '</div>';
    panel.innerHTML = h;
  }
  function read(){
    var i = panel && panel.querySelector('input[data-x="ev"]');
    if(i && i.value !== '' && isFinite(+i.value)) state.minEv = +i.value;
  }
  function body(sub){ return { sub: sub, endpoint: endpoint, minEv: state.minEv, books: state.books, sports: state.sports, device: ios ? 'iPhone' : 'phone' }; }

  function turnOn(){
    read();
    draw({ text: 'Asking the phone…' });
    // Asked first, straight from the tap: iOS allows the question only then.
    Notification.requestPermission().then(function(p){
      if(p !== 'granted') throw new Error(p === 'denied' ? 'Notifications are blocked for Big4Bot: turn them on in Settings, Notifications, Big4Bot.' : 'Notifications were not allowed.');
      return Promise.all([api('/api/push/key'), ready()]);
    }).then(function(a){
      var k = a[0];
      if(!k.on || !k.key) throw new Error('Phone alerts are off on the server.');
      return a[1].pushManager.getSubscription().then(function(s){ return s || a[1].pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(k.key) }); });
    }).then(function(sub){
      var j = sub.toJSON(); endpoint = j.endpoint;
      return api('/api/push/subscribe', body(j));
    }).then(function(r){ Object.assign(state, r, { on: true }); draw({ text: 'Alerts are on. Tap "Send a test" to check.' }); })
      .catch(function(e){ draw({ text: e.message, bad: true }); });
  }
  function save(){
    read();
    ready().then(function(r){ return r.pushManager.getSubscription(); }).then(function(sub){
      if(!sub) { state.on = false; throw new Error('This phone\'s subscription is gone: turn alerts on again.'); }
      return api('/api/push/subscribe', body(sub.toJSON()));
    }).then(function(r){ Object.assign(state, r); draw({ text: 'Saved.' }); }).catch(function(e){ draw({ text: e.message, bad: true }); });
  }
  function turnOff(){
    ready().then(function(r){ return r.pushManager.getSubscription(); }).then(function(sub){
      var ep = sub ? sub.endpoint : endpoint;
      return api('/api/push/unsubscribe', { endpoint: ep }).then(function(){ return sub && sub.unsubscribe(); });
    }).then(function(){ state.on = false; draw({ text: 'Alerts are off on this phone.' }); }).catch(function(e){ draw({ text: e.message, bad: true }); });
  }
  function test(){
    draw({ text: 'Sending…' });
    api('/api/push/test', { endpoint: endpoint }).then(function(){ draw({ text: 'Sent: it should show in a few seconds.' }); }).catch(function(e){ draw({ text: e.message, bad: true }); });
  }
  // What this phone has on the server now.
  function load(){
    if(!canPush || (ios && !standalone)) return draw();
    draw({ text: 'Reading…' });
    ready().then(function(r){ return r.pushManager.getSubscription(); }).then(function(sub){
      if(!sub) { state.on = false; return; }
      endpoint = sub.endpoint;
      return api('/api/push/me', { endpoint: endpoint }).then(function(j){ if(j && j.on) Object.assign(state, j); else state.on = false; });
    }).then(function(){ draw(); }).catch(function(e){ draw({ text: e.message, bad: true }); });
  }

  bell.addEventListener('click', function(){
    if(panel) { panel.remove(); panel = null; return; }
    panel = document.createElement('div'); panel.id = 'pushPanel';
    document.body.appendChild(panel);
    panel.addEventListener('click', function(e){
      var t = e.target.closest('button'); if(!t) return;
      var x = t.getAttribute('data-x'), b = t.getAttribute('data-b'), s = t.getAttribute('data-s');
      if(x === 'close') { panel.remove(); panel = null; return; }
      if(b || s) {
        read();
        var list = b ? state.books : state.sports, v = b || s, i = list.indexOf(v);
        if(i >= 0) { if(list.length > 1) list.splice(i, 1); } else list.push(v);
        return draw();
      }
      if(x === 'on') return turnOn();
      if(x === 'save') return save();
      if(x === 'off') return turnOff();
      if(x === 'test') return test();
    });
    load();
  });
})();

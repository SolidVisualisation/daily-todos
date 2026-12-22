// Runs before the app and gives it storage, dictation, a floating widget and installing,
// using only what the browser offers. Everything stays on the device.
{
const inWidget = location.hash === '#widget';
let host = null; // the main app window, when this is the widget
try { host = parent !== window ? parent.__main : window.opener; host?.location.href; } catch { host = null; }

/* ---------- storage: one IndexedDB record per todo, shared by the app and its widget ---------- */
const idb = new Promise((res, rej) => {
  const r = indexedDB.open('daily-todos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('docs', { keyPath: 'id' });
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
idb.catch(() => {});
const run = async (mode, f) => {
  const d = await idb;
  return new Promise((res, rej) => {
    const t = d.transaction('docs', mode), q = f(t.objectStore('docs'));
    t.oncomplete = () => res(q.result);
    t.onerror = t.onabort = () => rej(t.error?.name === 'QuotaExceededError' ? { code: 'quota_exceeded' } : t.error);
  });
};
const bus = new BroadcastChannel('daily-todos'), subs = new Set;
const changed = () => { bus.postMessage(1); emit(); };
const emit = async () => {
  const rows = await run('readonly', s => s.getAll());
  const snap = { docs: rows.map(({ id, ...b }) => ({ id, data: () => b })), metadata: { fromCache: false } };
  subs.forEach(f => f.ok(snap));
};
bus.onmessage = () => emit().catch(() => {});
const db = { collection: () => ({
  doc: id => ({
    set: b => run('readwrite', s => s.put({ ...b, id })).then(changed),
    delete: () => run('readwrite', s => s.delete(id)).then(changed),
  }),
  onSnapshot(ok, bad) { const f = { ok }; subs.add(f); emit().catch(bad); return () => subs.delete(f); },
}) };

/* ---------- dictation: the browser's own speech recognition ---------- */
// Phones often send no result, no final result or no end event, so every wait here has a time limit.
// They run just under the app's own limits, so that this side can tell why listening ended.
const TOUCH = matchMedia('(pointer:coarse)').matches;
const sounds = new Set;
if (TOUCH && window.AudioContext) window.AudioContext = class extends AudioContext { constructor(...a) { super(...a); sounds.add(this); } };
function dictation() {
  const w = host || window, SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!SR) return null;
  let cur = null, misses = 0, keyboard = false, onS = () => {}, onP = () => {}, onF = () => {};
  const WHY = { 'not-allowed': 'not_granted', 'audio-capture': 'not_granted', 'service-not-allowed': 'unavailable', 'language-not-supported': 'unavailable', network: 'upstream_error' };
  const useKeyboard = () => { document.getElementById('addI').focus(); onS({ state: 'idle', reason: 'keyboard' }); };
  function listen() {
    const r = new SR, s = { drop: false }; let part = '', finals = 0, got = false, over = false, reason = 'ended', timer, done;
    s.ended = new Promise(f => done = f);
    const wait = (ms, f) => { clearTimeout(timer); timer = setTimeout(f, ms); };
    const final = t => { t = t.trim(); part = ''; if (t && !s.drop) onF({ text: ' ' + t }); };
    const finish = () => {
      if (over) return;
      over = true; clearTimeout(timer); clearTimeout(cap); cur = null;
      r.onstart = r.onresult = r.onerror = r.onend = null;
      try { r.abort(); } catch {}
      final(part);
      if (got) misses = 0;
      else if (reason === 'ended') { reason = 'unheard'; if (TOUCH && ++misses > 1) keyboard = true; }
      if (TOUCH && reason === 'unavailable') { keyboard = true; reason = 'keyboard'; }
      sounds.forEach(a => a.resume().catch(() => {}));
      if (!s.replaced) onS({ state: 'idle', reason });
      done();
    };
    const wrapUp = () => { try { r.stop(); } catch {} wait(1200, finish); };
    s.replace = () => { s.drop = s.replaced = true; reason = 'stopped'; finish(); };
    s.stop = () => { reason = 'stopped'; wrapUp(); };
    const cap = setTimeout(wrapUp, 60000);
    r.lang = navigator.language; r.continuous = !TOUCH; r.interimResults = true;
    r.onstart = () => { onS({ state: 'listening' }); wait(6500, wrapUp); };
    r.onresult = e => {
      part = '';
      for (let i = finals; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (t.trim()) got = true;
        if (e.results[i].isFinal) { finals = i + 1; final(t); } else part += t;
      }
      if (part && !s.drop) onP({ text: part.trim() });
      if (reason !== 'stopped') wait(part ? 2500 : 4000, wrapUp);
    };
    r.onerror = e => { reason = WHY[e.error] || reason; if (reason !== 'stopped') wait(500, finish); };
    r.onend = finish;
    onS({ state: 'starting' });
    wait(19000, finish); // time to answer the permission question
    sounds.forEach(a => a.suspend().catch(() => {})); // on iPhone, playing sound can silence the microphone
    cur = s;
    try { r.start(); } catch { reason = 'upstream_error'; finish(); }
  }
  // Typing takes over: nothing heard after that may replace what was typed.
  document.addEventListener('input', e => { if (e.target.id === 'addI' && cur) cur.drop = true; }, true);
  return {
    onState: f => onS = f, onPartial: f => onP = f, onFinal: f => onF = f,
    async start() { if (keyboard) useKeyboard(); else { cur?.replace(); listen(); } },
    async stop() { const s = cur; if (s) { s.stop(); await s.ended; } },
  };
}

/* ---------- widget: an always-on-top window where the browser has one, else a small window ---------- */
const PIP = 'documentPictureInPicture' in window, DESKTOP = matchMedia('(hover:hover) and (pointer:fine)').matches;
let float = null;
const floating = () => !!float && !float.closed;
// The widget does the check-ins while it is open, so the sound does not play twice.
window.__quiet = () => !inWidget && floating();
// The reminder switch is kept the same in the app and its widget. It is not saved, so it is off on a fresh start.
const rem = new BroadcastChannel('daily-todos-reminder');
window.__rem = v => rem.postMessage(v);
rem.onmessage = e => window.__onRem?.(e.data);
async function openWidget() {
  if (floating()) return float.focus();
  if (!PIP) {
    float = window.open('./#widget', 'daily-todos-widget', 'popup,width=340,height=480');
    if (!float) throw Error('blocked');
    return;
  }
  const w = float = await documentPictureInPicture.requestWindow({ width: 340, height: 480 });
  w.__main = window;
  w.document.title = 'Daily todos';
  w.document.body.style.cssText = 'margin:0;background:#030a0e;overflow:hidden';
  const f = w.document.createElement('iframe');
  f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0';
  f.title = 'Daily todos'; f.allow = 'microphone; autoplay';
  f.src = new URL('./#widget', location.href).href;
  w.document.body.append(f);
}
function closeWidget() {
  if (!host || host.closed) return location.replace('./');
  localStorage.removeItem('todos.handoff'); // the main window is already in step
  host.focus();
  (parent !== window ? parent : window).close();
}
// Sound started from the main window is already allowed there.
if (inWidget && host && parent !== window) try { window.AudioContext = host.AudioContext; } catch {}

async function notify({ body }) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const r = await navigator.serviceWorker?.getRegistration();
  const o = { body, icon: 'icon-192.png', tag: 'check-in' };
  if (r) return r.showNotification('Daily todos', o);
  new Notification('Daily todos', o);
}
const desktop = {
  window: {
    getOptions: async () => ({ applied: { alwaysOnTop: inWidget } }),
    setOptions: async o => { if (o.alwaysOnTop) await openWidget(); else closeWidget(); return { reloading: true }; },
    hide: async () => {},
  },
  permissions: { request: async () => window.Notification?.requestPermission(), manage: async () => {} },
  notification: { show: notify },
  os: { platform: async () => /Win/.test(navigator.userAgentData?.platform || navigator.platform) ? 'win32' : '' },
};
const parts = { db, user: { id: async () => 'me' }, desktop, dictation: dictation() };
window.claude = { use: async n => parts[n] || null };

/* ---------- installing and offline use ---------- */
if (!inWidget) {
  navigator.serviceWorker?.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {});
  let ask = null;
  const alone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; const b = document.getElementById('install'); if (b) b.hidden = false; });
  addEventListener('appinstalled', () => { document.getElementById('install').hidden = true; });
  addEventListener('DOMContentLoaded', () => {
    const b = document.getElementById('install'), h = document.getElementById('how');
    document.getElementById('toW').hidden = !PIP && !DESKTOP;
    const apple = /^Apple/.test(navigator.vendor);
    b.hidden = alone || !(ask || apple);
    b.onclick = async () => {
      if (ask) { ask.prompt(); const r = await ask.userChoice; if (r.outcome === 'accepted') b.hidden = true; ask = null; return; }
      h.firstElementChild.textContent = navigator.maxTouchPoints > 1
        ? 'Tap the Share button, then "Add to Home Screen".'
        : 'In the Safari menu bar, choose File, then "Add to Dock".';
      h.hidden = false;
    };
    h.lastElementChild.onclick = () => { h.hidden = true; };
  });
}
}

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
function dictation() {
  const w = host || window, SR = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!SR) return null;
  let rec = null, ended = null, onS = () => {}, onP = () => {}, onF = () => {};
  const WHY = { 'not-allowed': 'not_granted', 'audio-capture': 'not_granted', 'service-not-allowed': 'unavailable', 'language-not-supported': 'unavailable', network: 'upstream_error' };
  return {
    onState: f => onS = f, onPartial: f => onP = f, onFinal: f => onF = f,
    async start() {
      if (rec) return;
      const r = rec = new SR; let reason = 'ended', done;
      ended = new Promise(f => done = f);
      r.lang = navigator.language; r.continuous = true; r.interimResults = true;
      r.stopNow = () => { reason = 'stopped'; r.stop(); };
      r.onstart = () => onS({ state: 'listening' });
      r.onresult = e => {
        let part = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) onF({ text: ' ' + t.trim() }); else part += t;
        }
        if (part) onP({ text: part.trim() });
      };
      r.onerror = e => { reason = WHY[e.error] || reason; };
      r.onend = () => { rec = null; onS({ state: 'idle', reason }); done(); };
      onS({ state: 'starting' });
      try { r.start(); } catch { r.onend(); }
    },
    async stop() { if (rec) { rec.stopNow(); await ended; } },
  };
}

/* ---------- widget: an always-on-top window where the browser has one, else a small window ---------- */
const PIP = 'documentPictureInPicture' in window, DESKTOP = matchMedia('(hover:hover) and (pointer:fine)').matches;
let float = null;
const floating = () => !!float && !float.closed;
// The widget does the check-ins while it is open, so the sound does not play twice.
window.__quiet = () => !inWidget && floating();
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

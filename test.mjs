import { chromium } from 'playwright-core';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const log = []; const say = s => { console.log(s); log.push(s); writeFileSync('shots/log.txt', log.join('\n')); };
const ok = (n, v, x = '') => say((v ? 'PASS ' : 'FAIL ') + n + (x !== '' ? '  [' + x + ']' : ''));
const zz = ms => new Promise(r => setTimeout(r, ms));
const ps = (...a) => execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'h.ps1', ...a.map(String)], { encoding: 'utf8' }).trim();
const sh = c => { try { return execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim(); } catch (e) { return 'ERR ' + e.message.slice(0, 200); } };
const shot = n => ps('shot', process.cwd() + '\\shots\\' + n + '.png');
const wins = () => ps('wins').split(/\r?\n/).map(l => { const [t, c, r, m] = l.split('|'); return { t, c, r: r?.split(',').map(Number), top: m === 'topmost' }; });
const wid = () => wins().find(w => w.t === 'Daily Todos widget'), ful = () => wins().find(w => w.t === 'Daily Todos');
const EXE = process.env.LOCALAPPDATA + '\\Programs\\Daily Todos\\Daily Todos.exe';
const start = (...a) => spawn(EXE, a, { detached: true, stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' } }).unref();
let br, last;
const attach = async () => { for (let i = 0; i < 40; i++) { try { br = await chromium.connectOverCDP('http://127.0.0.1:9222'); return; } catch (e) { last = e; await zz(500); } } throw Error('no CDP ' + last + sh("(Invoke-WebRequest -UseBasicParsing http://127.0.0.1:9222/json/version).Content; (Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | select -First 1).CommandLine")); };
const page = async h => { for (let i = 0; i < 40; i++) { const p = br.contexts().flatMap(c => c.pages()).find(p => p.url().startsWith('https://daily') && p.url().endsWith('#widget') === (h === 'w')); if (p) return p; await zz(250); } };
const kill = async () => { sh("Stop-Process -Name 'Daily Todos' -Force"); await zz(3000); };
const RUN = "(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run).DailyTodos";
const texts = p => p.$$eval('#list li .tx span', e => e.map(x => x.textContent));
const step = async (n, f) => { try { await f(); } catch (e) { ok(n, false, e.message.slice(0, 400)); } };
try {
  say(sh('(Get-CimInstance Win32_OperatingSystem).Caption') + ' explorer=' + sh('(Get-Process explorer -EA 0).Count'));
  execFileSync('Daily-Todos-Setup.exe', ['/S']);
  ok('installed', existsSync(EXE)); ok('starts with Windows', sh(RUN).includes('--startup'), sh(RUN));
  ok('start menu', existsSync(process.env.APPDATA + '\\Microsoft\\Windows\\Start Menu\\Programs\\Daily Todos.lnk'));
  sh("foreach($r in 'HKLM','HKCU'){$k=$r+':\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'; New-Item $k -Force | Out-Null; New-ItemProperty $k 'Daily Todos.exe' -Value '--remote-debugging-port=9222' -Force | Out-Null}");
  ps('min'); start(); await zz(6000); shot('1-first-run'); await attach();
  const w = await page('w'), f = await page('f');
  ok('both windows load', !!w && !!f); say(JSON.stringify(wins()));
  await step('sync', async () => {
    ok('empty at first', (await texts(w)).length === 0);
    await w.fill('#addI', 'Buy milk'); await w.press('#addI', 'Enter');
    await f.fill('#addI', 'Call the dentist'); await f.press('#addI', 'Enter');
    await f.fill('#addI', 'Go to the gym'); await f.press('#addI', 'Enter'); await zz(1000);
    ok('todos in both', (await texts(w)).length === 3 && (await texts(f)).length === 3, await texts(w));
    await w.click('#list li .tick'); await zz(1500);
    ok('tick reaches full view', await f.$$eval('#list li.done', e => e.length) === 1); shot('2-both');
    await f.click('#tStats'); await zz(600); shot('3-stats'); await f.click('#tToday');
  });
  await step('reminder', async () => {
    await f.click('#sw'); await zz(700);
    ok('reminder on in both', await w.getAttribute('#wBell', 'aria-checked') === 'true' && await f.getAttribute('#sw', 'aria-checked') === 'true');
    await f.fill('#from', '00:00'); await f.fill('#to', '00:00'); await zz(500); await w.evaluate(() => localStorage.setItem('todos.next', '1'));
    for (let i = 0; i < 30 && await w.$eval('#ask', e => e.hidden); i++) await zz(400); await zz(1200);
    ok('only the widget asks', !(await w.$eval('#ask', e => e.hidden)) && await f.$eval('#ask', e => e.hidden)); shot('4-checkin');
    await w.click('#still'); await w.click('#wBell');
    await zz(500); ok('reminder off in both', await f.getAttribute('#sw', 'aria-checked') === 'false');
  });
  await step('full close', async () => {
    await f.click('#toW'); await zz(1200); ok('Widget button closes full view, lifts widget', !ful() && wid().top);
  });
  await step('zorder', async () => {
    spawn('notepad.exe', { detached: true }).unref(); await zz(3000);
    sh(`$w=New-Object -ComObject WScript.Shell; $w.AppActivate('Notepad'); sleep -m 500; $w.SendKeys('% x')`); await zz(1500);
    let r = wid().r, cx = r[0] + r[2] / 2 | 0, cy = r[1] + r[3] / 2 | 0; const at = () => ps('at', cx, cy);
    shot('5-covered'); ok('widget goes behind other windows', !/Daily/.test(at()) && !wid().top, at());
    ps('wind'); await zz(2500); shot('6-show-desktop'); ok('stays on Show desktop (Win+D)', /Daily/.test(at()), at());
    await zz(2500); ok('still there after 2 more seconds', /Daily/.test(at()), at());
    ps('wind'); await zz(2500); shot('7-back'); ok('behind again afterwards', !/Daily/.test(at()) && !wid().top, at());
    sh('Stop-Process -Name notepad -Force'); await zz(1000);
  });
  await step('mouse', async () => {
    let r = wid().r;
    await w.evaluate(() => { window.__d = []; for (const t of ['mousedown', 'mouseup', 'pointercancel']) addEventListener(t, e => __d.push(t + ' ' + e.target.tagName + ' ' + e.clientX + ',' + e.clientY), true); });
    say('under mouse: ' + ps('at', r[0] + 80, r[1] + 25));
    say('drag out: ' + ps('drag', r[0] + 80, r[1] + 25, 'm300', 120)); await zz(800); say('events ' + await w.evaluate(() => __d.join(' | '))); let q = wid().r;
    ok('drag by heading', Math.abs(q[0] - r[0] + 300) < 12 && Math.abs(q[1] - r[1] - 120) < 12 && q[2] === r[2], r + ' -> ' + q);
    ps('drag', q[0] + q[2] - 2, q[1] + q[3] - 2, 20, 50); await zz(800); let z = wid().r;
    ok('resize by corner', Math.abs(z[2] - q[2] - 20) < 12 && Math.abs(z[3] - q[3] - 50) < 12, q + ' -> ' + z);
    const b = await w.$eval('#addI', e => { const r = e.getBoundingClientRect(); return [(r.x + 40) * devicePixelRatio, (r.y + r.height / 2) * devicePixelRatio]; });
    ps('click', z[0] + 4 + b[0] | 0, z[1] + 4 + b[1] | 0); await zz(400); ps('type', 'Typed with real keys{ENTER}'); await zz(1000);
    ok('real click and typing', (await texts(w)).includes('Typed with real keys'), await texts(w));
    ps('rclick', z[0] + 90, z[1] + 25); await zz(900); shot('8-menu'); ps('type', '{ESC}');
    await w.click('#wFull'); await zz(2500); ok('expand button opens full view', !!ful()); shot('9-reopened');
    await w.click('#mic'); await zz(2500); shot('10-voice'); ps('type', '{ESC}');
  });
  const keep = wid().r;
  await step('restart', async () => {
    start(); await zz(2000); ok('second start keeps one copy', sh("(Get-Process 'Daily Todos').Count") === '1', sh("(Get-Process 'Daily Todos').Count"));
    await br.close(); await kill(); start('--startup'); await zz(5000); await attach(); const w2 = await page('w');
    ok('todos kept after a hard stop', (await texts(w2)).length === 4 && await w2.$$eval('#list li.done', e => e.length) === 1, await texts(w2));
    ok('startup shows only the widget', !!wid() && !ful()); ok('place kept', wid().r + '' === keep + '', keep + ' / ' + wid().r); shot('11-startup');
    say('memory MB: ' + sh("[int]((Get-Process 'Daily Todos',msedgewebview2 | Measure-Object WorkingSet64 -Sum).Sum/1MB)"));
    const cpu = () => +sh("(Get-Process 'Daily Todos',msedgewebview2 | Measure-Object CPU -Sum).Sum"); const c0 = cpu(); await zz(10000); say('cpu s per 10 s, widget showing: ' + (cpu() - c0).toFixed(2));
    await br.close();
  });
  await step('update', async () => {
    sh('Remove-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run DailyTodos');
    execFileSync('Daily-Todos-Setup.exe', ['/S']); ok('update works while running', !sh("(Get-Process 'Daily Todos' -EA 0).Count").match(/[1-9]/)); ok('update respects startup choice', !sh(RUN));
  });
  await step('uninstall', async () => {
    start(); await zz(4000);
    sh(`Start-Process '${process.env.LOCALAPPDATA}\\Programs\\Daily Todos\\Uninstall.exe' '/S'`); await zz(9000);
    ok('uninstall removes the program', !existsSync(EXE)); ok('todos kept by default', existsSync(process.env.LOCALAPPDATA + '\\Daily Todos\\Data'));
    ok('folder gone', !existsSync(process.env.LOCALAPPDATA + '\\Programs\\Daily Todos')); shot('12-after');
  });
  await step('wizard', async () => {
    spawn('Daily-Todos-Setup.exe', { detached: true }).unref(); await zz(3000); shot('13-wizard');
  });
} catch (e) { ok('script', false, e.stack); try { shot('error'); } catch {} }
say(sh("Get-WinEvent -FilterHashtable @{LogName='Application';Level=2;StartTime=(Get-Date).AddMinutes(-15)} -EA 0 | select -First 5 -Expand Message"));
process.exit(log.some(l => l.startsWith('FAIL')) ? 1 : 0);

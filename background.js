importScripts('plan.js', 'api.js');
const CODE = '1.4.2'; // harus sama dengan CODE di popup.js
let stop = false, state = null, tabId = null;
const raw = (ms) => new Promise((r) => setTimeout(r, ms));
async function sleep(ms) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (stop) throw new Error('Dihentikan');
    await raw(Math.min(500, Math.max(1, end - Date.now())));
  }
}
const save = () => chrome.storage.local.set({ state });
async function log(t) {
  state.log.push(`[${new Date().toLocaleTimeString()}] ${t}`);
  state.log = state.log.slice(-300);
  await save();
}
async function ask(msg, timeout) {
  const alive = setInterval(() => chrome.runtime.getPlatformInfo(), 15000); // jaga service worker
  const lost = raw(timeout).then(() => ({ error: 'Halaman tidak merespons' }));
  const stopped = new Promise((r) => { const i = setInterval(() => { if (stop) { clearInterval(i); r({ error: 'Dihentikan' }); } }, 300); setTimeout(() => clearInterval(i), timeout); });
  try { return await Promise.race([chrome.tabs.sendMessage(tabId, msg), lost, stopped]); }
  catch (e) { return { error: e.message }; }
  finally { clearInterval(alive); }
}
const tabs = {}; // satu tab per video
async function closeTab() {
  if (tabId) await chrome.tabs.remove(tabId).catch(() => {});
  for (const k in tabs) if (tabs[k] === tabId) delete tabs[k];
  tabId = null;
}
// Refresh tab yang sama; PING lama ditolak lewat id muat halaman.
async function openTab(id) {
  const url = `https://studio.youtube.com/video/${id}/clips`;
  let old = null;
  tabId = tabs[id] || (await chrome.tabs.query({ url: 'https://studio.youtube.com/video/*' })).find((t) => t.url === url)?.id || null;
  if (tabId) {
    old = (await ask({ type: 'PING' }, 3000))?.load;
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t) tabId = null;
    else if (t.url === url) await chrome.tabs.reload(tabId);
    else await chrome.tabs.update(tabId, { url });
  }
  if (!tabId) tabId = (await chrome.tabs.create({ url, active: true })).id;
  else await chrome.tabs.update(tabId, { active: true }); // tab tersembunyi diperlambat browser
  tabs[id] = tabId;
  for (let i = 0; i < 200; i++) {
    await sleep(300);
    const t = await chrome.tabs.get(tabId);
    const r = await ask({ type: 'PING' }, 3000);
    if (t.status === 'complete' && r?.load && r.load !== old && r.path === `/video/${id}/clips`) return;
  }
  throw new Error('Halaman Studio tidak terbuka');
}
// Aman diulang: draf belum dibuat sampai langkah ini selesai.
async function prepare(id, n, start, c) {
  let err;
  for (let k = 1; k <= 3; k++) {
    try {
      await openTab(id);
      const info = await ask({ type: 'OPEN_EDITOR' }, 200000);
      if (stop) throw new Error('Dihentikan');
      if (!info || info.error) throw new Error(info?.error || 'Tidak ada jawaban');
      let p = planClip(start, info.duration, c.base, c.diff);
      if (!p) return null;
      await log(`${id} klip ${n}: ${hms(p.start)} → ${hms(p.end)} (durasi ${hms(p.end - p.start)})`);
      const r = await ask({ type: 'SET_CLIP', from: hms(p.start), to: hms(p.end) }, 90000);
      if (stop) throw new Error('Dihentikan');
      if (!r || r.error) throw new Error(r?.error || 'Tidak ada jawaban');
      await log('Studio: ' + r.label);
      return p;
    } catch (e) {
      if (stop) throw new Error('Dihentikan');
      err = e;
      await log(`Percobaan ${k}/3 gagal: ${e.message}`);
      await closeTab(); // tab baru: hindari dialog "tinggalkan halaman"
    }
  }
  throw err;
}
let itemNo = 0;
// Judul urut dari atas; setelah habis kembali ke awal. Setiap Mulai dari judul pertama.
const nextItem = (list) => (list.length ? list[itemNo++ % list.length] : null);
async function run(c) {
  itemNo = 0;
  stop = false;
  state = { running: true, done: 0, failed: 0, log: [] };
  await save();
  try {
    const left = new Set(c.ids);
    for (let n = 1; n <= c.count && left.size; n++) {
      for (const id of [...left]) { // urutan sesuai daftar URL
        const { history = {} } = await chrome.storage.local.get('history');
        const start = c.startAt; // semua klip mulai dari titik yang sama, hanya durasinya yang acak
        let p;
        try { p = await prepare(id, n, start, c); }
        catch (e) { if (stop) throw e; state.failed++; left.delete(id); await log(`GAGAL ${id}: ${e.message}`); continue; }
        if (!p) { await log(`${id}: video lebih pendek dari menit mulai + durasi, dilewati`); left.delete(id); continue; }
        if (c.test) { await log('Mode uji: draf tidak dibuat. Tab dibiarkan untuk diperiksa.'); left.delete(id); continue; }
        try { // jatah dipakai tepat sebelum draf dibuat
          const q = await mcs('use');
          if (!q.unlimited) await log(`Jatah gratis: sisa ${q.remaining} klip hari ini`);
        } catch (e) { await log('BERHENTI: ' + e.message); throw new Error('Berhenti: jatah klip tidak tersedia'); }
        await log('Klik Buat draf...');
        const s = await ask({ type: 'SAVE' }, 30000);
        if (!s || s.error) { state.failed++; tabId = null; await log('PERIKSA MANUAL: ' + (s?.error || 'tidak ada jawaban')); throw new Error('Berhenti agar tidak membuat draf ganda'); }
        let open = false;
        for (let i = 0; i < 400 && !open; i++) { await sleep(300); open = !!(await ask({ type: 'DIALOG' }, 3000))?.open; }
        if (!open) { state.failed++; tabId = null; await log('PERIKSA MANUAL: halaman detail draf tidak muncul'); throw new Error('Berhenti agar tidak membuat draf ganda'); }
        (history[id] ||= []).push(p); // draf sudah ada
        await chrome.storage.local.set({ history });
        const it = nextItem(c.items);
        const title = it?.title || '';
        await log('Draf dibuat' + (title ? `, judul: ${title}` : ''));
        const w = await ask({ type: 'WIZARD', title, itemId: it?.id, descMode: c.descMode, descWord: c.descWord, promo: c.promo, ai: c.ai, monet: c.monet, rating: c.rating, visibility: c.visibility }, 420000);
        if (!w || w.error) { state.failed++; tabId = null; throw new Error(`PERIKSA MANUAL: ${w?.error || 'tidak ada jawaban'}. Draf sudah ada, lanjutkan manual di tab itu.`); }
        state.done++;
        await log('Disimpan: ' + w.msg);
        await sleep(700); // klip berikutnya: openTab me-refresh tab ini
      }
    }
  } catch (e) { await log(e.message); }
  state.running = false;
  await log(`Selesai. Berhasil ${state.done}, gagal ${state.failed}.`);
}
chrome.storage.local.get('state').then(({ state: s }) => { if (s?.running && !state) chrome.storage.local.set({ state: { ...s, running: false } }); });
chrome.runtime.onInstalled.addListener(({ reason }) => { // hanya saat pertama dipasang
  if (reason === 'install') chrome.tabs.create({ url: 'popup.html?welcome=1' });
});
chrome.action.onClicked.addListener((t) => { // halaman penuh, supaya pemilih file tidak menutupnya
  const v = t.url?.match(/\/video\/([\w-]{11})/)?.[1];
  const base = chrome.runtime.getURL('popup.html');
  chrome.tabs.query({}).then((l) => {
    const p = l.find((x) => x.url?.startsWith(base));
    if (p) chrome.tabs.update(p.id, { active: true });
    else chrome.tabs.create({ url: 'popup.html' + (v ? '?v=' + v : '') });
  });
});
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'VER') { reply(CODE); return; }
  if (m.type === 'START' && !state?.running) run(m);
  if (m.type === 'STOP') { stop = true; if (tabId) chrome.tabs.sendMessage(tabId, { type: 'ABORT' }).catch(() => {}); }
  if (m.type === 'RESET') chrome.storage.local.remove('history');
});

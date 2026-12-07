const $ = (i) => document.getElementById(i);
const CODE = '1.4.2'; // harus sama dengan CODE di background.js
// File di disk sudah baru tapi extension belum di-Reload -> proses potong masih kode lama
const stale = () => chrome.runtime.sendMessage({ type: 'VER' }).then((v) => v !== CODE, () => true);
const STALE = 'Extension belum di-Reload: proses potong masih memakai versi lama. Buka chrome://extensions, klik Reload (↻) di Potong Klip Video YouTube, lalu buka lagi halaman ini.';
stale().then((s) => { if (s) { $('staleBox').hidden = false; $('start').disabled = true; } });
const F = ['ids', 'h', 'm', 's', 'diffH', 'diff', 'diffS', 'count', 'startAt', 'descMode', 'descWord', 'visibility', 'promo', 'ai'];
const C = ['modeKlip', 'modeEditor', 'monet', 'rating'];
chrome.storage.local.get('form').then(async ({ form = {} }) => {
  F.forEach((k) => { if (form[k] != null && typeof form[k] !== 'boolean') $(k).value = form[k]; });
  C.forEach((k) => { if (form[k] != null) $(k).checked = !!form[k]; });
  summary();
  if (!$('ids').value) {
    const v = new URLSearchParams(location.search).get('v');
    if (v) { $('ids').value = v; summary(); }
  }
});

// ---------- Judul & thumbnail ----------
let items = []; // {id, title, img}
const saveItems = () => chrome.storage.local.set({ items });
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
function drawItems() {
  if (!items.length) { $('items').replaceChildren(el('div', 'empty', 'Belum ada judul. Judul dan thumbnail tidak akan diubah.')); return; }
  $('items').replaceChildren(...items.map((it, n) => {
    const row = el('div', 'row');
    const th = el('div', 'th'); if (it.img) { const im = el('img'); im.alt = ''; im.src = it.img; th.append(im); }
    const t = el('input'); t.type = 'text'; t.maxLength = 100; t.value = it.title; t.placeholder = 'Judul'; t.setAttribute('aria-label', 'Judul ' + (n + 1));
    t.oninput = () => { it.title = t.value; saveItems(); };
    const pic = el('button', '', it.img ? 'Ganti' : 'Thumbnail');
    pic.onclick = () => { target = it; $('files').multiple = false; $('files').click(); };
    const del = el('button', 'del', 'Hapus');
    del.onclick = () => { items = items.filter((x) => x !== it); saveItems(); drawItems(); };
    row.append(el('span', 'no', String(n + 1)), th, t, pic, del);
    return row;
  }));
}
let target = null;
const MAX_THUMB = 2000000; // di bawah batas 2 MB YouTube
async function shrink(f) {
  const bmp = await createImageBitmap(f);
  try {
    for (const side of [1920, 1280, 960]) {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // JPEG tidak punya transparansi
      g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const quality of [.92, .85, .75, .65]) {
        const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', quality));
        if (b && b.size < MAX_THUMB) return b;
      }
    }
  } finally { bmp.close(); }
  throw new Error('terlalu besar');
}
$('add').onclick = () => { items.push({ id: crypto.randomUUID(), title: '', img: '' }); saveItems(); drawItems(); };
$('addImg').onclick = () => { target = null; $('files').multiple = true; $('files').click(); };
$('files').onchange = async () => {
  for (const f of [...$('files').files]) {
    let file = f;
    try { if (f.size >= MAX_THUMB) file = await shrink(f); } catch { alert(`${f.name}: gambar tidak bisa dikompres, dilewati`); continue; }
    const img = await new Promise((ok, no) => { const x = new FileReader(); x.onload = () => ok(x.result); x.onerror = no; x.readAsDataURL(file); });
    if (target) target.img = img;
    else items.push({ id: crypto.randomUUID(), title: f.name.replace(/\.[^.]+$/, '').replace(/[<>_]/g, ' ').trim().slice(0, 100), img });
  }
  $('files').value = '';
  await saveItems(); drawItems();
};
chrome.storage.local.get(['items', 'form']).then((s) => {
  items = s.items || (s.form?.titles || '').split('\n').map((x) => x.trim()).filter(Boolean).map((title) => ({ id: crypto.randomUUID(), title, img: '' }));
  drawItems();
});
document.addEventListener('input', () => chrome.storage.local.set({ form: Object.fromEntries([...F.map((k) => [k, $(k).value]), ...C.map((k) => [k, $(k).checked])]) }));
$('start').onclick = async () => {
  if (await stale()) return alert(STALE);
  if ($('modeEditor').checked) return alert('Mode Editor belum tersedia. Pilih Klip dulu.');
  const n = (k) => Math.max(0, Number($(k).value) || 0);
  const ids = parseIds();
  const base = Math.round(n('h') * 3600 + n('m') * 60 + n('s')), diff = Math.round(n('diffH') * 3600 + n('diff') * 60 + n('diffS'));
  if (!ids.length) return alert('Isi minimal 1 video.');
  if (!base) return alert('Isi durasi klip.');
  const use = items.filter((x) => x.title.trim() || x.img).map((x) => ({ id: x.id, title: x.title.trim() }));
  const bad = use.find((x) => x.title.length > 100 || /[<>]/.test(x.title));
  if (bad) return alert('Judul maksimal 100 karakter, tanpa < atau >:\n' + bad.title);
  if ($('descMode').value === 'replace' && !$('descWord').value.trim()) return alert('Isi kata yang diganti.');
  chrome.runtime.sendMessage({ type: 'START', items: use, descMode: $('descMode').value, descWord: $('descWord').value.trim(), visibility: $('visibility').value, promo: $('promo').value, ai: $('ai').value, monet: $('monet').checked, rating: $('rating').checked, ids, base, diff, count: Math.max(1, Math.floor(n('count'))), startAt: Math.round(n('startAt') * 60), test: $('test').checked });
};
$('stop').onclick = () => chrome.runtime.sendMessage({ type: 'STOP' });
$('reset').onclick = () => confirm('Hapus catatan klip? Pemotongan akan mulai dari awal lagi.') && chrome.runtime.sendMessage({ type: 'RESET' });
const parseIds = () => [...new Set($('ids').value.split(/\s+/).map((s) => (s.match(/(?:video\/|v=|youtu\.be\/|live\/)([\w-]{11})/) || s.match(/^([\w-]{11})$/))?.[1]).filter(Boolean))];
function summary() {
  $('optDraft').disabled = $('modeEditor').checked;
  $('modeHint').hidden = !$('modeEditor').checked;
  const n = (k) => Math.max(0, Number($(k).value) || 0);
  const f = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(Math.round(s) % 60).padStart(2, '0')}`;
  const base = n('h') * 3600 + n('m') * 60 + n('s'), v = parseIds().length, c = Math.max(1, Math.floor(n('count')));
  const b = (t) => el('b', '', t);
  $('sumVid').replaceChildren(b(String(v)), ' video terbaca');
  $('sumDur').replaceChildren('Tiap klip ', b(`${f(base)} sampai ${f(base + Math.max(0, n('diffH') * 3600 + n('diff') * 60 + n('diffS') - 2))}`), ', maksimal ', b(`${v * c} klip`));
  $('wordBox').hidden = $('descMode').value !== 'replace';
}
document.addEventListener('input', summary);
async function render() {
  const { state } = await chrome.storage.local.get('state');
  const run = !!state?.running, log = $('log');
  $('start').disabled = run || !$('staleBox').hidden; $('stop').disabled = !run;
  $('status').textContent = run ? 'Berjalan' : 'Siap'; $('status').classList.toggle('on', run);
  $('nDone').textContent = state?.done || 0; $('nFail').textContent = state?.failed || 0;
  const lines = state?.log || [];
  log.replaceChildren(...(lines.length ? lines : ['Log muncul di sini setelah Mulai.']).map((x) => el('div',
    /GAGAL|PERIKSA|Berhenti/.test(x) ? 'bad' : /Percobaan|tidak ditemukan|tidak cukup/.test(x) ? 'warn' : /Disimpan|Selesai/.test(x) ? 'ok' : '', x)));
  log.scrollTop = log.scrollHeight;
}
render();
chrome.storage.onChanged.addListener((c) => { if (c.state) render(); });

// Info MCS, muncul sebentar saat pertama dipasang
if (new URLSearchParams(location.search).has('welcome')) {
  history.replaceState(null, '', location.pathname); // refresh tidak memunculkannya lagi
  const d = $('promo-mcs');
  let s = 10;
  const t = setInterval(() => { $('promoSec').textContent = --s; if (s <= 0) d.close(); }, 1000);
  d.addEventListener('close', () => clearInterval(t));
  $('promoClose').onclick = () => d.close();
  d.showModal();
}

// ---------- Lisensi MCS & jatah harian ----------
function showQuota(q, err) {
  const b = (t) => el('b', '', t);
  if (err) $('acct').replaceChildren(el('span', '', err));
  else if (q.unlimited) $('acct').replaceChildren('Lisensi ', b(q.account.serial), ': ', b('tanpa batas'), q.account.until ? ` · aktif sampai ${q.account.until}` : '');
  else $('acct').replaceChildren(q.account?.problem ? `${q.account.problem} · Gratis: ` : 'Gratis: ', 'sisa ', b(`${q.remaining} dari ${q.limit}`), ' klip hari ini');
  if (q?.limit) $('freeHint').textContent = `Gratis ${q.limit} klip per hari, dihitung bersama untuk semua profil di jaringan yang sama.`;
  $('login').hidden = !!q?.account;
  $('acctActs').hidden = !q?.account;
}
const refreshQuota = () => mcs('status').then((q) => showQuota(q), (e) => showQuota(null, e.message));
refreshQuota();
$('login').onsubmit = async (e) => {
  e.preventDefault();
  if (!$('serial').value.trim()) return;
  $('doLogin').disabled = true;
  try { showQuota(await mcs('license', { serial: $('serial').value.trim() })); $('serial').value = ''; }
  catch (x) { alert(x.message); }
  finally { $('doLogin').disabled = false; }
};
$('logout').onclick = async () => { if (!confirm('Lepas lisensi dari browser ini?')) return; await mcs('unlink').catch(() => {}); refreshQuota(); };
chrome.storage.onChanged.addListener((c) => { if (c.quota?.newValue) showQuota(c.quota.newValue); });

let aborted = false;
const LOAD = Math.random().toString(36);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
const q = (s) => [...document.querySelectorAll(s)].find(vis);
const on = (e) => e && !e.disabled && e.getAttribute('aria-disabled') !== 'true' && !/--disabled/.test(e.className);
async function wait(fn, ms, err) {
  for (const end = Date.now() + ms; Date.now() < end;) {
    if (aborted) throw new Error('Dihentikan');
    const v = fn(); if (v) return v;
    await sleep(100);
  }
  if (err) throw new Error(err);
}
// Elemen yang sama harus bertahan 1 detik sebelum dipakai
async function stable(fn, ms, err) {
  let last, since = 0;
  return wait(() => {
    const v = fn();
    if (!v || v !== last) { last = v; since = Date.now(); return null; }
    return Date.now() - since >= 400 ? v : null;
  }, ms, err);
}
const btn = (id) => [...document.querySelectorAll('button')].find((b) => vis(b) && on(b) && b.closest('#' + id));
// Buat draf: Studio punya beberapa tampilan, dicek berurutan:
// 1. IF tampilan lama: #save-button di control bar
// 2. ELSE IF tampilan baru: ytcp-button.ytveControlBarSaveButton
// 3. ELSE tombol filled di judul halaman, hanya saat editor klip terbuka (bukan tombol Buat klip di daftar)
const btnIn = (sel) => [...document.querySelectorAll('button')].find((b) => vis(b) && on(b) && b.closest(sel));
const draftOld = () => {
  const a = btnIn('ytve-control-bar #save-button, #save-button.ytve-control-bar');
  if (a) return a;
  const b = btnIn('ytcp-button.ytveControlBarSaveButton, .ytveControlBarSaveButton');
  if (b) return b;
  return null;
};
const draftNew = () => {
  if (!q('#set-as-start-button') && !q('ytve-editor') && !q('ytve-toolbar')) return null;
  return [...document.querySelectorAll(':is(.ytcpEntityPageMain, #main.ytcp-entity-page, ytcp-entity-page #main) ytcp-button-shape button.ytcpButtonShapeImpl--filled')]
    .find((b) => vis(b) && on(b) && !b.closest('[role=dialog], ytcp-dialog, ytcp-uploads-dialog, ytcp-feature-discovery-callout, ytve-editor, ytve-control-bar, ytve-toolbar, ytve-video-highlight-options-panel'));
};
const draftBtn = () => draftOld() || draftNew();
function press(b) {
  b.scrollIntoView({ block: 'center' });
  const r = b.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
  b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new MouseEvent('mousedown', o));
  b.dispatchEvent(new PointerEvent('pointerup', o)); b.dispatchEvent(new MouseEvent('mouseup', o));
  b.click();
}
const TIME = 'ytcp-media-timestamp-input input, input.ytcp-media-timestamp-input';
const label = () => (q('ytve-video-highlight-options-panel #duration-label')?.innerText || '').trim();

async function openEditor() {
  // Daftar klip kosong -> tombol filled di tengah; sudah ada klip -> tombol tonal di atas.
  const inMain = (kind) => [...document.querySelectorAll(`:is(.ytcpEntityPageMain, #main.ytcp-entity-page, ytcp-entity-page #main) button.ytcpButtonShapeImpl--${kind}`)]
    .find((b) => vis(b) && on(b) && !b.closest('[role=dialog], ytcp-dialog, ytcp-feature-discovery-callout, ytve-editor, ytve-control-bar'));
  const find = () => {
    const filled = inMain('filled');
    if (filled) return filled;
    return inMain('tonal');
  };
  // Klik pertama bisa hilang saat Studio belum siap: ulangi selama menu belum terbuka
  const menu = () => q('ytcp-text-menu #text-item-0');
  for (let k = 0; k < 4 && !menu(); k++) {
    const b = await stable(find, 30000, 'Tombol Buat klip tidak ditemukan');
    if (k % 2) press(b); else b.click();
    await wait(menu, 3000);
  }
  (await stable(menu, 3000, 'Menu klip tidak terbuka setelah 4 kali klik')).click();
  // Rentang waktu tertutup -> buka dulu
  await wait(() => q('ytve-toolbar') || q('#set-as-start-button'), 60000);
  await wait(() => q('#set-as-start-button'), 2000);
  if (!q('#set-as-start-button')) {
    const tg = [...document.querySelectorAll('#video-editor #toggle-button button')].find((b) => vis(b) && on(b) && !b.closest('ytcp-video-metadata-editor'));
    if (tg) press(tg);
  }
  await stable(() => q('#set-as-start-button') && q(TIME), 45000, 'Editor klip tidak terbuka');
  const v = await wait(() => [...document.querySelectorAll('video')].find((x) => Number.isFinite(x.duration) && x.duration > 0), 45000, 'Durasi video tidak terbaca');
  await sleep(400);
  return { duration: v.duration };
}
async function seek(t) {
  const i = q(TIME), want = t + ':00';
  i.focus(); i.select();
  document.execCommand('insertText', false, want);
  if (i.value !== want) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, want);
    i.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  }
  for (const k of ['keydown', 'keypress', 'keyup'])
    i.dispatchEvent(new KeyboardEvent(k, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, composed: true, cancelable: true }));
  i.dispatchEvent(new Event('change', { bubbles: true }));
  i.blur();
  // Format Studio: [jam:]menit:detik:frame. Kolom jam hilang untuk video di bawah 1 jam.
  const parts = (s) => s.split(/\D+/).filter(Boolean).map(Number);
  const total = (a) => a.reduce((n, x) => n * 60 + x, 0);
  const goal = total(parts(t));
  const secs = (s) => { const a = parts(s); return a.length >= 3 ? total(a.slice(0, -1)) : NaN; };
  // lanjut begitu titik pemutaran benar-benar pindah
  await wait(() => secs(document.querySelector('ytve-timeline-markers #playhead #label, #playhead ytve-playhead #label, ytve-playhead #label')?.textContent || '') === goal, 2000);
  await sleep(200);
  if (secs(q(TIME).value) !== goal) throw new Error(`Waktu ${t} ditolak (terbaca ${q(TIME).value})`);
}
async function setClip({ from, to }) {
  const before = label();
  await seek('0:00:05'); // geser dulu supaya posisi 0:00:00 juga terdaftar
  await seek(from);
  press(await stable(() => btn('set-as-start-button'), 8000, 'Tombol Mulai di sini tidak aktif'));
  await sleep(250);
  await seek(to);
  press(await stable(() => btn('set-as-end-button'), 8000, 'Tombol Akhiri di sini tidak aktif'));
  const okClip = await wait(() => label() !== before && /\d/.test(label()) && draftBtn(), 10000);
  if (!okClip) {
    const d = (e) => e ? `${e.tagName.toLowerCase()}#${e.id}.${[...e.classList].join('.')}`.slice(0, 120) : '-';
    const filled = [...document.querySelectorAll('button.ytcpButtonShapeImpl--filled')].filter(vis)
      .map((b) => `${b.getAttribute('aria-disabled')}@${d(b.parentElement?.parentElement)}<${d(b.parentElement?.parentElement?.parentElement)}`).join(' | ');
    throw new Error(`Pilihan klip tidak diterima Studio [label sebelum="${before}" sesudah="${label()}" lama=${!!draftOld()} baru=${!!draftNew()} filled: ${filled || 'tidak ada'}]`);
  }
  return { label: label() };
}
async function saveDraft() {
  const b = await stable(draftBtn, 10000, 'Buat draf tidak aktif');
  setTimeout(() => press(b), 100); // balas dulu: halaman bisa berpindah setelah klik
  return { ok: true };
}

// ---------- Dialog setelah Buat draf ----------
const D = 'ytcp-uploads-dialog';
const inDlg = (s) => q(`${D} ${s}`);
const dlgBtn = (id) => [...document.querySelectorAll(`${D} button`)].find((b) => {
  const h = b.closest('#' + id);
  return h && vis(b) && on(b) && !h.hasAttribute('disabled') && h.getAttribute('aria-disabled') !== 'true';
});
// Kirim rating: lewat #submit-button; cadangan = tombol filled di dialog selain Berikutnya/Simpan/Kembali
const ratingBtn = () => dlgBtn('submit-button') || [...document.querySelectorAll(
  `${D} ytpp-self-certification-questionnaire button.ytcpButtonShapeImpl--filled, ${D} ytcp-uploads-content-ratings button.ytcpButtonShapeImpl--filled`)]
  .find((b) => vis(b) && on(b) && !b.closest('#next-button, #done-button, #back-button'));
const checked = (e) => e?.getAttribute('aria-checked') === 'true' || e?.hasAttribute('checked');
async function tick(host, want = true) {
  const box = host.querySelector('#checkbox[role=checkbox]') || host;
  for (const el of [box, host]) {
    if (checked(box) === want) return;
    press(el);
    await wait(() => checked(box) === want, 2000);
  }
  if (checked(box) !== want) throw new Error('Kotak centang tidak bisa diubah');
}
async function pick(radio) {
  for (const el of [radio, radio.querySelector('#radioContainer') || radio]) {
    if (checked(radio)) return;
    press(el);
    await wait(() => checked(radio), 2000);
  }
  if (!checked(radio)) throw new Error('Pilihan tidak bisa dipilih');
}
async function setTitle(t) {
  const box = await wait(() => inDlg('#title-textarea #textbox'), 20000, 'Kotak judul tidak ditemukan');
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  box.focus();
  document.execCommand('selectAll');
  document.execCommand('insertText', false, t);
  await sleep(700);
  if (norm(box.innerText) !== norm(t)) throw new Error('Judul tidak terisi');
}
async function setPromo(yes) {
  const find = () => {
    const l = [...document.querySelectorAll(`${D} #paid-promotion .ytcpPaidProductPlacementSelectRadioButton`)].filter(vis);
    return l.length === 2 ? l[yes ? 0 : 1] : null; // urutan di Studio: Ya, Tidak
  };
  if (!find()) press(await stable(() => dlgBtn('toggle-button'), 10000, 'Setelan lanjutan tidak ditemukan'));
  await pick(await stable(find, 10000, 'Promosi berbayar tidak ditemukan'));
}
async function setAI(yes) {
  const find = () => {
    const l = [...document.querySelectorAll(`${D} #altered-content tp-yt-paper-radio-button`)].filter(vis);
    return l.length === 2 ? l[yes ? 0 : 1] : null; // urutan di Studio: Ya, Tidak
  };
  if (!find()) {
    const more = await stable(() => dlgBtn('toggle-button'), 10000, 'Setelan lanjutan tidak ditemukan');
    if (!find()) press(more);
  }
  await pick(await stable(find, 10000, 'Pilihan penggunaan AI tidak ditemukan'));
}
async function setMonet() {
  press(await wait(() => q(`${D} ytcp-video-monetization ytcp-icon-button.edit-button`), 15000, 'Tombol monetisasi tidak ditemukan'));
  const ED = 'ytcp-video-monetization-edit-dialog';
  const radio = await wait(() => q(`${ED} tp-yt-paper-radio-button#radio-on`), 8000, 'Pilihan monetisasi tidak terbuka');
  const had = checked(radio);
  await pick(radio);
  const save = () => [...document.querySelectorAll(`${ED} button`)].find((b) => vis(b) && on(b) && b.closest('#save-button, ytcp-button[dialog-confirm]'));
  const b = await wait(save, had ? 2000 : 6000);
  if (b) press(b);
  else if (had) {
    const x = [...document.querySelectorAll(`${ED} button`)].find((e) => vis(e) && e.closest('#cancel-button, ytcp-button[dialog-dismiss]'));
    if (x) press(x); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
  } else throw new Error('Tombol Selesai monetisasi tidak aktif');
  await wait(() => !q(`${ED} tp-yt-paper-radio-button#radio-on`), 8000, 'Dialog monetisasi tidak tertutup');
}
function findInBox(box, word, nth) { // kata ke-nth di dalam deskripsi
  const w = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  for (let n, c = 0; (n = w.nextNode());) {
    for (let i = n.data.indexOf(word); i >= 0; i = n.data.indexOf(word, i + word.length)) {
      if (c++ === nth) { const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + word.length); return g; }
    }
  }
  return null;
}
async function setDesc(title, mode, word) {
  const box = await wait(() => inDlg('#description-textarea #textbox'), 15000, 'Kotak deskripsi tidak ditemukan');
  const sel = getSelection();
  box.focus();
  if (mode === 'top') {
    const had = box.innerText.trim();
    const g = document.createRange(); g.setStart(box, 0); g.collapse(true);
    sel.removeAllRanges(); sel.addRange(g);
    document.execCommand('insertText', false, had ? title + '\n\n' : title);
    await sleep(600);
    if (!box.innerText.trim().startsWith(title)) throw new Error('Judul tidak masuk ke deskripsi');
  } else {
    let n = 0;
    while (findInBox(box, word, n)) n++;
    if (!n) return 'kata deskripsi tidak ditemukan';
    for (let i = n - 1; i >= 0; i--) {
      sel.removeAllRanges(); sel.addRange(findInBox(box, word, i));
      document.execCommand('insertText', false, title);
      await sleep(200);
    }
    if (!box.innerText.includes(title)) throw new Error('Kata di deskripsi tidak terganti');
  }
  box.blur();
  return 'deskripsi';
}
async function setThumb(itemId) {
  const { items = [] } = await chrome.storage.local.get('items');
  const img = items.find((x) => x.id === itemId)?.img;
  if (!img) return false;
  const blob = await (await fetch(img)).blob();
  const root = () => document.querySelector(`${D} ytcp-video-custom-still-editor`) || document.querySelector(`${D} ytcp-thumbnail-editor`);
  const input = await wait(() => document.querySelector(`${D} ytcp-thumbnail-uploader input[type=file], ${D} ytcp-thumbnail-editor input[type=file], ${D} ytcp-video-custom-still-editor input[type=file]`), 15000, 'Upload thumbnail tidak ditemukan');
  const srcs = () => [...(root()?.querySelectorAll('img') || [])].map((x) => x.src.slice(0, 200) + x.src.length).join('|');
  const before = srcs();
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'thumb.' + (blob.type === 'image/png' ? 'png' : 'jpg'), { type: blob.type }));
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(() => srcs() !== before, 30000, 'Thumbnail tidak masuk');
  return true;
}
async function wizard({ itemId, descMode, descWord, title, promo, ai, monet, rating, visibility }) {
  await wait(() => inDlg('#title-textarea #textbox'), 30000, 'Halaman detail draf tidak tampil');
  await sleep(500);
  const notes = [];
  if (title) { await setTitle(title); notes.push('judul'); }
  if (title && descMode) notes.push(await setDesc(title, descMode, descWord));
  if (itemId && await setThumb(itemId)) notes.push('thumbnail');
  if (promo) { await setPromo(promo === 'yes'); notes.push('promosi berbayar'); }
  if (ai) { await setAI(ai === 'yes'); notes.push(ai === 'yes' ? 'AI: ya' : 'AI: tidak'); }
  let monetDone = false, ratingDone = false;
  const step = () => document.querySelector(`${D} [id^="step-badge"][aria-selected="true"]`)?.id
    || document.querySelector(D)?.getAttribute('workflow-step') || '';
  for (let n = 0; n < 12; n++) {
    await sleep(400);
    // Tunggu isi halaman tampil, jangan sampai terlewat
    if (monet && !monetDone && step() === 'step-badge-1') await wait(() => inDlg('ytcp-video-monetization .m10n-text'), 15000);
    if (rating && monetDone && !ratingDone && step() === 'step-badge-2') await wait(() => inDlg('ytcp-checkbox-lit.all-none-checkbox'), 10000);
    if (monet && !monetDone && inDlg('ytcp-video-monetization .m10n-text')) { await setMonet(); monetDone = true; notes.push('monetisasi aktif'); }
    const none = rating && !ratingDone && inDlg('ytcp-checkbox-lit.all-none-checkbox');
    if (none) { await tick(none); ratingDone = true; notes.push('rating dicentang'); }
    // IF Kirim rating muncul -> klik sampai terkirim; kalau tidak -> Berikutnya
    if (rating && (none || ratingBtn())) {
      if (await stable(ratingBtn, none ? 8000 : 2500)) {
        let sent = false;
        for (let k = 0; k < 3 && !sent; k++) {
          const b = ratingBtn();
          if (!b) { sent = true; break; }
          press(b);
          sent = !!(await wait(() => !ratingBtn(), 10000));
        }
        if (!sent) throw new Error('Kirim rating tidak terkirim');
        ratingDone = true;
        notes.push('rating dikirim');
      }
    }
    if (dlgBtn('done-button')) break;
    const before = step();
    press(await stable(() => dlgBtn('next-button'), 60000, 'Tombol Berikutnya tidak aktif'));
    if (before) await wait(() => step() !== before, 15000, 'Halaman tidak berpindah setelah Berikutnya');
  }
  const done = () => dlgBtn('done-button');
  await wait(() => inDlg('#done-button'), 10000, 'Halaman terakhir tidak tercapai');
  if (monet && !monetDone) throw new Error('Monetisasi tidak tampil, draf belum disimpan');
  if (visibility === 'DRAFT') { // tutup tanpa Simpan: klip tetap draf
    await sleep(2000); // beri waktu Studio menyimpan isi draf
    const x = () => [...document.querySelectorAll(`${D} #ytcp-uploads-dialog-close-button button, ${D} button#ytcp-uploads-dialog-close-button, ${D} #ytcp-uploads-dialog-close-button`)].find((b) => vis(b) && on(b));
    for (let k = 0; k < 3 && inDlg('#done-button'); k++) {
      press(await stable(x, 15000, 'Tombol tutup draf tidak ditemukan'));
      await wait(() => !inDlg('#done-button'), 10000);
    }
    if (inDlg('#done-button')) throw new Error('Dialog draf tidak tertutup');
    if (rating && !ratingDone) notes.push('kuesioner rating tidak tampil');
    return { msg: ['tetap draf', ...notes].join(', ') };
  }
  if (visibility) await pick(await wait(() => inDlg(`tp-yt-paper-radio-button[name="${visibility}"]`), 10000, 'Pilihan visibilitas tidak ditemukan'));
  press(await stable(done, 60000, 'Tombol Simpan tidak aktif'));
  // Setelah Simpan: dialog "masih diproses" / bagikan -> klik Tutup dulu, baru refresh
  const CL = ['ytcp-uploads-still-processing-dialog', 'ytcp-video-share-dialog'];
  const closeBtn = () => [...document.querySelectorAll(CL.map((x) => `${x} #close-button button`).join(','))].find((b) => vis(b) && on(b));
  await wait(() => closeBtn() || !inDlg('#done-button'), 90000, 'Simpan belum selesai');
  if (await stable(closeBtn, 5000)) {
    for (let k = 0; k < 3 && closeBtn(); k++) { press(closeBtn()); await wait(() => !closeBtn(), 5000); }
    if (closeBtn()) throw new Error('Dialog setelah Simpan tidak tertutup');
  }
  if (rating && !ratingDone) notes.push('kuesioner rating tidak tampil');
  return { msg: notes.join(', ') || 'tanpa perubahan' };
}
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m.type === 'ABORT') { aborted = true; return; }
  if (m.type === 'PING') { reply({ ok: true, load: LOAD, path: location.pathname }); return; }
  if (m.type === 'DIALOG') { reply({ open: !!inDlg('#title-textarea #textbox') }); return; }
  const f = { OPEN_EDITOR: openEditor, SET_CLIP: setClip, SAVE: saveDraft, WIZARD: wizard }[m.type];
  if (!f) return;
  aborted = false;
  f(m).then(reply, (e) => reply({ error: e.message }));
  return true;
});

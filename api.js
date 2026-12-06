// Kuota harian lewat server MCS: gratis 50 klip/hari, serial lisensi MCS aktif = tanpa batas.
const MCS_API = 'https://mcs.sopian.web.id/api/clip/';
async function deviceId() {
  const { device } = await chrome.storage.local.get('device');
  if (device) return device;
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await chrome.storage.local.set({ device: id });
  return id;
}
async function mcs(path, body = {}) {
  let r;
  try {
    r = await fetch(MCS_API + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'mcs' },
      body: JSON.stringify({ ...body, device: await deviceId() }),
    });
  } catch { throw new Error('Server MCS tidak terjangkau. Periksa internet lalu coba lagi.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || `Server MCS menolak (${r.status})`), { code: data.code });
  if ('limit' in data) await chrome.storage.local.set({ quota: data }).catch(() => {});
  return data;
}

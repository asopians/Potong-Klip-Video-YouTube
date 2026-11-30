// Semua dalam detik. Hasil: {start, end} atau null bila sisa video tidak cukup.
function planClip(start, total, base, diff, rnd = Math.random) {
  const min = base, hi = Math.min(base + Math.max(0, diff - 2), /* 2 dtk cadangan pembulatan Studio */ Math.floor(total) - start);
  if (hi < min) return null;
  return { start, end: start + min + Math.floor(rnd() * (hi - min + 1)) };
}
function hms(s) {
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

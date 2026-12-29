const API = 'https://api.github.com/repos/diamondkingacedemy-hash/hq-cloud/contents/';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

const plain = new Map();
async function meta() { const r = await (await caches.open('hqc-meta')).match('meta'); return r ? r.json() : null; }
const hex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));

async function file(id) {
  const m = await meta();
  if (!m) throw new Error('Open the page and unlock it first.');
  const it = m.media[id]; if (!it) throw new Error('This file is only on the PC (too big for the cloud copy).');
  const hit = plain.get(id); if (hit && hit.name === it.name) return hit;
  const store = await caches.open('hqc-media');
  let enc = await store.match(it.name);
  if (!enc) {
    let r;
    try { r = await fetch(API + it.name + '?ref=media', { cache: 'no-store', headers: { Authorization: 'Bearer ' + m.gh, Accept: 'application/vnd.github.raw+json' } }); }
    catch (x) { throw new Error('No internet, and this file is not saved on this device yet. Next time you are online, tap "Save for offline" in the orange bar.'); }
    if (!r.ok) throw new Error('Not uploaded yet (HTTP ' + r.status + '). The PC uploads media in the background; try again later.');
    await store.put(it.name, r.clone()); enc = r;
  }
  const all = new Uint8Array(await enc.arrayBuffer());
  const k = await crypto.subtle.importKey('raw', hex(m.key), 'AES-GCM', false, ['decrypt']);
  const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, k, all.slice(12));
  const out = { buf, type: it.type, name: it.name };
  plain.set(id, out); while (plain.size > 3) plain.delete(plain.keys().next().value);
  const keep = new Set(Object.values(m.media).map(x => x.name));
  store.keys().then(ks => ks.forEach(q => { const n = new URL(q.url).pathname.split('/').pop(); if (!keep.has(n)) store.delete(q); }));
  return out;
}

self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), scope = new URL(self.registration.scope);
  if (e.request.mode === 'navigate' && u.origin === scope.origin) {
    const key = u.origin + u.pathname;
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open('hqc-off').then(x => x.put(key, c)); } return r; })
      .catch(async () => (await (await caches.open('hqc-off')).match(key)) || Response.error()));
    return;
  }
  if (u.origin !== scope.origin || !u.pathname.startsWith(scope.pathname + 'media/')) return;
  const id = decodeURIComponent(u.pathname.slice((scope.pathname + 'media/').length));
  e.respondWith((async () => {
    try {
      const f = await file(id), size = f.buf.byteLength;
      const h = { 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
      if (u.searchParams.get('dl')) h['Content-Disposition'] = `attachment; filename="${id}.${(f.type.split('/')[1] || 'bin').replace('mpeg', 'mp3')}"`;
      const m = /bytes=(\d*)-(\d*)/.exec(e.request.headers.get('range') || '');
      if (m) {
        let a = m[1] === '' ? size - +m[2] : +m[1], b = m[1] !== '' && m[2] !== '' ? +m[2] : size - 1;
        a = Math.max(0, a); b = Math.min(size - 1, b);
        if (a > b) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
        return new Response(f.buf.slice(a, b + 1), { status: 206, headers: { ...h, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': String(b - a + 1) } });
      }
      return new Response(f.buf, { status: 200, headers: { ...h, 'Content-Length': String(size) } });
    } catch (err) {
      return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font:16px system-ui;padding:24px;background:#0f1115;color:#e8e9ec"><p>${String(err.message || err).replace(/</g, '&lt;')}</p><p><a style="color:#8ab4ff" href="${scope.pathname}">Back</a></p>`, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
  })());
});

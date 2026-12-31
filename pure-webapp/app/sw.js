/* SECOND BRAIN service worker: mabilis na pagbukas, offline screen, at Android "Share" */
const VERSION = 'sb-v4.0-pure';
const SHELL = ['./', './index.html', './manifest.webmanifest', './config.js',
               './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'sb-share').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);

  // Android Share -> SECOND BRAIN (text from Messenger/Gmail, audio from Voice Recorder)
  if (req.method === 'POST' && url.pathname.endsWith('/share-target')) {
    e.respondWith(receiveShare(req));
    return;
  }

  // Only the app's own files. Server calls (script.google.com) are never cached.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // Network first (laging pinakabagong version), cache kapag offline.
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })
      .then(r => r || caches.match('./index.html')))
  );
});

async function receiveShare(req) {
  try {
    const fd = await req.formData();
    const text = ['title', 'text', 'url'].map(k => fd.get(k)).filter(Boolean).join('\n');
    const file = fd.get('audio');
    const c = await caches.open('sb-share');
    await c.put('shared-text', new Response(text || ''));
    if (file && file.size) {
      await c.put('shared-file', new Response(file, { headers: { 'content-type': file.type || 'audio/mpeg' } }));
    } else {
      await c.delete('shared-file');
    }
  } catch (err) { /* ignore: open the app anyway */ }
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

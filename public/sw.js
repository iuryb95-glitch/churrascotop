// Service worker da Agenda Buffet Churrasco Top.
// Guarda só os arquivos do aplicativo (páginas, scripts, imagens, fontes) para abrir rápido.
// Os dados (Supabase) nunca passam por aqui: vão sempre direto para o banco.
const VERSAO = 'bct-v1';
const BASICO = ['/', '/manifest.webmanifest', '/img/logo-w.png', '/img/frase-w.png', '/img/icon-256.png', '/img/pwa-192.png', '/img/pwa-512.png'];
const FONTES = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSAO).then(c => c.addAll(BASICO)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VERSAO).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const guardar = (req, res) => {
  if (res && (res.ok || res.type === 'opaque')) { const copia = res.clone(); caches.open(VERSAO).then(c => c.put(req, copia)); }
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mesmo = url.origin === self.location.origin;
  if (!mesmo && !FONTES.includes(url.origin)) return; // Supabase e o resto: direto pela rede
  if (mesmo && url.pathname.startsWith('/api')) return; // banco local (npm run dev / npm start)

  // Páginas: sempre a versão mais nova; sem internet, a última guardada
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => guardar('/', r)).catch(() => caches.match('/')));
    return;
  }
  // Scripts e estilos com nome único (/assets/...): nunca mudam, podem vir da cópia
  if (mesmo && url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then(c => c || fetch(req).then(r => guardar(req, r))));
    return;
  }
  // Imagens, manifest e fontes: mostra a cópia e atualiza por trás
  e.respondWith(caches.match(req).then(c => {
    const rede = fetch(req).then(r => guardar(req, r)).catch(() => c);
    return c || rede;
  }));
});

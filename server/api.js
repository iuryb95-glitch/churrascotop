// Banco local em JSON: guarda tudo em data/db.json no formato
// { "colecao": { "idDoDocumento": { ...dados } } }
// Rotas:
//   GET    /api/db            -> banco inteiro
//   PUT    /api/doc/col/id    -> grava o documento (substitui)
//   PATCH  /api/doc/col/id    -> mescla campos no documento
//   DELETE /api/doc/col/id    -> apaga o documento
//   GET    /api/events        -> atualizações ao vivo (Server-Sent Events)
//   GET    /api/info          -> endereços da rede local
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(a, b) {
  const o = isObj(a) ? { ...a } : {};
  for (const [k, v] of Object.entries(b || {})) o[k] = isObj(v) && isObj(o[k]) ? deepMerge(o[k], v) : v;
  return o;
}

export function createApi(dataDir) {
  const file = path.join(dataDir, 'db.json');
  const bkDir = path.join(dataDir, 'backups');
  fs.mkdirSync(bkDir, { recursive: true });
  let db = {};
  if (fs.existsSync(file)) db = JSON.parse(fs.readFileSync(file, 'utf8') || '{}');
  else fs.writeFileSync(file, '{}');

  const clients = new Set();
  let lastBk = '';
  function persist() {
    // uma cópia por dia, antes da primeira gravação do dia
    const day = new Date().toISOString().slice(0, 10);
    if (day !== lastBk) {
      const bk = path.join(bkDir, `db-${day}.json`);
      if (!fs.existsSync(bk) && fs.existsSync(file)) fs.copyFileSync(file, bk);
      lastBk = day;
    }
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
    fs.renameSync(tmp, file);
  }
  function broadcast(msg) {
    const s = `data: ${JSON.stringify(msg)}\n\n`;
    for (const res of clients) res.write(s);
  }
  const readBody = req => new Promise((ok, no) => {
    let s = '';
    req.on('data', c => (s += c));
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(e); } });
    req.on('error', no);
  });
  const send = (res, code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  };

  return async function api(req, res, next) {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/api/')) return next ? next() : false;
    try {
      if (url.pathname === '/api/db' && req.method === 'GET') return send(res, 200, db);
      if (url.pathname === '/api/info') {
        const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
        return send(res, 200, { ips });
      }
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
        res.write(': ok\n\n');
        clients.add(res);
        const ping = setInterval(() => res.write(': ping\n\n'), 25000);
        req.on('close', () => { clearInterval(ping); clients.delete(res); });
        return;
      }
      const m = url.pathname.match(/^\/api\/doc\/([^/]+)\/([^/]+)$/);
      if (m) {
        const col = decodeURIComponent(m[1]), id = decodeURIComponent(m[2]);
        const origin = req.headers['x-client'] || '';
        if (req.method === 'GET') return send(res, 200, db[col]?.[id] ?? null);
        if (req.method === 'DELETE') {
          if (db[col]) delete db[col][id];
          persist(); broadcast({ col, id, data: null, origin });
          return send(res, 200, { ok: true });
        }
        if (req.method === 'PUT' || req.method === 'PATCH') {
          const body = await readBody(req);
          db[col] = db[col] || {};
          db[col][id] = req.method === 'PUT' ? body : deepMerge(db[col][id], body);
          persist(); broadcast({ col, id, data: db[col][id], origin });
          return send(res, 200, { ok: true });
        }
      }
      send(res, 404, { erro: 'rota não encontrada' });
    } catch (e) {
      send(res, 500, { erro: String(e && e.message || e) });
    }
  };
}

// Servidor de produção: serve a pasta dist (gerada por "npm run build") e o banco JSON.
// Uso: npm run build && npm start   ->   http://localhost:3000
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './server/api.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(dir, 'dist');
const api = createApi(path.join(dir, 'data'));
const PORT = Number(process.env.PORT) || 3000;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json','.ico': 'image/x-icon' };

http.createServer((req, res) => {
  api(req, res, () => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let f = path.normalize(path.join(dist, p));
    if (!f.startsWith(dist)) { res.writeHead(403); return res.end(); }
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(dist, 'index.html');
    if (!fs.existsSync(f)) { res.writeHead(500); return res.end('Rode "npm run build" antes de "npm start".'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
}).listen(PORT, '0.0.0.0', () => console.log(`Agenda Buffet Churrasco Top em http://localhost:${PORT}`));

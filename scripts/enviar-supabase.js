// Envia o banco local (data/db.json) para o Supabase e confere documento por documento.
// Precisa no .env: VITE_SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY (a chave secreta, só para este script).
// Uso: npm run enviar-supabase
// Pode rodar de novo: atualiza os documentos com o mesmo nome, não apaga nada que já estiver lá.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';

for (const l of (fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '').split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const url = process.env.VITE_SUPABASE_URL, chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !chave) { console.error('Faltam VITE_SUPABASE_URL e/ou SUPABASE_SERVICE_ROLE_KEY no arquivo .env'); process.exit(1); }

const sb = createClient(url, chave, { auth: { persistSession: false } });
const banco = JSON.parse(fs.readFileSync('data/db.json', 'utf8'));
const linhas = [];
for (const [col, docs] of Object.entries(banco)) for (const [id, data] of Object.entries(docs || {})) linhas.push({ col, id, data });

for (let i = 0; i < linhas.length; i += 200) {
  const { error } = await sb.from('docs').upsert(linhas.slice(i, i + 200));
  if (error) { console.error('Erro ao enviar:', error.message); process.exit(1); }
}
console.log(`Enviados ${linhas.length} documentos.`);

// conferência: lê tudo de volta e compara
const lido = {};
for (let i = 0; ; i += 1000) {
  const { data, error } = await sb.from('docs').select('col,id,data').order('col').order('id').range(i, i + 999);
  if (error) { console.error('Erro ao conferir:', error.message); process.exit(1); }
  for (const r of data) lido[r.col + '/' + r.id] = r.data;
  if (data.length < 1000) break;
}
const ordena = v => Array.isArray(v) ? v.map(ordena) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, ordena(v[k])])) : v;
let dif = 0;
for (const l of linhas) if (JSON.stringify(ordena(lido[l.col + '/' + l.id])) !== JSON.stringify(ordena(l.data))) { dif++; console.log('Diferente:', l.col + '/' + l.id); }
const porCol = linhas.reduce((a, l) => ({ ...a, [l.col]: (a[l.col] || 0) + 1 }), {});
console.log('Por coleção:', porCol);
console.log(dif ? `ATENÇÃO: ${dif} documento(s) diferentes.` : 'Conferido: tudo igual ao data/db.json.');

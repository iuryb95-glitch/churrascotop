// Cliente do banco. Mesma "cara" da API usada no sistema original:
// db.collection('x').doc('id').set(...), db.doc('x/id').onSnapshot(...), etc.
// Com VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no .env, usa o Supabase (com login).
// Sem elas, usa o banco JSON local (data/db.json) servido em /api.
import { createClient } from '@supabase/supabase-js';

const SB_URL = import.meta.env.VITE_SUPABASE_URL;
const SB_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const usaSupabase = !!(SB_URL && SB_KEY);

const CLIENT = Math.random().toString(36).slice(2);
const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const clone = v => (v === undefined ? v : structuredClone(v));
function deepMerge(a, b) {
  const o = isObj(a) ? { ...a } : {};
  for (const [k, v] of Object.entries(b || {})) o[k] = isObj(v) && isObj(o[k]) ? deepMerge(o[k], v) : v;
  return o;
}
const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Guarda os dados em memória e avisa as telas. "enviar" grava no banco de verdade.
function criarDb(store, enviar) {
  const subs = new Set(); // {col, id|null, cb}
  const docSnap = (col, id) => {
    const d = store[col]?.[id];
    return { id, exists: d !== undefined, data: () => clone(d), metadata: { fromCache: false, hasPendingWrites: false } };
  };
  const colSnap = col => ({
    docs: Object.keys(store[col] || {}).map(id => docSnap(col, id)),
    metadata: { fromCache: false, hasPendingWrites: false },
  });
  const notify = (col, id) => {
    for (const s of subs) if (s.col === col && (s.id === null || s.id === id)) {
      try { s.cb(s.id === null ? colSnap(col) : docSnap(col, id)); } catch (e) { console.error(e); }
    }
  };
  const aplicar = (col, id, data) => {
    const atual = store[col]?.[id];
    if (data === null ? atual === undefined : igual(atual, data)) return; // nada mudou (ex.: eco da própria gravação)
    store[col] = store[col] || {};
    if (data === null) delete store[col][id]; else store[col][id] = data;
    notify(col, id);
  };
  const trocarTudo = novo => {
    const cols = new Set([...Object.keys(store), ...Object.keys(novo)]);
    for (const k of Object.keys(store)) delete store[k];
    Object.assign(store, novo);
    cols.forEach(c => { for (const s of subs) if (s.col === c) notify(c, s.id); });
  };
  const docRef = (col, id) => ({
    id,
    async set(data) { const d = clone(data); aplicar(col, id, d); await enviar('set', col, id, d); },
    async update(patch) { aplicar(col, id, deepMerge(store[col]?.[id], clone(patch))); await enviar('patch', col, id, clone(patch)); },
    async delete() { aplicar(col, id, null); await enviar('delete', col, id); },
    async get() { return docSnap(col, id); },
    onSnapshot(cb) { const s = { col, id, cb }; subs.add(s); queueMicrotask(() => subs.has(s) && cb(docSnap(col, id))); return () => subs.delete(s); },
  });
  const db = {
    collection: col => ({
      doc: id => docRef(col, id || novoId()),
      onSnapshot(cb) { const s = { col, id: null, cb }; subs.add(s); queueMicrotask(() => subs.has(s) && cb(colSnap(col))); return () => subs.delete(s); },
    }),
    doc: p => { const [col, id] = p.split('/'); return docRef(col, id); },
  };
  return { db, aplicar, trocarTudo };
}

// ---------- banco JSON local ----------
async function conectarLocal(userLocal) {
  const r = await fetch('/api/db', { cache: 'no-store' });
  if (!r.ok) throw new Error('sem banco');
  const store = await r.json();
  const M = { set: 'PUT', patch: 'PATCH', delete: 'DELETE' };
  const { db, aplicar, trocarTudo } = criarDb(store, async (op, col, id, body) => {
    const r = await fetch(`/api/doc/${encodeURIComponent(col)}/${encodeURIComponent(id)}`, {
      method: M[op], headers: { 'Content-Type': 'application/json', 'X-Client': CLIENT }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw Object.assign(new Error('falha ao salvar'), { code: 'save_failed' });
  });
  try {
    const es = new EventSource('/api/events');
    es.onmessage = e => { const m = JSON.parse(e.data); if (m.origin !== CLIENT) aplicar(m.col, m.id, m.data); };
    let caiu = false;
    es.onerror = () => { caiu = true; };
    es.onopen = async () => {
      if (!caiu) return; caiu = false;
      try { trocarTudo(await (await fetch('/api/db', { cache: 'no-store' })).json()); } catch {}
    };
  } catch {}
  return { db, user: userLocal };
}

// ---------- Supabase ----------
function telaLogin(sb, aviso = '') {
  const box = document.getElementById('login'), f = document.getElementById('loginForm'), msg = document.getElementById('loginMsg');
  document.getElementById('splash')?.remove();
  box.hidden = false; msg.textContent = aviso;
  f.email.focus();
  return new Promise(resolve => {
    f.onsubmit = async e => {
      e.preventDefault();
      const bt = f.querySelector('button'); bt.disabled = true; msg.textContent = 'Entrando…';
      const { data, error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.senha.value });
      bt.disabled = false;
      if (error) { msg.textContent = error.message === 'Invalid login credentials' ? 'E-mail ou senha incorretos.' : 'Não foi possível entrar: ' + error.message; return; }
      f.senha.value = ''; box.hidden = true; resolve(data.session);
    };
  });
}

async function carregarTudo(sb) {
  const store = {};
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from('docs').select('col,id,data').order('col').order('id').range(i, i + 999);
    if (error) throw error;
    for (const r of data) (store[r.col] ||= {})[r.id] = r.data;
    if (data.length < 1000) break;
  }
  return store;
}

async function conectarSupabase() {
  const sb = createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  let { data: { session } } = await sb.auth.getSession();
  if (!session) session = await telaLogin(sb);
  const uid = session.user.id;
  const { data: perfil } = await sb.from('perfis').select('papel,nome,email').eq('user_id', uid).maybeSingle();
  if (!perfil) {
    await sb.auth.signOut();
    await telaLogin(sb, 'Este usuário ainda não tem acesso ao sistema. Fale com o administrador.');
    location.reload();
    return new Promise(() => {});
  }
  const store = await carregarTudo(sb);
  const erro = e => Object.assign(new Error(e?.message || 'falha ao salvar'), { code: 'save_failed' });
  let recarregarDoc = async () => {};
  const { db, aplicar, trocarTudo } = criarDb(store, async (op, col, id, body) => {
    let r;
    if (op === 'set') r = await sb.from('docs').upsert({ col, id, data: body });
    else if (op === 'patch') r = await sb.rpc('doc_patch', { p_col: col, p_id: id, p_patch: body });
    else r = await sb.from('docs').delete().eq('col', col).eq('id', id);
    if (r.error) { await recarregarDoc(col, id); throw erro(r.error); }
  });
  // se a gravação falhar, volta a tela para o que está de fato no banco
  recarregarDoc = async (col, id) => {
    try { const { data } = await sb.from('docs').select('data').eq('col', col).eq('id', id).maybeSingle(); aplicar(col, id, data ? data.data : null); } catch {}
  };
  let caiu = false;
  sb.channel('docs-ao-vivo')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, p => {
      if (p.eventType === 'DELETE') { if (p.old?.col) aplicar(p.old.col, p.old.id, null); }
      else if (p.new?.col) aplicar(p.new.col, p.new.id, p.new.data);
    })
    .subscribe(async st => {
      if (st === 'SUBSCRIBED') { if (caiu) { caiu = false; try { trocarTudo(await carregarTudo(sb)); } catch {} } }
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') caiu = true;
    });
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') location.reload(); });

  const NOMES = { local: 'Administração', comprador: 'Comprador' };
  const user = {
    papel: perfil.papel, email: perfil.email || session.user.email,
    id: async () => uid,
    isOwner: async () => perfil.papel === 'admin',
    can: async () => true,
    profiles: async ids => {
      const { data } = await sb.from('perfis').select('user_id,nome,email').in('user_id', ids.filter(i => /^[0-9a-f-]{36}$/.test(i)));
      const m = Object.fromEntries((data || []).map(p => [p.user_id, { name: p.nome || p.email }]));
      return Object.fromEntries(ids.map(i => [i, m[i] || { name: NOMES[i] || '' }]));
    },
    sair: () => sb.auth.signOut(),
  };
  return { db, user };
}

export async function conectar(userLocal) {
  return usaSupabase ? conectarSupabase() : conectarLocal(userLocal);
}

// Baixa um arquivo pelo navegador (substitui o "downloads" do Claude)
export function baixar(filename, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

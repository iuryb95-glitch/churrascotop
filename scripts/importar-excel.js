// Importa o backup em Excel para o banco local data/db.json
// Uso: npm run importar -- "Agenda Buffet backup 2026-12-04.xlsx" [--forcar]
import fs from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx';

const args = process.argv.slice(2);
const forcar = args.includes('--forcar');
const arq = args.find(a => !a.startsWith('--')) || 'Agenda Buffet backup 2026-12-04.xlsx';
const dbFile = path.resolve('data/db.json');

if (fs.existsSync(dbFile) && !forcar) {
  const atual = JSON.parse(fs.readFileSync(dbFile, 'utf8') || '{}');
  if (Object.keys(atual.reservas || {}).length) {
    console.error('data/db.json já tem agendamentos. Para substituir tudo, rode de novo com --forcar (uma cópia será guardada em data/backups).');
    process.exit(1);
  }
}

const wb = XLSX.readFile(arq);
const AG = XLSX.utils.sheet_to_json(wb.Sheets['Agendamentos'], { defval: '' });
const PG = wb.Sheets['Pagamentos'] ? XLSX.utils.sheet_to_json(wb.Sheets['Pagamentos'], { defval: '' }) : [];

const ADC = [
  { id: 'mousse-cupuacu', n: 'Mousse de cupuaçu', v: 175, s: true },
  { id: 'mousse-chocolate', n: 'Mousse de chocolate', v: 175, s: true },
  { id: 'mousse-maracuja', n: 'Mousse de maracujá', v: 175, s: true },
  { id: 'taca-felicidade', n: 'Taça da felicidade', v: 250, s: true },
];
const PRC = { valorPessoa: 70, pacotes: [{ p: 30, v: 2500 }, { p: 40, v: 3000 }] };
const FK = ['modo', 'valorPessoa', 'valorPacote', 'pagamentos', 'estornos', 'histFin', 'precoExtras', 'pacotesSnap'];

const iso = s => { s = String(s || '').trim(); const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
const num = v => Number(String(v).replace(',', '.')) || 0;
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
let seq = 0;
const uid = p => p + Date.now().toString(36) + (seq++).toString(36).padStart(3, '0');
const agora = new Date().toISOString();
const H = txt => ({ t: agora, por: 'local', txt });

// "1 TAÇA DA FELICIDADE - 1 MOUSSE DE MARACUJÁ (CORTESIA)"
function extrasDe(txt) {
  if (!String(txt).trim()) return [];
  return String(txt).split(' - ').map(p => {
    let s = p.trim(), cortesia = false;
    if (/\(CORTESIA\)/i.test(s)) { cortesia = true; s = s.replace(/\(CORTESIA\)/i, '').trim(); }
    const m = s.match(/^(\d+)\s+(.+)$/), q = m ? Number(m[1]) : 1, nome = m ? m[2] : s;
    const c = ADC.find(x => norm(x.n) === norm(nome));
    return { id: uid('e'), cid: c ? c.id : '', n: c ? c.n : nome.charAt(0) + nome.slice(1).toLowerCase(), q, ...(cortesia ? { cortesia: true } : {}) };
  });
}
// "Pratos quentes: Filé + Pirarucu + Bacalhau (complemento) · Arroz à grega"
function pratoDe(txt) {
  const t = String(txt || '');
  if (!/^Pratos quentes/i.test(t)) return { prato: /feijoada/i.test(t) ? 'FEIJOADA' : 'CHURRASCO', proteinas: null, comp: [] };
  const [prots, arroz = ''] = t.replace(/^Pratos quentes:\s*/i, '').split(' · ');
  const P = prots.split(' + ').map(x => x.trim());
  const comp = P.filter(x => /\(complemento\)/i.test(x)).map(x => x.replace(/\s*\(complemento\)/i, ''));
  const base = P.filter(x => !/\(complemento\)|\(3ª opção\)/i.test(x));
  const def = x => (x && !/a definir/i.test(x) ? x : '');
  return { prato: 'PRATO', proteinas: { vermelha: def(base[0]), branca: def(base[1]), extra: '', arroz: def(arroz) }, comp };
}
const pxE = (r, e) => (e.cortesia ? 0 : Number(r.precoExtras?.[e.id]) || 0);
function calcBase(r) {
  const q = r.qtd, c3 = r.cri03, c8 = r.cri48, heads = Math.max(0, q - c3), ad = Math.max(0, heads - c8);
  if (r.modo === 'pacote') return r.valorPacote;
  const vp = r.valorPessoa || PRC.valorPessoa;
  if (r.modo === 'pessoa' || ad >= 50) return ad * vp + (c8 * vp) / 2;
  const P = r.pacotesSnap.slice().sort((a, b) => a.p - b.p);
  let pk = P[0]; P.forEach(x => { if (x.p <= heads) pk = x; });
  const exA = Math.max(0, ad - pk.p), slots = Math.max(0, pk.p - ad), exC = Math.max(0, c8 - slots);
  return pk.v + exA * vp + (exC * vp) / 2;
}
const total = r => calcBase(r) + (r.extras || []).reduce((a, e) => a + e.q * pxE(r, e), 0);

const reservas = {}, fin = {}, avisos = [];
const porChave = {};
AG.forEach(l => {
  const data = iso(l.Data), cliente = String(l.Cliente || '').trim().toUpperCase();
  if (!cliente) return;
  const id = uid('r');
  const pr = pratoDe(l.Cardapio);
  const extras = extrasDe(l.Adicionais);
  pr.comp.forEach(n => extras.push({ id: uid('e'), cid: '', n, q: 1, tipo: 'prot' }));
  const precoExtras = {};
  extras.forEach(e => { const c = ADC.find(x => x.id === e.cid); precoExtras[e.id] = c ? c.v : 0; });
  const cob = norm(l.Cobranca), alvo = num(l.Total);
  const r = {
    id, data, turno: norm(l.Turno) === 'JANTAR' ? 'JANTAR' : 'ALMOÇO', cliente, telefone: String(l.WhatsApp || '').trim(), origem: String(l.Origem || '').trim(),
    qtd: num(l.Pessoas), cri48: num(l.Criancas_5a8), cri03: num(l.Criancas_ate4), prato: pr.prato, proteinas: pr.proteinas, sucos: [], extras,
    local: String(l.Local || '').trim(), obs: String(l.Obs || '').trim(), contrato: norm(l.Contrato) === 'SIM',
    geladeira: false, freezer: false, churrasqueira: false, fotosLocal: false,
    cancelado: norm(l.Status) === 'CANCELADO', motivoCancel: String(l['Motivo cancelamento'] || '').trim(),
    criadoEm: agora, criadoPor: 'local',
    modo: cob.startsWith('PACOTE') ? 'pacote' : cob.startsWith('POR PESSOA') ? 'pessoa' : 'regra',
    valorPessoa: num(l['Valor por pessoa']) || PRC.valorPessoa, valorPacote: 0, precoExtras, pagamentos: [], estornos: [],
    hist: [H(`Importado da planilha (${path.basename(arq)})`)], histFin: [H(`Valores importados da planilha: total ${alvo.toFixed(2)}`)],
  };
  if (r.modo === 'regra') r.pacotesSnap = structuredClone(PRC.pacotes);
  if (r.modo === 'pacote') r.valorPacote = alvo - total({ ...r, modo: 'pacote', valorPacote: 0 });
  // complemento de proteína: o que sobrar do total vira o preço dele
  const comps = extras.filter(e => e.tipo === 'prot');
  if (comps.length && alvo > total(r)) precoExtras[comps[0].id] = alvo - total(r);
  // se a conta não bater, vira pacote fechado com o valor da planilha
  if (alvo > 0 && Math.abs(total(r) - alvo) > 0.01) {
    avisos.push(`${cliente}: total calculado ${total(r)} ≠ planilha ${alvo} → pacote fechado`);
    r.modo = 'pacote'; delete r.pacotesSnap; r.valorPacote = 0; r.valorPacote = alvo - total(r);
  }
  reservas[id] = r;
  (porChave[`${norm(cliente)}|${data}`] ||= []).push(r);
});

let pgOk = 0;
PG.forEach(p => {
  const k = `${norm(p.Cliente)}|${iso(p['Data evento'])}`, r = (porChave[k] || [])[0];
  if (!r) { avisos.push(`Pagamento sem agendamento: ${p.Cliente} ${p['Data evento']} ${p.Valor}`); return; }
  r.pagamentos.push({ id: uid('p'), data: iso(p['Data pagamento']) || agora.slice(0, 10), valor: num(p.Valor), forma: String(p.Forma || 'Não informado'), obs: String(p.Obs || ''), por: 'local' });
  pgOk++;
});
Object.values(reservas).forEach(r => {
  const pago = r.pagamentos.reduce((a, p) => a + p.valor, 0);
  const body = {}, f = {};
  for (const k in r) { if (k === 'id') continue; (FK.includes(k) ? f : body)[k] = r[k]; }
  body.sinal = pago > 0; body.quitado = total(r) > 0 && total(r) - pago <= 0;
  reservas[r.id] = body; fin[r.id] = f;
});

const catalogo = { cats: [
  { id: 'carnes', n: 'Carnes', it: [['P', 'Picanha'], ['M', 'Maminha'], ['F', 'Fraldinha'], ['LING', 'Linguiça'], ['CAL', 'Calabresa'], ['COR', 'Coração'], ['SOB', 'Sobrecoxa'], ['PAO', 'Pão de alho']].map(([k, n]) => ({ id: 'c-' + k, n, k })) },
  { id: 'bebidas', n: 'Bebidas', it: [['TUX', 'Tuxaua'], ['COCA', 'Coca'], ['CZ', 'Coca Zero'], ['BARE', 'Baré']].map(([k, n]) => ({ id: 'b-' + k, n, k })).concat([{ id: 'b-agua', n: 'Água mineral' }, { id: 'b-gelo', n: 'Gelo' }]) },
  { id: 'polpas', n: 'Polpas de suco', it: ['Caju', 'Goiaba', 'Taperebá', 'Cupuaçu', 'Acerola', 'Maracujá'].map(n => ({ id: 'p-' + norm(n), n: 'Polpa de ' + n.toLowerCase(), k: '~' + n.toUpperCase() })) },
  { id: 'mercearia', n: 'Mercearia', it: ['Carvão', 'Sal grosso', 'Farofa', 'Arroz', 'Feijão', 'Vinagrete (tomate, cebola, pimentão)', 'Maionese', 'Óleo', 'Açúcar'].map((n, i) => ({ id: 'm-' + i, n })) },
  { id: 'descartaveis', n: 'Descartáveis e limpeza', it: ['Copo descartável', 'Guardanapo', 'Papel alumínio', 'Papel toalha', 'Saco de lixo', 'Detergente'].map((n, i) => ({ id: 'd-' + i, n })) },
] };

const db = {
  reservas, fin,
  config: {
    geral: { capacidade: 3, valorPadrao: 70, pix: '34.911.401/0001-15' },
    adicionais: { itens: ADC },
    catalogo,
    metricas: { itens: [['P', 'Picanha', 'c'], ['M', 'Maminha', 'c'], ['F', 'Fraldinha', 'c'], ['LING', 'Linguiça', 'c'], ['CAL', 'Calabresa', 'c'], ['COR', 'Coração', 'c'], ['SOB', 'Sobrecoxa', 'c'], ['PAO', 'Pão de alho', 'c'], ['TUX', 'Tuxaua', 'b'], ['COCA', 'Coca', 'b'], ['CZ', 'Coca Zero', 'b'], ['BARE', 'Baré', 'b']].map(([k, n, g]) => ({ k, n, g })), faixas: [] },
    papeis: { papeis: {} },
  },
  privado: {
    precos: PRC,
    funcionarios: { lista: [], diarias: { CH: 160, CO: 125, GA: 125 } },
    escala: {},
  },
  cozinha: {}, compras: {}, descongelar: {}, lanc: {}, equipe: {},
};

fs.mkdirSync('data/backups', { recursive: true });
if (fs.existsSync(dbFile)) fs.copyFileSync(dbFile, `data/backups/antes-da-importacao-${Date.now()}.json`);
fs.writeFileSync(dbFile, JSON.stringify(db, null, 1));
console.log(`Importados ${Object.keys(reservas).length} agendamentos e ${pgOk} pagamentos para data/db.json`);
avisos.forEach(a => console.log('  aviso: ' + a));

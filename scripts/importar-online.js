// Monta data/db.json a partir dos dados copiados do sistema online (pasta data/online).
// Substitui todo o banco local; guarda uma cópia do anterior em data/backups.
// Uso (com o sistema desligado): node scripts/importar-online.js
import fs from 'node:fs';

const ler = f => JSON.parse(fs.readFileSync(`data/online/${f}.json`, 'utf8'));
const reservas = ler('reservas'), fin = ler('fin'), outros = ler('outros');

const ADC = [
  { id: 'mousse-cupuacu', n: 'Mousse de cupuaçu', v: 175, s: true },
  { id: 'mousse-chocolate', n: 'Mousse de chocolate', v: 175, s: true },
  { id: 'mousse-maracuja', n: 'Mousse de maracujá', v: 175, s: true },
  { id: 'taca-felicidade', n: 'Taça da felicidade', v: 250, s: true },
];

let db = {
  reservas, fin,
  config: { ...outros.config, geral: { pix: '34.911.401/0001-15', ...outros.config.geral }, adicionais: { itens: ADC }, papeis: { papeis: {} } },
  privado: outros.privado,
  cozinha: outros.cozinha,
  compras: outros.compras,
  descongelar: {}, lanc: {}, equipe: {},
};
// o usuário dono no Claude vira o administrador local
db = JSON.parse(JSON.stringify(db).replaceAll('u_MeArwzdMjBG671fyTNmx5w', 'local'));

fs.mkdirSync('data/backups', { recursive: true });
if (fs.existsSync('data/db.json')) fs.copyFileSync('data/db.json', `data/backups/antes-do-online-${Date.now()}.json`);
fs.writeFileSync('data/db.json', JSON.stringify(db, null, 1));

const pago = Object.values(fin).flatMap(f => f.pagamentos || []).reduce((a, p) => a + p.valor, 0);
console.log(`${Object.keys(reservas).length} agendamentos, ${Object.keys(fin).length} fichas financeiras, total pago R$ ${pago.toFixed(2)}`);
console.log(`${db.privado.funcionarios.lista.length} funcionários, ${db.config.metricas.faixas.length} faixas de métricas, ${db.config.catalogo.cats.length} categorias de compras, ${Object.keys(db.cozinha).length} ajustes de cozinha, ${Object.keys(db.compras).length} listas de compras`);

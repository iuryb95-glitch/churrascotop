# Agenda Buffet Churrasco Top (versão local)

Vite + HTML + CSS + JavaScript, com os dados num arquivo JSON neste computador.

## Primeira vez

```powershell
npm install
```

## Usar no dia a dia

```powershell
npm run dev
```

Abra http://localhost:5173. No celular (mesmo Wi-Fi), use o endereço que aparece em **Ajustes e backup → Equipe e acessos**.
Para quem só faz as compras, mande o link com `?modo=comprador#compras`.

Versão "pronta" (mais leve), na porta 3000:

```powershell
npm run build
```

```powershell
npm start
```

## Banco online no Supabase (com login)

Sem o arquivo `.env`, o sistema usa o banco local (`data/db.json`). Com o `.env` preenchido, usa o Supabase e pede e-mail e senha.

1. Crie uma conta em https://supabase.com e um projeto novo (região **South America (São Paulo)**). Guarde a senha do banco.
2. No projeto, abra **SQL Editor → New query**, cole todo o arquivo `supabase/schema.sql` e clique em **Run**.
3. **Authentication → Sign In / Providers → Email**: desligue **Allow new users to sign up** (assim só entra quem você cadastrar).
4. **Authentication → Users → Add user → Create new user**: seu e-mail e uma senha, marcando **Auto Confirm User**. O primeiro usuário vira **admin**.
   Os próximos entram como **equipe**. Para mudar o papel de alguém (admin, equipe ou comprador): **Table Editor → perfis → coluna papel**.
5. Copie `.env.example` para `.env` e preencha com **Project Settings → API Keys**: a URL do projeto, a chave pública (anon ou publishable) e a chave secreta (service_role ou secret).
6. Envie os dados atuais (confere documento por documento no final):

```powershell
npm run enviar-supabase
```

7. Rode `npm run dev` de novo e entre com seu e-mail e senha.

O que cada papel pode fazer:
- **admin**: tudo.
- **equipe**: agenda, eventos, cozinha, compras e descongelar. Não vê valores, financeiro, funcionários, escala nem preços.
- **comprador**: só a tela de compras.

Depois de passar para o Supabase, o `data/db.json` deixa de ser atualizado. Continue baixando o Excel em **Ajustes e backup** toda semana.

## Onde ficam os dados

- `data/db.json`: o banco inteiro (agendamentos, pagamentos, cozinha, compras, equipe, ajustes).
- `data/backups/`: uma cópia automática por dia, feita antes da primeira alteração do dia.
- Continue baixando o Excel em **Ajustes e backup → Baixar Excel completo** uma vez por semana.

## Dados atuais

O `data/db.json` foi montado com os dados do sistema online (Claude) em 04/12/2026, que estão copiados em `data/online/`.
Para refazer a partir dessa cópia (com o sistema desligado):

```powershell
node scripts/importar-online.js
```

## Importar de novo o Excel (só se precisar começar do zero pela planilha)

```powershell
npm run importar -- "Agenda Buffet backup 2026-12-04.xlsx" --forcar
```

Isso **substitui** o `data/db.json` (guarda uma cópia do anterior em `data/backups/`).

## Arquivos

- `index.html`: estrutura da página
- `src/style.css`: visual das telas
- `src/layout.css`: menu lateral, barra do topo e painel (visão geral)
- `src/app.js`: telas e regras (preços, pendências, cozinha, escala, compras, financeiro)
- `src/db.js`: conversa com o banco (Supabase ou local) e atualiza ao vivo entre aparelhos
- `supabase/schema.sql`: tabelas e regras de acesso do Supabase
- `scripts/enviar-supabase.js`: envia o `data/db.json` para o Supabase e confere
- `server/api.js`: o banco JSON (usado pelo `npm run dev` e pelo `npm start`)
- `scripts/importar-excel.js`: converte o backup em Excel para o JSON

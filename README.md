# Cardápio Falado

Cardápio digital de restaurante com voz: o cliente abre o cardápio no celular,
ouve os pratos falados e o dono gerencia tudo no painel do proprietário.

## O que o app faz

- **Tela inicial (Splash)** — COMEÇAR para quem enxerga, ou dois toques para o
  menu alternativo (acessibilidade).
- **Cardápio (MenuView)** — pratos com foto, preço e narração falada
  (Web Speech API, sem custo).
- **Menu alternativo (AltMenu)** — versão simples, com botões grandes.
- **Painel do dono (Owner)** — editar pratos, preços e categorias, e gerar
  **QR Code** com o link do cardápio para colocar nas mesas.
- **Link compartilhável** — o cardápio inteiro vai dentro da URL (`#/c/...`),
  sem precisar de banco de dados.

Os dados ficam salvos no aparelho (localStorage). O pacote
`@supabase/supabase-js` está instalado, mas ainda não é usado — se um dia
quiser sincronizar entre aparelhos, é só ligar o Supabase.

## Como rodar no computador

```bash
npm install
npm run dev
```

Abre em `http://localhost:5173`.

## Como subir no GitHub

1. Crie um repositório novo no GitHub (pode ser privado).
2. Suba o **conteúdo** desta pasta `project/` (a pasta `src`, a pasta
   `public` e os arquivos da raiz). Não suba a pasta `project/` em si.
3. **Nunca** suba `node_modules`, `dist` nem `.env` — o `.gitignore` já
   bloqueia esses.

## Como publicar no Cloudflare (depois do GitHub)

1. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git.
2. Escolha o repositório, Framework preset: **Vite**.
3. Build command: `npm run build` — Output directory: `dist`.
4. Deploy. O link fica pronto em poucos minutos.

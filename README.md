# Cardápio Falado

Cardápio digital de restaurante com voz: o cliente abre o cardápio no celular,
ouve os pratos falados e o dono gerencia tudo no painel do proprietário.

## O que o app faz

- **Tela inicial (Splash)** — COMEÇAR para quem enxerga, ou dois toques para o
  menu alternativo (acessibilidade).
- **Cardápio (MenuView)** — pratos com foto, preço e narração falada
  (Web Speech API, sem custo).
- **Menu alternativo (AltMenu)** — versão simples, com botões grandes.
- **Guia de voz (VoiceGuide)** — para o cliente cego: o QR Code abre direto
  na tela do cliente (`#/cliente`, sem tela de abertura). O app fica ouvindo;
  o cliente fala **"Começar"** e o app diz **"Seja bem-vindo ao La Plata.
  Posso falar o cardápio?"**. Só **"Sim"** vale como resposta (o app se
  ouvia perguntando e avançava sozinho). "Sim" → "Comida ou bebida?" → lê os pratos um atrás do outro,
  sem parar (nome, descrição/quantidade, valor e tempo de preparo — ex.:
  "Kibe. 5 unidades. Valor 30."; com dois preços: "Duas pessoas, 400 gramas,
  valor 135. Quatro pessoas, 650 gramas, valor 175."). Comandos: **"pula"** (próximo — "pular", "passa" e "passar" também valem),
  **"volta"** (volta um prato e fica repetindo só ele), **"para"** / **"parar"** (a voz silencia na hora e guarda o prato; **"continuar"** retoma dele). O guia lembra onde parou (até fechar a aba, por 30 min): se o Chrome recarregar a página ao sair e voltar, ele volta em pausa no mesmo ponto e o "continuar" segue de lá. Respostas curtas (sim, não, comida, bebida) valem assim que o Chrome ouve, e a tela mostra "Ouvi: ..." com o que o microfone entendeu, **"repete"**, **"quero"**
  (escolheu o prato → pergunta "Posso falar Bebida?" e continua igual com
  as bebidas). Nas perguntas ("Comida ou bebida?", "Posso falar o cardápio?"),
  "Comida", "Bebida" e "Sim" valem mesmo enquanto o app ainda está falando
  — só o eco da pergunta inteira é ignorado. No fim de uma lista, pergunta se quer ouvir a outra. Tudo que
  o app fala também tem botão grande na tela (para o cliente que enxerga
  usar): Começar, Sim, Não, Comida, Bebida, Quero esse, Pular, Voltar, Parar
  aqui, Repetir. O prato que está sendo lido aparece em destaque na tela e a
  tela rola até ele. Funciona no Chrome no Android (microfone precisa ser
  permitido na primeira vez). O botão do microfone fica vermelho só quando o
  microfone está ouvindo de verdade — se ficar cinza, o Chrome desligou o
  microfone (o app tenta ligar de novo sozinho a cada 1,5 s). A voz do app é
  mais baixa que a do celular para o microfone ouvir o cliente com a voz
  normal, sem ter que gritar. O "Pula" no meio
  da leitura espera um pouco antes de falar o próximo prato (o Chrome engolia
  a fala nova quando ela começava junto com o cancelamento da anterior). Se
  chegar uma ligação no meio do cardápio, o guia pausa sozinho — quando
  desligar, é só falar "continuar" ou tocar em Continuar, e ele volta de onde
  parou (tem também o botão Pausar no cartão). O "Parar aqui" falado vale
  mesmo no meio do prato (o filtro de eco não confunde o "parar" do
  cliente com o "Para 2 pessoas" da voz do app), e o microfone é religado
  sozinho a cada 1,5 s mesmo enquanto o app está falando, para o cliente
  conseguir interromper no meio de um prato longo. O guia liga sozinho
  quando a tela do cliente abre (o QR já cai direto aqui) — a abertura
  roda uma vez só, mesmo que o menu da nuvem chegue depois e mude a tela,
  para o temporizador não ser cancelado e o guia ficar desligado. Se o
  microfone não for permitido, a porta mostra o motivo e o botão do
  microfone tenta de novo. A voz do app é baixa
  (volume 0.5) para o microfone ouvir o cliente por cima da voz do app —
  o "Pular" no meio da fala não funcionava porque o microfone ouvia a voz
  do app (alto-falante do lado do microfone) e não a voz do cliente; deixe
  o volume de mídia do celular no meio, não no máximo. A fala do guia é curta: sem
  "Para 2 pessoas", sem "reais" e sem a palavra "Tempo" — ex.: "Ancho. Contra filé
  com gordura entremeada. Duas pessoas, 400 gramas, valor 135. Quatro pessoas,
  650 gramas, valor 175. 30 minutos." ("Pronta na hora" continua quando o
  tempo é 0.) No meio da leitura, falar
  "bebida" (ou "comida" no meio das bebidas) não troca de lista na hora:
  o app pergunta "Posso falar cardápio de Bebidas?" — "Sim" começa a outra
  lista e "Não" volta para o prato onde parou (para o cliente que já
  escolheu o prato não precisar ouvir o resto da lista). A senha do Administrador é
  criada uma só vez e vale em qualquer aparelho: ao abrir o painel, o app
  espera a nuvem responder antes de mostrar a porta, para não pedir para
  criar a senha de novo numa janela anônima ou noutro aparelho — numa janela
  anônima, ele pede para ENTRAR com a senha (a sessão não é guardada lá).
  Se a nuvem não responder na abertura, o app NÃO salva o menu local por
  cima dela (na anônima o local não tem a senha e apagaria a senha que já
  existe) e a porta mostra "Não consegui falar com a nuvem — recarregue a
  página" em vez de oferecer Cadastrar. Ao criar a senha, o app confere
  na nuvem antes e só vale se guardar lá — sem isso a senha só existe
  neste aparelho e a anônima pede para criar outra de novo. A senha é
  carregada da nuvem em todo aparelho: o app não regrava o menu na
  abertura (isso marcava "agora" como última atualização e a nuvem
  parecia velha, então o celular nunca carregava a senha). Também o menu que acabou de vir da nuvem não é regravado nela (só fica guardado no aparelho): antes, num aparelho novo, o cardápio padrão podia ser gravado por cima do cardápio e da senha do dono.
  O tempo de preparo de cada item é editável no
  painel do dono (0 = pronta na hora).
- **Painel do dono (Owner)** — editar pratos, preços e categorias, e gerar
  **QR Code** com o link do cardápio para colocar nas mesas. O botão
  **Administrador** fica dentro da tela do cliente (no topo do cardápio) e
  abre a tela **Entre e Cadastre**: **Entrar** pede a senha; **Cadastrar**
  cria a senha do painel (mínimo 4 números ou letras). **Só pode 1
  administrador** — depois que um se cadastra, o botão Cadastrar some (só
  fica o Entrar). A senha é guardada como hash junto com o cardápio (vale em
  qualquer aparelho) e a sessão dura só até fechar a aba. Dentro do painel
  tem **Trocar senha** e **Sair**.
- **Link compartilhável** — o cardápio inteiro vai dentro da URL (`#/c/...`),
  sem precisar de banco de dados.

Os dados ficam salvos no aparelho (localStorage). Com o Supabase ligado
(abaixo), o cardápio também fica salvo na nuvem: o dono edita no notebook
e o cliente vê atualizado no celular, e o QR Code passa a ser só o endereço
do site.

### Pedir pelo nome

- O cliente pode falar o nome ("Parmegiana", "Suco de laranja") a qualquer momento
  da leitura. Se houver mais de um, o app pergunta qual; depois lê o item e
  pergunta "Quer esse?" ("Não" volta para a lista).

### Parar e fechar por voz

- "Parar" pausa a qualquer momento; "continuar" retoma de onde parou.
- "Fechar aplicativo MenuLaPlata" desliga a voz e o microfone e mostra a tela
  de encerrado (o navegador nem sempre deixa o site fechar a própria aba).

## Supabase (menu na nuvem — recomendado)

1. Crie um projeto no Supabase (grátis).
2. Supabase → **SQL Editor** → New query → cole o arquivo
   `supabase/schema.sql` → **Run**. Isso cria a tabela `menus`.
3. Supabase → **Settings** → **API** → copie a **Project URL** e a chave
   **anon public**.
4. Cloudflare Pages → seu projeto → **Settings** → **Environment
   variables** → adicione as duas:
   - `VITE_SUPABASE_URL` = a Project URL
   - `VITE_SUPABASE_ANON_KEY` = a chave anon public
5. Cloudflare → **Deployments** → **Retry deployment** (ou faça um novo
   commit no GitHub, que o deploy acontece sozinho).

Sem essas variáveis o app continua funcionando só no aparelho (Modo local).
Para testar no computador, copie `.env.example` para `.env` e preencha —
nunca suba o `.env` no GitHub.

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

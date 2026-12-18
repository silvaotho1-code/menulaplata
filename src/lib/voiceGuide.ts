import type { Category, Item, Menu } from './types';
import { labelToSpeech, priceToSpeech } from './speech';

// Guia de voz para o cliente cego: o app ouve o cliente e fala sozinho.
// Fluxo: QR abre a tela do cliente -> cliente fala "Começar" -> app
// pergunta "Posso falar o cardápio?" -> "Comida ou bebida?" -> lê os itens
// um atrás do outro, sem parar (nome, valor e tempo de preparo).
// Comandos: "pula" (próximo), "volta" (volta um e fica repetindo ele),
// "para" (fica repetindo o prato atual, sem ir para frente), "repete",
// "quero" (escolheu o prato -> pergunta "Posso falar Bebida?").
// Trocar de lista no meio da leitura ("bebida" no meio das comidas)
// pergunta antes: "Posso falar cardápio de Bebidas?" — "Sim" começa a
// outra lista, "Não" volta para o prato onde parou.
// Este arquivo é só a decisão (puro, sem navegador): o componente
// VoiceGuide.tsx liga o microfone e a voz a ele.

export type GuideList = 'food' | 'drink';
export type GuidePhase = 'waiting' | 'welcome' | 'choice' | 'reading' | 'afterList' | 'idle' | 'paused' | 'confirmSwitch' | 'askWhich' | 'offer';

export interface GuideStep {
  phase: GuidePhase;
  list: GuideList | null;
  index: number;
  offered: GuideList | null; // lista oferecida na pergunta do fim (afterList)
  held: boolean; // travado num prato: fica repetindo só ele ("para" / "volta")
  fails: number; // vezes seguidas sem entender
  prevPhase?: GuidePhase; // fase de antes da pausa (para o "continuar" voltar a ela)
  choices?: string[]; // pedido pelo nome: itens possíveis (askWhich) ou o item oferecido (offer)
  back?: { list: GuideList; index: number } | null; // onde a lista estava antes do pedido
}

export const initialStep: GuideStep = { phase: 'waiting', list: null, index: 0, offered: null, held: false, fails: 0 };

const DRINK_IDS = new Set(['cervejas', 'diversos', 'drinks', 'doses', 'sucos']);
export const isDrinkCategory = (c: Category) => DRINK_IDS.has(c.id);

export interface GuideItem { item: Item; category: Category }

/** Itens de comida ou de bebida, na ordem do cardápio. */
export function guideList(menu: Menu, list: GuideList): GuideItem[] {
  const out: GuideItem[] = [];
  for (const c of menu.categories) {
    if (isDrinkCategory(c) !== (list === 'drink')) continue;
    for (const item of c.items) out.push({ item, category: c });
  }
  return out;
}

export function welcomeText(menu: Menu) {
  return `Seja bem-vindo ao ${menu.name}. Posso falar o cardápio?`;
}

function prepSpeech(i: Item): string {
  if (i.prepTime === undefined) return '';
  if (i.prepTime === 0) return 'Pronta na hora.';
  return `${i.prepTime} ${i.prepTime === 1 ? 'minuto' : 'minutos'}.`;
}

/** O que o app fala de um item: nome, descrição (quantidade), valor e minutos de preparo. */
export function itemGuideSpeech(i: Item, c: Category): string {
  const desc = i.desc ? (i.desc.endsWith('.') ? i.desc : i.desc + '.') : '';
  const price =
    i.price2 && c.labels
      ? `${labelToSpeech(c.labels[0])}, valor ${priceToSpeech(i.price)}. ${labelToSpeech(c.labels[1])}, valor ${priceToSpeech(i.price2)}.`
      : i.price > 0
        ? `Valor ${priceToSpeech(i.price)}.`
        : '';
  return [i.name + '.', desc, price, prepSpeech(i)].filter(Boolean).join(' ');
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
const has = (h: string, ...words: string[]) => words.some((w) => h.includes(w));

// O Chrome erra palavras curtas ("comido", "comidas", "bomida"...): aceita
// o começo da palavra e parecidas. Na leitura do prato (em que o microfone
// ouve a voz do app) só vale o começo da palavra, para não confundir com o eco.
const isFood = (h: string) => has(h, 'comid', 'comer', 'prato', 'almoco', 'refeicao', 'janta');
const isDrink = (h: string) => has(h, 'bebid', 'beber', 'drink', 'suco');
const isFoodStrict = (h: string) => has(h, 'comid', 'comer');
const isDrinkStrict = (h: string) => has(h, 'bebid', 'beber');
// "Pular" e parecidas que o Chrome costuma devolver (palavra inteira).
const SKIP = /\b(pula|pular|pulo|pule|proximo|proxima|passa|passar)\b/g;
const isSkip = (h: string) => h.search(SKIP) >= 0;

/**
 * "Pular" dito por cima da voz do app: vale já no resultado parcial, sem
 * esperar o Chrome fechar a frase (com o app falando, ele demora ou não
 * fecha). `spoken` é o texto do prato atual: palavra que o próprio app
 * está falando (ex.: "uva passa") é eco, não comando.
 */
export function heardSkip(alts: string[], spoken: string): boolean {
  const own = new Set(norm(spoken).match(SKIP) ?? []);
  return alts.some((a) => (norm(a).match(SKIP) ?? []).some((w) => !own.has(w)));
}

/**
 * O microfone ouve a voz do próprio app: decide se o que foi ouvido vale
 * como comando do cliente ou se é só o eco da voz do app. Puro: dá para
 * testar sem navegador. Enquanto o app fala, só passa o que o cliente pode
 * estar respondendo naquela fase — o resto é o eco e é ignorado.
 */
export function shouldFeed(heardRaw: string, speaking: boolean, phase: GuidePhase): boolean {
  if (!speaking) return true;
  const h = norm(heardRaw);
  const cmd = (...words: string[]) => words.some((w) => h.includes(w));
  const bothFoodDrink = h.includes('comida') && h.includes('bebida');
  const questionEcho = h.includes('posso falar o cardapio') || h.includes('posso falar bebida');
  switch (phase) {
    case 'reading': {
      // A fala do prato nunca tem essas palavras — qualquer uma delas é o cliente.
      if (isSkip(h) || cmd('quero', 'volta', 'repete', 'pausa', 'pausar') || isFoodStrict(h) || isDrinkStrict(h)) return true;
      return false;
    }
    case 'choice': {
      // Eco puro: "comida ou bebida?" — bloqueia. Mas se o cliente falou
      // junto, a palavra dele vem a mais ("comida ou bebida comida") e
      // vale como resposta — antes, qualquer texto com as duas palavras
      // era bloqueado e o "COMIDA, COMIDA, COMIDA" não fazia nada.
      const words = h.split(/\s+/).filter(Boolean);
      const count = (w: string) => words.filter((x) => x === w).length;
      if (count('comida') > 1 || count('bebida') > 1) return isFood(h) || isDrink(h);
      if (bothFoodDrink) return false; // eco puro da pergunta
      return isFood(h) || isDrink(h);
    }
    case 'welcome':
    case 'afterList':
    case 'confirmSwitch':
      if (questionEcho && !cmd('sim', 'nao')) return false; // eco puro da pergunta
      return cmd('sim', 'nao');
    case 'waiting':
      return cmd('comecar', 'iniciar');
    case 'askWhich':
      return false; // a pergunta cita os nomes: só vale a resposta depois dela
    case 'offer':
      return /\b(sim|nao|quero)\b/.test(h);
    case 'paused':
      return cmd('continu', 'segue', 'seguir', 'retoma', 'retomar', 'prosseguir', 'comecar', 'comeca');
    case 'idle':
    default:
      return cmd('me fale');
  }
}

const STOP_WORDS = /\b(parar|pare|para|pausa|pausar)\b/g;
const PEOPLE = /\bpara (\d+|um|uma|dois|duas|tres|quatro|cinco|seis|sete|oito|nove|dez) pessoas?\b/g;

/**
 * "Parar" dito a qualquer momento, inclusive por cima da voz do app.
 * `spoken` é o que o app está falando: se ele mesmo diz "para", só vale um
 * "parar"/"pare"/"pausa", ou um "para" curto e já fechado pelo Chrome.
 */
export function heardStop(alts: string[], spoken: string, isFinal: boolean): boolean {
  const own = new Set(norm(spoken).match(STOP_WORDS) ?? []);
  return alts.some((a) => {
    const h = norm(a).trim().replace(PEOPLE, ' ');
    const short = isFinal && h.split(/\s+/).length <= 2;
    return (h.match(STOP_WORDS) ?? []).some((w) => short || !own.has(w));
  });
}

/** "Fechar aplicativo MenuLaPlata" (o nome é opcional: o Chrome erra muito nele). */
export function heardClose(alts: string[]): boolean {
  return alts.some((a) => /\b(fechar?|feche|encerrar?|encerre)\b.*\b(aplicativo|app|menu ?la ?plata)\b/.test(norm(a)));
}

/** Pausa o guia (ex.: chegou uma ligação): guarda onde parou para o "continuar" voltar. */
export function pauseStep(step: GuideStep): GuideStep {
  if (step.phase !== 'reading' && step.phase !== 'choice' && step.phase !== 'welcome' && step.phase !== 'afterList' && step.phase !== 'confirmSwitch' && step.phase !== 'askWhich' && step.phase !== 'offer') {
    return step;
  }
  return { ...step, phase: 'paused', prevPhase: step.phase, fails: 0 };
}

export interface DecideResult {
  say: string; // '' = não fala nada (ignora o que ouviu)
  step: GuideStep;
  listen: boolean;
}

const LIST_NAME: Record<GuideList, string> = { food: 'comidas', drink: 'bebidas' };
const OTHER: Record<GuideList, GuideList> = { food: 'drink', drink: 'food' };

function startList(menu: Menu, list: GuideList): DecideResult {
  const items = guideList(menu, list);
  if (items.length === 0) {
    return {
      say: `O cardápio de ${LIST_NAME[list]} está vazio. Quer ouvir ${LIST_NAME[OTHER[list]]}?`,
      step: { phase: 'afterList', list, index: 0, offered: OTHER[list], held: false, fails: 0 },
      listen: true,
    };
  }
  const first = items[0];
  return {
    say: itemGuideSpeech(first.item, first.category),
    step: { phase: 'reading', list, index: 0, offered: null, held: false, fails: 0 },
    listen: true,
  };
}

/** Avança a leitura: próximo item, ou repete o mesmo se estiver travado ("para"/"volta"). */
export function advance(menu: Menu, step: GuideStep): DecideResult {
  if (step.phase !== 'reading' || !step.list) return { say: '', step, listen: true };
  const items = guideList(menu, step.list);
  if (step.held) {
    const it = items[step.index];
    if (!it) return { say: '', step, listen: true };
    return { say: itemGuideSpeech(it.item, it.category), step: { ...step, fails: 0 }, listen: true };
  }
  const next = step.index + 1;
  if (next < items.length) {
    const it = items[next];
    return {
      say: itemGuideSpeech(it.item, it.category),
      step: { ...step, index: next, fails: 0 },
      listen: true,
    };
  }
  if (step.list === 'food') {
    return {
      say: 'Fim do cardápio de comidas. Posso falar Bebida?',
      step: { phase: 'afterList', list: step.list, index: next, offered: 'drink', held: false, fails: 0 },
      listen: true,
    };
  }
  return {
    say: 'Fim do cardápio de bebidas. Bom apetite! Quando quiser ouvir de novo, é só falar: me fale o cardápio.',
    step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 },
    listen: true,
  };
}

/** Volta a ler o prato onde parou (depois de um "não" na troca de lista ou de uma pausa). */
function resumeReading(menu: Menu, step: GuideStep): DecideResult {
  if (!step.list) return { say: '', step, listen: true };
  const items = guideList(menu, step.list);
  const it = items[step.index];
  if (!it) return { say: '', step, listen: true };
  return {
    say: itemGuideSpeech(it.item, it.category),
    step: { phase: 'reading', list: step.list, index: step.index, offered: null, held: step.held, fails: 0 },
    listen: true,
  };
}

const IDLE_TEXT = 'Tudo bem. O cardápio está na tela. Quando quiser, é só falar: me fale o cardápio.';
const GOODBYE_TEXT = 'Bom apetite! Quando quiser ouvir de novo, é só falar: me fale o cardápio.';

/** Decide o que o app fala a partir do que o cliente falou. Puro: dá para testar sem navegador. */
export function decide(menu: Menu, step: GuideStep, heardRaw: string): DecideResult {
  const h = norm(heardRaw);

  // "Me fale o cardápio" recomeça de qualquer fase (menos esperando o "Começar").
  if (step.phase !== 'waiting' && has(h, 'me fale o cardapio', 'fale o cardapio', 'ler o cardapio', 'le o cardapio')) {
    return { say: 'Comida ou bebida?', step: { phase: 'choice', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
  }

  if (step.phase === 'askWhich' || step.phase === 'offer') return decideOrder(menu, step, h);

  switch (step.phase) {
    case 'waiting': {
      if (has(h, 'comecar', 'comeca', 'iniciar', 'inicio')) {
        return { say: welcomeText(menu), step: { phase: 'welcome', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
      }
      return { say: '', step, listen: true };
    }

    case 'welcome': {
      // Só "Sim" vale como resposta (o app se ouvia perguntando "Posso falar
      // o cardápio?" e avançava sozinho, porque "falar" caía no "fala").
      if (has(h, 'sim')) {
        return { say: 'Comida ou bebida?', step: { phase: 'choice', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
      }
      if (has(h, 'nao', 'agora nao', 'depois')) {
        return { say: IDLE_TEXT, step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
      }
      const fails = step.fails + 1;
      if (fails >= 2) return { say: IDLE_TEXT, step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
      return {
        say: 'Não entendi. Posso falar o cardápio? Diga sim ou não.',
        step: { ...step, fails },
        listen: true,
      };
    }

    case 'choice': {
      if (isFood(h)) return startList(menu, 'food');
      if (isDrink(h)) return startList(menu, 'drink');
      const fails = step.fails + 1;
      if (fails >= 3) return { say: IDLE_TEXT, step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
      return { say: 'Não entendi. Comida ou bebida?', step: { ...step, fails }, listen: true };
    }

    case 'reading': {
      if (!step.list) return { say: '', step, listen: true };
      const items = guideList(menu, step.list);
      const current = items[step.index];
      if (has(h, 'quero', 'esse mesmo', 'esse ai')) {
        if (!current) return { say: '', step, listen: true };
        if (step.list === 'food') {
          return {
            say: `Anotado, ${current.item.name}. Posso falar Bebida?`,
            step: { phase: 'afterList', list: step.list, index: step.index, offered: 'drink', held: false, fails: 0 },
            listen: true,
          };
        }
        return {
          say: `Anotado, ${current.item.name}. ${GOODBYE_TEXT}`,
          step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 },
          listen: true,
        };
      }
      if (isSkip(h) || has(h, 'outro')) {
        return advance(menu, { ...step, held: false });
      }
      if (has(h, 'volta', 'voltar', 'anterior')) {
        const back = Math.max(0, step.index - 1);
        const it = items[back];
        if (!it) return { say: '', step, listen: true };
        return {
          say: itemGuideSpeech(it.item, it.category),
          step: { ...step, index: back, held: true, fails: 0 },
          listen: true,
        };
      }
      if (has(h, 'para', 'parar', 'pausa', 'pausar', 'espera', 'segura')) {
        // Para de falar e guarda o prato; "continuar" retoma dele.
        return { say: '', step: pauseStep(step), listen: true };
      }
      if (has(h, 'repete', 'de novo', 'novamente')) {
        if (!current) return { say: '', step, listen: true };
        return { say: itemGuideSpeech(current.item, current.category), step: { ...step, fails: 0 }, listen: true };
      }
      // Trocar de lista no meio da leitura pede confirmação primeiro: o
      // cliente pode já ter escolhido o prato e só quer pular para a outra
      // lista, sem ouvir o resto. "Não" volta para o prato onde parou.
      if (isDrinkStrict(h)) {
        if (step.list === 'food') {
          return {
            say: 'Posso falar cardápio de Bebidas?',
            step: { phase: 'confirmSwitch', list: step.list, index: step.index, offered: 'drink', held: false, fails: 0 },
            listen: true,
          };
        }
        return startList(menu, 'drink');
      }
      if (isFoodStrict(h)) {
        if (step.list === 'drink') {
          return {
            say: 'Posso falar cardápio de Comidas?',
            step: { phase: 'confirmSwitch', list: step.list, index: step.index, offered: 'food', held: false, fails: 0 },
            listen: true,
          };
        }
        return startList(menu, 'food');
      }
      return { say: '', step, listen: true };
    }

    case 'confirmSwitch': {
      // Troca de lista confirmada: "Sim" começa a outra lista; "Não"
      // volta para o prato onde parou, sem perder o lugar.
      if (has(h, 'sim', 'quero', 'pode', 'claro') && step.offered) return startList(menu, step.offered);
      if (has(h, 'nao', 'obrigado', 'chega')) return resumeReading(menu, step);
      const fails = step.fails + 1;
      if (fails >= 2) return resumeReading(menu, step);
      return {
        say: `Não entendi. Quer ouvir ${step.offered ? LIST_NAME[step.offered] : 'a outra lista'}? Diga sim ou não.`,
        step: { ...step, fails },
        listen: true,
      };
    }

    case 'afterList': {
      if (has(h, 'sim', 'quero', 'pode', 'claro') && step.offered) return startList(menu, step.offered);
      if (has(h, 'nao', 'obrigado', 'chega')) {
        return {
          say: GOODBYE_TEXT,
          step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 },
          listen: true,
        };
      }
      const fails = step.fails + 1;
      if (fails >= 2) {
        return {
          say: GOODBYE_TEXT,
          step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 },
          listen: true,
        };
      }
      return {
        say: `Não entendi. Quer ouvir ${step.offered ? LIST_NAME[step.offered] : 'o outro cardápio'}? Diga sim ou não.`,
        step: { ...step, fails },
        listen: true,
      };
    }

    case 'idle':
    default:
      return { say: '', step, listen: true };

    case 'paused': {
      // Ligação atendida no meio do cardápio: "continuar" volta de onde parou.
      if (has(h, 'continu', 'segue', 'seguir', 'retoma', 'retomar', 'prosseguir', 'comecar', 'comeca')) {
        const prev = step.prevPhase;
        if ((prev === 'askWhich' || prev === 'offer') && step.choices) {
          const found = allItems(menu).filter((x) => step.choices!.includes(x.item.id));
          if (found.length) return present(found, step.back ?? null);
          return resumeBack(menu, step.back ?? null);
        }
        if (prev === 'reading') return resumeReading(menu, step);
        if (prev === 'choice') {
          return { say: 'Comida ou bebida?', step: { phase: 'choice', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
        }
        if (prev === 'welcome') {
          return { say: welcomeText(menu), step: { phase: 'welcome', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
        }
        if (prev === 'confirmSwitch' && step.offered) {
          return {
            say: `Posso falar cardápio de ${step.offered === 'drink' ? 'Bebidas' : 'Comidas'}?`,
            step: { phase: 'confirmSwitch', list: step.list, index: step.index, offered: step.offered, held: false, fails: 0 },
            listen: true,
          };
        }
        if (prev === 'afterList' && step.offered) {
          return {
            say: `Posso falar ${step.offered === 'drink' ? 'Bebida' : 'Comida'}?`,
            step: { phase: 'afterList', list: step.list, index: step.index, offered: step.offered, held: false, fails: 0 },
            listen: true,
          };
        }
        return { say: IDLE_TEXT, step: { phase: 'idle', list: null, index: 0, offered: null, held: false, fails: 0 }, listen: true };
      }
      return { say: '', step, listen: true };
    }
  }
}

/**
 * O Chrome devolve várias interpretações para o que o cliente falou.
 * Escolhe a primeira que vale como comando naquela fase; se nenhuma vale,
 * usa a primeira que passa no filtro de eco (aí o app diz "não entendi").
 * Puro: dá para testar sem navegador.
 */
export function pickHeard(menu: Menu, step: GuideStep, alts: string[], speaking: boolean, onlyUnderstood = false): string | null {
  const ok = alts.filter((a) => a.trim() && shouldFeed(a, speaking, step.phase));
  for (const a of ok) {
    const res = decide(menu, step, a);
    if (res.say !== '' || res.step !== step) return a.trim();
  }
  return onlyUnderstood ? null : ok[0]?.trim() ?? null;
}

/* ---------- Lembrar onde parou (a página pode ser recarregada ao sair e voltar) ---------- */

const STEP_KEY = 'cardapio-guide-step';
const STEP_TTL_MS = 30 * 60 * 1000; // depois de 30 min, começa do zero (outro cliente)
const RESUMABLE: GuidePhase[] = ['reading', 'choice', 'welcome', 'afterList', 'confirmSwitch', 'paused', 'askWhich', 'offer'];

/** Guarda o passo (só até fechar a aba). Fases de início/fim apagam o registro. */
export function saveGuideStep(step: GuideStep): void {
  try {
    if (!RESUMABLE.includes(step.phase)) sessionStorage.removeItem(STEP_KEY);
    else sessionStorage.setItem(STEP_KEY, JSON.stringify({ step, ts: Date.now() }));
  } catch {
    /* sem sessionStorage: só não lembra */
  }
}

/** Passo guardado, já em pausa (o cliente fala "continuar" para voltar), ou null. */
export function loadGuideStep(menu: Menu): GuideStep | null {
  try {
    const raw = sessionStorage.getItem(STEP_KEY);
    if (!raw) return null;
    const { step, ts } = JSON.parse(raw) as { step: GuideStep; ts: number };
    if (!step || Date.now() - ts > STEP_TTL_MS || !RESUMABLE.includes(step.phase)) return null;
    if (step.list && !guideList(menu, step.list)[step.index] && step.phase !== 'choice') return null;
    return pauseStep(step);
  } catch {
    return null;
  }
}

/* ---------- Pedido pelo nome: "Parmegiana", "Suco de laranja"... ---------- */

type Found = GuideItem & { list: GuideList };

const allItems = (menu: Menu): Found[] =>
  (['food', 'drink'] as GuideList[]).flatMap((list) => guideList(menu, list).map((x) => ({ ...x, list })));

// Palavras que sozinhas não são pedido de um item.
const NOT_A_NAME = new Set(
  ('de da do das dos com sem e a o as os em no na ao um uma dois duas para por que quero esse essa pode sim nao ' +
    'comida comidas bebida bebidas prato pratos drink drinks suco sucos cardapio menu pessoas porcao unidades ' +
    'valor minutos pronta hora parar pare pausa pula pular proximo volta voltar repete continuar fechar aplicativo').split(' '),
);
// Ajudam a escolher entre parecidos, mas não bastam para pedir.
const ONLY_HELPS = new Set(['completa', 'completo', 'simples', 'grande', 'pequena', 'pequeno', 'especial']);

// "parmeggiana" = "parmegiana", "camarões" = "camarao"
const wordsOf = (s: string) =>
  norm(s)
    .split(/[^a-z]+/)
    .map((w) => w.replace(/oes$/, 'ao').replace(/(.)\1/g, '$1').replace(/(?<=..)s$/, ''))
    .filter((w) => w.length >= 3);
const SKIP_WORDS = new Set(wordsOf([...NOT_A_NAME].join(' ')));
const HELP_WORDS = new Set(wordsOf([...ONLY_HELPS].join(' ')));

/** Iguais, ou uma letra de diferença em palavras longas (o Chrome erra nomes). */
function same(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.length < 6 || b.length < 6 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const cut = (s: string, n: number) => s.slice(i + n);
  return cut(a, 1) === cut(b, 1) || cut(a, 1) === cut(b, 0) || cut(a, 0) === cut(b, 1);
}

/**
 * Itens que combinam com o que foi dito. `own` são as palavras que o próprio
 * app acabou de falar (eco): não contam como pedido.
 */
export function matchItems(menu: Menu, heardRaw: string, own = '', pool?: string[]): Found[] {
  const echo = wordsOf(own);
  const all = wordsOf(heardRaw).filter((w) => !echo.some((e) => same(e, w)));
  const said = all.filter((w) => !SKIP_WORDS.has(w));
  if (!said.length && !pool) return [];
  const scored = allItems(menu)
    .filter((x) => !pool || pool.includes(x.item.id))
    .map((x) => {
      const name = wordsOf(x.item.name).filter((w) => !SKIP_WORDS.has(w));
      const cat = wordsOf(x.category.name);
      const hits = name.filter((w) => said.some((s) => same(w, s)));
      const strong = hits.some((w) => !HELP_WORDS.has(w));
      const full = norm(x.item.name) === norm(heardRaw).trim() ? 1 : 0; // nome exato ganha
      const score = hits.length * 10 + (all.some((s) => cat.some((c) => same(c, s))) ? 5 : 0) + full;
      return { x, ok: pool ? hits.length > 0 || score >= 5 : strong, score };
    })
    .filter((r) => r.ok);
  const best = Math.max(0, ...scored.map((r) => r.score));
  return scored.filter((r) => r.score === best).map((r) => r.x);
}

/** Um item: lê e pergunta "Quer esse?". Vários: pergunta qual. */
function present(found: Found[], back: GuideStep['back']): DecideResult {
  const base = { index: 0, offered: null, held: false, fails: 0, back };
  const choices = found.map((f) => f.item.id);
  if (found.length === 1) {
    const f = found[0];
    return { say: `${itemGuideSpeech(f.item, f.category)} Quer esse?`, step: { ...base, phase: 'offer', list: f.list, choices }, listen: true };
  }
  const names = found.map((f) =>
    found.filter((o) => norm(o.item.name) === norm(f.item.name)).length > 1 ? `${f.item.name} em ${f.category.name}` : f.item.name,
  );
  const say = found.length > 8
    ? 'Temos várias opções. Diga o nome completo.'
    : `Temos ${names.slice(0, -1).join(', ')} ou ${names[names.length - 1]}. Qual?`;
  return { say, step: { ...base, phase: 'askWhich', list: found[0].list, choices }, listen: true };
}

/** O cliente falou o nome de um item? Devolve o que fazer, ou null. */
export function orderByName(menu: Menu, step: GuideStep, alts: string[], own: string): DecideResult | null {
  if (!['welcome', 'choice', 'reading', 'afterList', 'offer'].includes(step.phase)) return null;
  for (const a of alts) {
    const found = matchItems(menu, a, own);
    if (!found.length) continue;
    const back = step.phase === 'reading' && step.list ? { list: step.list, index: step.index } : step.back ?? null;
    return present(found, back);
  }
  return null;
}

function resumeBack(menu: Menu, back: GuideStep['back']): DecideResult {
  if (back && guideList(menu, back.list)[back.index]) {
    return resumeReading(menu, { ...initialStep, phase: 'reading', list: back.list, index: back.index });
  }
  return { say: 'Comida ou bebida?', step: { ...initialStep, phase: 'choice' }, listen: true };
}

/** Respostas depois de um pedido pelo nome (askWhich e offer). `h` já sem acentos. */
function decideOrder(menu: Menu, step: GuideStep, h: string): DecideResult {
  const back = step.back ?? null;
  if (step.phase === 'askWhich') {
    const found = matchItems(menu, h, '', step.choices);
    if (found.length && found.length < (step.choices?.length ?? 0)) return present(found, back);
    const other = matchItems(menu, h);
    if (other.length && !other.some((f) => step.choices?.includes(f.item.id))) return present(other, back);
  } else {
    const chosen = allItems(menu).find((x) => x.item.id === step.choices?.[0]);
    if (/\b(nao|obrigado)\b/.test(h)) return resumeBack(menu, back);
    if (chosen && /\b(sim|quero|pode|claro)\b/.test(h)) {
      if (chosen.list === 'food') {
        return {
          say: `Anotado, ${chosen.item.name}. Posso falar Bebida?`,
          step: { ...initialStep, phase: 'afterList', list: 'food', offered: 'drink' },
          listen: true,
        };
      }
      return { say: `Anotado, ${chosen.item.name}. ${GOODBYE_TEXT}`, step: { ...initialStep, phase: 'idle' }, listen: true };
    }
  }
  if (/\b(nao|volta|voltar|nenhum|nenhuma)\b/.test(h)) return resumeBack(menu, back);
  return { say: '', step, listen: true };
}

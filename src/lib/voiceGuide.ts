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
export type GuidePhase = 'waiting' | 'welcome' | 'choice' | 'reading' | 'afterList' | 'idle' | 'paused' | 'confirmSwitch';

export interface GuideStep {
  phase: GuidePhase;
  list: GuideList | null;
  index: number;
  offered: GuideList | null; // lista oferecida na pergunta do fim (afterList)
  held: boolean; // travado num prato: fica repetindo só ele ("para" / "volta")
  fails: number; // vezes seguidas sem entender
  prevPhase?: GuidePhase; // fase de antes da pausa (para o "continuar" voltar a ela)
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
  if (step.phase !== 'reading' && step.phase !== 'choice' && step.phase !== 'welcome' && step.phase !== 'afterList' && step.phase !== 'confirmSwitch') {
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
const RESUMABLE: GuidePhase[] = ['reading', 'choice', 'welcome', 'afterList', 'confirmSwitch', 'paused'];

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

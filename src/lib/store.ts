import type { Menu } from './types';
import { defaultMenu } from '@/data/defaultMenu';
import { supabase, supabaseConfigured } from './supabase';

const KEY = 'cardapio-falado:menu:v2';
const KEY_TS = 'cardapio-falado:menu:v2:ts'; // quando o menu local foi salvo (ms)
const BASE_KEY = 'cardapio-falado:base-url';

/** Identificador do cardápio na tabela `menus` do Supabase. */
export const MENU_SLUG = 'la-plata';

/* ---------- Status da nuvem (para o selo "Online / Modo local") ---------- */

export type CloudStatus = 'off' | 'ok' | 'error';
let cloudStatus: CloudStatus = 'off';
let cloudUpdatedAt = 0; // quando o menu da nuvem foi atualizado (ms)

export function getCloudStatus(): CloudStatus {
  return cloudStatus;
}
export function getCloudUpdatedAt(): number {
  return cloudUpdatedAt;
}
function setCloudStatus(s: CloudStatus) {
  cloudStatus = s;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('cardapio-cloud'));
  }
}

/**
 * O App só pode salvar na nuvem depois de tentar carregar o menu dela.
 * Sem isso, o primeiro save (na abertura) apagaria o menu da nuvem com o
 * menu local, antes mesmo de ler o que estava lá.
 */
let cloudHydrated = false;
export function markCloudHydrated() {
  cloudHydrated = true;
}

export const uid = () => Math.random().toString(36).slice(2, 9);

export function loadMenu(): Menu {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Menu;
  } catch { /* ignora */ }
  return defaultMenu;
}
/** Quando o menu local foi salvo pela última vez (0 = nunca). */
export function loadMenuUpdatedAt(): number {
  try {
    return Number(localStorage.getItem(KEY_TS) || 0) || 0;
  } catch {
    return 0;
  }
}
export function saveMenu(m: Menu) {
  // O save local nunca pode falhar por causa da nuvem.
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
    localStorage.setItem(KEY_TS, String(Date.now()));
  } catch { /* ignora */ }
  if (!supabaseConfigured || !supabase || !cloudHydrated) return;
  // Dispara e esquece: o erro só muda o selo (veja saveMenuToCloud).
  saveMenuToCloud(m);
}

/**
 * Guarda o menu só neste aparelho, SEM mandar para a nuvem. Usado quando o
 * menu acabou de vir da nuvem: mandar de volta só serviria para trocar a
 * hora de atualização (e, numa corrida, apagar a senha que está lá).
 */
export function saveMenuLocalOnly(m: Menu, ts: number = Date.now()) {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
    localStorage.setItem(KEY_TS, String(ts));
  } catch { /* ignora */ }
}

/** Grava o menu na nuvem e diz se guardou (para a senha: só vale se guardar lá). */
export async function saveMenuToCloud(m: Menu): Promise<boolean> {
  if (!supabaseConfigured || !supabase) return false;
  try {
    const { error } = await supabase
      .from('menus')
      .upsert(
        { slug: MENU_SLUG, data: m, updated_at: new Date().toISOString() },
        { onConflict: 'slug' },
      )
      .abortSignal(AbortSignal.timeout(8000));
    setCloudStatus(error ? 'error' : 'ok');
    return !error;
  } catch {
    setCloudStatus('error');
    return false;
  }
}

/**
 * Busca o menu da nuvem (slug 'la-plata'). `error` diz se a nuvem não
 * respondeu — diferente de "não há menu" (tabela vazia, primeira abertura).
 * Quem chama precisa distinguir: se a nuvem falhou, NÃO se pode salvar o
 * menu local por cima dela (na anônima o local não tem a senha e apagaria
 * a senha que já existe na nuvem).
 */
export async function loadMenuFromCloud(): Promise<{ menu: Menu | null; error: boolean }> {
  if (!supabaseConfigured || !supabase) return { menu: null, error: false };
  try {
    const { data, error } = await supabase
      .from('menus')
      .select('data, updated_at')
      .eq('slug', MENU_SLUG)
      .abortSignal(AbortSignal.timeout(8000)) // rede morta não pode travar a abertura
      .maybeSingle();
    if (error) {
      setCloudStatus('error');
      return { menu: null, error: true };
    }
    // Tabela vazia (primeira abertura): não é erro — o App grava o menu
    // na nuvem logo depois (seed) e o selo vira Online.
    if (!data) return { menu: null, error: false };
    const row = data as { data: unknown; updated_at: string };
    const m = row.data as Menu;
    if (!m || typeof m !== 'object' || !Array.isArray(m.categories)) {
      setCloudStatus('error');
      return { menu: null, error: true };
    }
    cloudUpdatedAt = Date.parse(row.updated_at) || 0;
    setCloudStatus('ok');
    return { menu: m, error: false };
  } catch {
    setCloudStatus('error');
    return { menu: null, error: true };
  }
}
export const loadBase = () => {
  try { return localStorage.getItem(BASE_KEY) || ''; } catch { return ''; }
};
export const saveBase = (v: string) => {
  try { localStorage.setItem(BASE_KEY, v); } catch { /* ignora */ }
};

export const brl = (n: number) =>
  n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/* ---------- Link compartilhável: o cardápio inteiro vai dentro da URL ---------- */

const toB64 = (bytes: Uint8Array) => {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (s: string) => {
  let t = s.replace(/-/g, '+').replace(/_/g, '/');
  while (t.length % 4) t += '=';
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
};
async function pipe(bytes: Uint8Array, stream: any): Promise<Uint8Array> {
  const res = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}

export async function encodeMenu(m: Menu): Promise<string> {
  const t = m.theme;
  const packed = [
    m.name, m.tagline, [t.bg, t.card, t.accent, t.text], m.notes,
    m.categories.map((c) => [c.name, c.img || '', c.labels || 0, c.note || '', c.items.map((i) => (i.price2 ? [i.name, i.desc, i.price, i.price2] : [i.name, i.desc, i.price]))]),
  ];
  const json = new TextEncoder().encode(JSON.stringify(packed));
  if (typeof CompressionStream !== 'undefined') {
    return 'z' + toB64(await pipe(json, new CompressionStream('deflate-raw')));
  }
  return 'p' + toB64(json);
}

export async function decodeMenu(code: string): Promise<Menu | null> {
  try {
    if (!code || code === 'padrao') return defaultMenu; // link curto: cardápio gravado no app
    const raw = fromB64(code.slice(1));
    const bytes = code[0] === 'z' ? await pipe(raw, new DecompressionStream('deflate-raw')) : raw;
    const [name, tagline, th, notes, cats] = JSON.parse(new TextDecoder().decode(bytes));
    return {
      name, tagline, notes,
      theme: { bg: th[0], card: th[1], accent: th[2], text: th[3] },
      categories: cats.map(([cn, img, labels, note, items]: [string, string, [string, string] | 0, string, (string | number)[][]]) => ({
        id: uid(), name: cn, img: img || undefined, labels: labels || undefined, note: note || undefined,
        items: items.map(([n, d, p, p2]) => ({ id: uid(), name: n as string, desc: d as string, price: p as number, price2: p2 as number | undefined })),
      })),
    };
  } catch {
    return null;
  }
}

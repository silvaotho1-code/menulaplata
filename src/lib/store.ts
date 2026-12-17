import type { Menu } from './types';
import { defaultMenu } from '@/data/defaultMenu';

const KEY = 'cardapio-falado:menu:v2';
const BASE_KEY = 'cardapio-falado:base-url';

export const uid = () => Math.random().toString(36).slice(2, 9);

export function loadMenu(): Menu {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Menu;
  } catch { /* ignora */ }
  return defaultMenu;
}
export function saveMenu(m: Menu) {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* ignora */ }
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

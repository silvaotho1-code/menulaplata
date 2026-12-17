import { useCallback, useEffect, useState } from 'react';

export const speechSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

function pickVoice(): SpeechSynthesisVoice | undefined {
  const vs = window.speechSynthesis.getVoices();
  return (
    vs.find((v) => v.lang === 'pt-BR' && /google|luciana|francisca|microsoft/i.test(v.name)) ||
    vs.find((v) => v.lang === 'pt-BR') ||
    vs.find((v) => v.lang.toLowerCase().startsWith('pt'))
  );
}

/** Valor falado: só o número, sem "reais" (ex.: 135, 30, "19 e 90 centavos"). */
export function priceToSpeech(n: number) {
  const r = Math.floor(n);
  const c = Math.round((n - r) * 100);
  return c ? `${r} e ${c} centavos` : `${r}`;
}

const NUMERO_FALADO: Record<string, string> = {
  '1': 'uma', '2': 'duas', '3': 'três', '4': 'quatro', '5': 'cinco',
  '6': 'seis', '7': 'sete', '8': 'oito', '9': 'nove', '10': 'dez',
};

/** "2 pessoas, 400g" -> "duas pessoas, 400 gramas" (a voz lia "dois pessoas"). */
export function labelToSpeech(label: string): string {
  let s = label.replace(/^(\d+)\b/, (m) => NUMERO_FALADO[m] ?? m);
  s = s.replace(/(\d+)\s*g\b/gi, '$1 gramas');
  return s;
}

export function utter(text: string) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'pt-BR';
  u.rate = 0.95;
  // A voz do app mais baixa: o microfone ouve o cliente com a voz normal,
  // sem ele ter que gritar por cima da voz do app (e menos eco). Em 0.7 o
  // "pular" no meio da fala não funcionava — o microfone ouvia a voz do
  // app (alto-falante do lado do microfone) e não a voz do cliente.
  u.volume = 0.5;
  const v = pickVoice();
  if (v) u.voice = v;
  return u;
}

export function useSpeech() {
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => {
    if (!speechSupported()) return;
    const load = () => window.speechSynthesis.getVoices();
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', load);
      window.speechSynthesis.cancel();
    };
  }, []);

  const stop = useCallback(() => {
    if (speechSupported()) window.speechSynthesis.cancel();
    setPlaying(null);
  }, []);

  const toggle = useCallback((id: string, text: string) => {
    if (!speechSupported()) return;
    if (playing === id) return stop();
    window.speechSynthesis.cancel();
    const u = utter(text);
    const end = () => setPlaying((p) => (p === id ? null : p));
    u.onend = end;
    u.onerror = end;
    setPlaying(id);
    window.speechSynthesis.speak(u);
  }, [playing, stop]);

  return { playing, toggle, stop };
}

import type { Category, Item } from './types';

function itemPrice(i: Item, c: Category) {
  return i.price2 && c.labels
    ? `${labelToSpeech(c.labels[0])}, valor ${priceToSpeech(i.price)}. ${labelToSpeech(c.labels[1])}, valor ${priceToSpeech(i.price2)}.`
    : i.price > 0 ? `Valor ${priceToSpeech(i.price)}.` : '';
}

/** Partes narradas de um prato: nome, descrição, preço (partes curtas permitem interromper). */
export function itemParts(i: Item, c: Category): string[] {
  const desc = i.desc ? (i.desc.endsWith('.') ? i.desc : i.desc + '.') : '';
  return [i.name + '.', desc, itemPrice(i, c)].filter(Boolean) as string[];
}

/** Texto narrado de um prato (inclui os dois preços quando houver). */
export function itemSpeech(i: Item, c: Category) {
  return itemParts(i, c).join(' ');
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, SkipBack, SkipForward, ChevronsRight, ChevronsLeft, ArrowLeft, Mic, MicOff } from 'lucide-react';
import type { Menu } from '@/lib/types';
import { itemParts, itemSpeech, speechSupported, utter } from '@/lib/speech';

const norm = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

type Cmd = 'next' | 'prev' | 'pause' | 'resume' | 'nextCat' | 'prevCat' | 'repeat' | 'exit';

/** Entende comandos curtos. */
function parse(t: string): Cmd | null {
  if (/\b(cardapio normal|sair|fechar)\b/.test(t)) return 'exit';
  if (/\bcategoria\b/.test(t)) {
    if (/\b(anterior|voltar|volta|antes)\b/.test(t)) return 'prevCat';
    if (/\b(pular|pula|proxima|proximo|passar|passa|avancar|seguinte)\b/.test(t)) return 'nextCat';
  }
  if (/\b(repetir|repete|repita|de novo)\b/.test(t)) return 'repeat';
  if (/\b(voltar|volta|anterior)\b/.test(t)) return 'prev';
  if (/\b(pular|pula|proximo|passar|passa|avancar|seguinte)\b/.test(t)) return 'next';
  if (/\b(pausar|pausa|pare|parar)\b/.test(t)) return 'pause';
  if (/\b(continuar|continua|continue|seguir|segue|retomar|iniciar)\b/.test(t)) return 'resume';
  return null;
}

const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'pra', 'por', 'quero', 'queria', 'gostaria', 'ouvir', 'prato', 'item', 'ir', 'va', 'vai', 'ver', 'buscar', 'procurar', 'categoria']);
const NAME_PREFIX = /\b(quero|queria|gostaria|ir|va|vai|ver|buscar|procurar|ouvir|categoria)\b/;
const getSR = () => (typeof window === 'undefined' ? undefined : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

/**
 * Menu alternativo: lê o cardápio e é controlado por fala.
 * O microfone fica ligado o tempo todo: a pessoa pode falar "pular prato" no meio da leitura.
 */
export default function AltMenu({ menu, onExit }: { menu: Menu; onExit: () => void }) {
  const t = menu.theme;
  const flat = useMemo(
    () => menu.categories.flatMap((c, ci) => c.items.map((i, k) => ({ ci, cat: c.name, first: k === 0, text: itemSpeech(i, c), parts: itemParts(i, c), name: i.name, code: i.code, code2: i.code2, n: norm(i.name) }))),
    [menu],
  );
  const tok = useRef(0);
  const idx = useRef(0);
  const pausedRef = useRef(false);
  const recRef = useRef<any>(null);
  const deniedRef = useRef(false);
  const activeRef = useRef(true);
  const guardRef = useRef(false); // true enquanto o app fala avisos que citam comandos (evita ouvir a si mesmo)
  const recent = useRef(''); // o que o app falou há pouco (para ignorar eco)
  const pend = useRef<Record<number, { alts: string[] }>>({});
  const consumed = useRef<{ i: number; text: string }>({ i: -1, text: '' });
  const evalTimer = useRef<number | undefined>(undefined);
  const restartTimer = useRef<number | undefined>(undefined);
  const lastAct = useRef({ key: '', at: 0 });
  const fast = useRef(0);
  const [cur, setCur] = useState(0);
  const [paused, setPaused] = useState(false);
  const [mic, setMic] = useState<'ok' | 'denied' | 'unsupported'>(getSR() ? 'ok' : 'unsupported');
  const [heard, setHeard] = useState('');

  const say = (text: string, done?: () => void, guarded = false) => {
    guardRef.current = guarded;
    if (!speechSupported()) return;
    const id = ++tok.current;
    recent.current = (recent.current + ' ' + norm(text)).slice(-500);
    window.speechSynthesis.cancel();
    const u = utter(text);
    u.onend = () => {
      if (id !== tok.current) return;
      if (guarded) { guardRef.current = false; resetRec(); }
      done?.();
    };
    window.speechSynthesis.speak(u);
  };

  const play = (n: number, p = 0) => {
    if (n >= flat.length) {
      pausedRef.current = true; setPaused(true);
      return say('Fim do cardápio. Diga voltar, ou quero e o nome de uma categoria.', undefined, true);
    }
    if (n < 0) n = 0;
    idx.current = n; setCur(n); pausedRef.current = false; setPaused(false);
    const f = flat[n];
    // Cada parte (nome, descrição, preço) é falada em seguida; o microfone já está ouvindo o tempo todo
    say((p === 0 && f.first ? `${f.cat}. ` : '') + f.parts[p], () => (p < f.parts.length - 1 ? play(n, p + 1) : play(n + 1)));
  };
  const pause = () => { tok.current++; window.speechSynthesis?.cancel(); pausedRef.current = true; setPaused(true); };
  const jumpCat = (dir: 1 | -1) => {
    const ci = flat[idx.current].ci + dir;
    const n = flat.findIndex((f) => f.ci === Math.max(0, ci) && f.first);
    play(n < 0 ? idx.current : n);
  };
  const exit = () => { pause(); activeRef.current = false; try { recRef.current?.abort(); } catch { /* ignora */ } onExit(); };

  /** Executa o que a pessoa falou. Devolve false se não era um comando. */
  const act = (s: string): boolean => {
    if (!s || guardRef.current) return false;
    const nWords = s.split(' ').length;
    const key = (cmd: string) => {
      const now = Date.now();
      if (lastAct.current.key === cmd && now - lastAct.current.at < 900) return false; // evita repetir o mesmo comando
      lastAct.current = { key: cmd, at: now };
      return true;
    };
    if (nWords <= 4) {
      const c = parse(s);
      if (c) {
        if (!key(c)) return true;
        if (c === 'next') play(idx.current + 1);
        else if (c === 'prev') play(idx.current - 1);
        else if (c === 'repeat') play(idx.current);
        else if (c === 'nextCat') jumpCat(1);
        else if (c === 'prevCat') jumpCat(-1);
        else if (c === 'pause') { pause(); say('Pausado.'); }
        else if (c === 'resume') play(idx.current);
        else if (c === 'exit') exit();
        return true;
      }
    }
    // Nomes: o app também fala nomes de categorias e pratos, então enquanto lê só aceito com "quero ...".
    // Pausado, aceito o nome sozinho.
    const allowName = pausedRef.current || NAME_PREFIX.test(s);
    if (!allowName) return false;
    if (!pausedRef.current && recent.current.includes(s)) return false; // eco
    const ci = menu.categories.findIndex((cat) => new RegExp(`\\b${norm(cat.name).replace(/s$/, '')}s?\\b`).test(s));
    if (ci >= 0 && nWords <= 5) {
      const n = flat.findIndex((f) => f.ci === ci && f.first);
      if (n >= 0 && key('cat' + ci)) { play(n); return true; }
    }
    if (nWords <= 8) {
      const words = s.split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/s$/, ''));
      if (words.length) {
        const hits = flat.map((f, i) => ({ i, f })).filter((h) => words.every((w) => h.f.n.includes(w)));
        if (hits.length === 1) { if (key('dish' + hits[0].i)) play(hits[0].i); return true; }
        if (hits.length > 1) {
          if (!key('multi' + words.join('-'))) return true;
          pausedRef.current = true; setPaused(true);
          const names = hits.slice(0, 4).map((h) => h.f.name).join(', ');
          say(hits.length <= 4 ? `Encontrei ${hits.length} pratos: ${names}. Diga qual.` : `Encontrei vários pratos. Diga mais do nome. Por exemplo: ${names}.`, undefined, true);
          return true;
        }
      }
    }
    return false;
  };

  /** Avalia o que foi ouvido (espera um instante para não agir só em "pular" quando a pessoa ia dizer "pular categoria"). */
  const evaluate = () => {
    const entries = Object.entries(pend.current).map(([k, v]) => [Number(k), v] as const).sort((a, b) => a[0] - b[0]);
    pend.current = {};
    for (const [i, v] of entries) {
      for (let k = 0; k < v.alts.length; k++) {
        let s = norm(v.alts[k]);
        const c = consumed.current;
        if (c.i === i && s.startsWith(c.text)) s = s.slice(c.text.length).trim();
        if (!s) break;
        if (act(s)) { consumed.current = { i, text: norm(v.alts[0]) }; break; }
      }
    }
  };

  const resetRec = () => {
    pend.current = {};
    try { recRef.current?.abort(); } catch { /* ignora */ }
  };

  const startRec = () => {
    const SR = getSR();
    if (!SR || deniedRef.current || !activeRef.current || recRef.current) return;
    const rec = new SR();
    recRef.current = rec;
    const startedAt = Date.now();
    consumed.current = { i: -1, text: '' };
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.onresult = (e: any) => {
      let anyFinal = false;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alts: string[] = [];
        for (let k = 0; k < r.length; k++) alts.push(r[k].transcript);
        pend.current[i] = { alts };
        if (r.isFinal) anyFinal = true;
        if (i === e.results.length - 1) setHeard(alts[0]);
      }
      window.clearTimeout(evalTimer.current);
      evalTimer.current = window.setTimeout(evaluate, anyFinal ? 0 : 450);
    };
    rec.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        deniedRef.current = true; setMic('denied');
        say('O microfone está bloqueado. Use os botões na parte de baixo da tela.');
      }
    };
    rec.onend = () => {
      if (recRef.current === rec) recRef.current = null;
      if (!activeRef.current || deniedRef.current) return;
      // reinicia sozinho; se estiver falhando rápido demais, espera mais a cada vez
      const quick = Date.now() - startedAt < 1500;
      fast.current = quick ? fast.current + 1 : 0;
      window.clearTimeout(restartTimer.current);
      restartTimer.current = window.setTimeout(startRec, quick ? Math.min(3000, 400 * fast.current) : 150);
    };
    try { rec.start(); } catch { recRef.current = null; }
  };

  useEffect(() => {
    activeRef.current = true;
    const SR = getSR();
    const cats = menu.categories.map((c) => c.name).join(', ');
    startRec();
    say(
      SR
        ? `Menu alternativo. Você pode falar a qualquer momento: pular prato, voltar prato, pausar, continuar, pular categoria, categoria anterior. Para ir direto a um prato, diga quero e o nome do prato. Categorias: ${cats}.`
        : `Menu alternativo. A voz não funciona neste celular. Use os botões na parte de baixo da tela. Categorias: ${cats}.`,
      () => play(0),
      true,
    );
    return () => {
      activeRef.current = false;
      window.clearTimeout(evalTimer.current);
      window.clearTimeout(restartTimer.current);
      try { recRef.current?.abort(); } catch { /* ignora */ }
      tok.current++;
      window.speechSynthesis?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const f = flat[cur];
  const codeLabel = f.code ? `(${f.code}${f.code2 ? ` - ${f.code2}` : ''}) ` : '';
  const btn = 'flex flex-col items-center justify-center gap-1 rounded-2xl py-5 text-lg font-bold';
  return (
    <div className="flex min-h-screen flex-col" style={{ background: '#000', color: '#fff' }}>
      <header className="p-5">
        <h1 className="font-display text-4xl tracking-wide" style={{ color: t.accent }}>Menu alternativo</h1>
        <p className="mt-2 flex items-start gap-2 text-base opacity-80" role="status">
          {mic === 'ok' ? <Mic size={20} className="mt-1 shrink-0" /> : <MicOff size={20} className="mt-1 shrink-0" />}
          <span>
            {mic === 'ok' && 'Pode falar a qualquer momento: pular prato, voltar, pausar, continuar. Para um prato: “quero” e o nome.'}
            {mic === 'denied' && 'Microfone bloqueado. Use os botões.'}
            {mic === 'unsupported' && 'Voz não disponível neste celular. Use os botões.'}
            {heard && mic === 'ok' && <span className="block opacity-60">Ouvi: “{heard}”</span>}
          </span>
        </p>
      </header>
      <main className="flex-1 px-5 pb-80" aria-live="polite">
        <p className="text-2xl font-bold opacity-70">{f.cat}</p>
        <p className="mt-3 text-4xl font-extrabold leading-tight">{codeLabel}{f.name}</p>
        <p className="mt-4 text-2xl leading-snug opacity-90">{f.text.replace(f.name + '.', '').trim()}</p>
      </main>
      <nav className="fixed inset-x-0 bottom-0 grid grid-cols-2 gap-3 p-4" style={{ background: '#111' }} aria-label="Controles (reserva)">
        <button className={btn} style={{ background: t.accent }} onClick={() => (paused ? play(idx.current) : pause())}>
          {paused ? <Play size={30} /> : <Pause size={30} />}{paused ? 'Continuar' : 'Pausar'}
        </button>
        <button className={btn} style={{ background: '#333' }} onClick={() => play(idx.current + 1)}><SkipForward size={30} />Pular prato</button>
        <button className={btn} style={{ background: '#333' }} onClick={() => play(idx.current - 1)}><SkipBack size={30} />Voltar prato</button>
        <button className={btn} style={{ background: '#333' }} onClick={() => jumpCat(1)}><ChevronsRight size={30} />Pular categoria</button>
        <button className={btn} style={{ background: '#333' }} onClick={() => jumpCat(-1)}><ChevronsLeft size={30} />Categoria anterior</button>
        <button className={btn} style={{ background: '#333' }} onClick={exit}><ArrowLeft size={30} />Cardápio normal</button>
      </nav>
    </div>
  );
}

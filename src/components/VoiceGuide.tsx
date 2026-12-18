import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import type { Menu } from '@/lib/types';
import { speechSupported, utter } from '@/lib/speech';
import {
  advance,
  decide,
  guideList,
  heardClose,
  heardSkip,
  heardStop,
  itemGuideSpeech,
  initialStep,
  loadGuideStep,
  orderByName,
  pauseStep,
  pickHeard,
  saveGuideStep,
  type GuideStep,
} from '@/lib/voiceGuide';

type SR = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: { length: number; [i: number]: { length: number; isFinal?: boolean; [j: number]: { transcript: string } } }; resultIndex: number }) => void) | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

function createRecognition(): SR | null {
  const w = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.lang = 'pt-BR';
  r.continuous = true;
  // Respostas curtas (sim/não/comida/bebida) são aceitas assim que o Chrome
  // ouve, sem esperar ele "fechar" a frase (veja onresult).
  r.interimResults = true;
  r.maxAlternatives = 5; // várias interpretações: ajuda muito em palavras curtas (comida/bebida)
  return r;
}

const GAP_MS = 900; // respiro entre um prato e o próximo (a leitura não para)

/** Guia de voz do cliente: ouve "Começar" e depois fala o cardápio sozinho. */
export default function VoiceGuide({ menu, onReadingItem }: { menu: Menu; onReadingItem?: (id: string | null) => void }) {
  const [active, setActive] = useState(false);
  const [listening, setListening] = useState(false); // o microfone está ouvindo de verdade
  const [status, setStatus] = useState('Guia de voz desligado.');
  const [noMic, setNoMic] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [step, setStep] = useState<GuideStep>(initialStep);
  const [closed, setClosed] = useState(false); // "fechar aplicativo"
  const [heard, setHeard] = useState(''); // o que o microfone entendeu por último (para ver na tela)

  const stepRef = useRef<GuideStep>(initialStep);
  const activeRef = useRef(false);
  const srRef = useRef<SR | null>(null);
  const timerRef = useRef<number | null>(null);
  const watchdogRef = useRef<number | null>(null);
  const startedRef = useRef(false);
  const speakingRef = useRef(false); // o app está falando agora (o microfone ouve ele)
  const listeningRef = useRef(false); // o microfone está ouvindo de verdade (o vigia usa ele)
  const handledIdx = useRef(-1); // resposta (do microfone) que já foi tratada: não trata duas vezes
  const speakSeq = useRef(0); // cada fala tem um número: fala antiga não pode avançar o prato
  const recentRef = useRef<string[]>([]); // últimas falas do app (para não confundir o eco com pedido)
  const orderTimer = useRef<number | null>(null); // espera o cliente terminar de falar o nome

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const speak = useCallback((text: string, onDone?: () => void) => {
    const seq = ++speakSeq.current;
    speakingRef.current = true;
    if (!speechSupported() || !text) {
      speakingRef.current = false;
      onDone?.();
      return;
    }
    window.speechSynthesis.cancel();
    recentRef.current = [...recentRef.current.slice(-1), text];
    const u = utter(text);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(safety);
      // O app parou de falar (mesmo que a fala já tenha sido trocada por
      // outra): sem isso o vigia do microfone não religava o microfone
      // depois de uma pausa, porque achava que o app ainda estava falando.
      speakingRef.current = false;
      // Fala antiga (já foi trocada por outra): não mexe em nada.
      if (seq !== speakSeq.current) return;
      onDone?.();
    };
    // Segurança: se a voz travar (ex.: celular bloqueando som sem toque),
    // o fluxo continua mesmo assim em vez de ficar parado para sempre.
    // O timer conta os caracteres do texto, mas os números crescem muito ao
    // serem falados ("135" vira "cento e trinta e cinco") — o timer curto
    // cortava o último preço dos pratos com 2 valores. Folga de sobra: a
    // fala normal termina pelo onend; o timer só salva se a voz travar.
    const safety = window.setTimeout(finish, Math.min(30000, 5000 + text.length * 160));
    u.onend = finish;
    u.onerror = finish;
    // O app está falando de verdade só quando a fala começa: sem isso, o
    // cancel() da fala anterior marcava "não está falando" e o filtro de
    // eco deixava passar tudo (inclusive a voz do próprio app).
    u.onstart = () => {
      if (seq === speakSeq.current) speakingRef.current = true;
    };
    // O Chrome engole a fala nova se ela começar no mesmo instante do
    // cancel() (é o que quebrava o "Pula" no meio da leitura): espera um
    // pouco antes de falar.
    window.setTimeout(() => {
      if (seq !== speakSeq.current || !activeRef.current) return;
      window.speechSynthesis.speak(u);
    }, 120);
  }, []);

  const startListening = useCallback(() => {
    const sr = srRef.current;
    if (!sr) return;
    try {
      sr.start();
    } catch {
      // já estava ouvindo
    }
  }, []);

  // Vigia do microfone: o Chrome no Android às vezes desliga o
  // reconhecimento e uma só tentativa de religar falha — aí o app fica
  // mudo e não ouve mais "Pula", "bebidas" ou "parar aqui". A cada 1,5 s,
  // se o guia está ligado e o microfone está morto, tenta ligar de novo
  // (se já estiver ouvindo, não faz nada). Vale também enquanto o app
  // está falando, para o cliente conseguir interromper no meio do prato.
  const startWatchdog = useCallback(() => {
    if (watchdogRef.current !== null) return;
    watchdogRef.current = window.setInterval(() => {
      if (!activeRef.current || listeningRef.current) return;
      startListening();
    }, 1500);
  }, [startListening]);

  const stopWatchdog = useCallback(() => {
    if (watchdogRef.current !== null) {
      window.clearInterval(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  // Aplica o resultado da decisão: atualiza o passo, fala e (re)arma o microfone.
  const apply = useCallback(
    (res: { say: string; step: GuideStep; listen: boolean }) => {
      stepRef.current = res.step;
      setStep(res.step);
      saveGuideStep(res.step);
      clearTimer();
      if (!activeRef.current) return;
      // avisa a tela qual prato está sendo lido (destaque para quem enxerga)
      if (res.step.phase === 'reading' && res.step.list) {
        const items = guideList(menu, res.step.list);
        onReadingItem?.(items[res.step.index]?.item.id ?? null);
      } else {
        onReadingItem?.(null);
      }
      if (!res.say) {
        if (res.listen) startListening();
        return;
      }
      setStatus('');
      speak(res.say, () => {
        if (!activeRef.current) return;
        if (res.step.phase === 'reading') {
          // terminou de falar o item: só um respiro e já lê o próximo
          // (ou repete o mesmo, se o cliente disse "para" ou "volta")
          timerRef.current = window.setTimeout(() => {
            if (!activeRef.current) return;
            apply(advance(menu, stepRef.current));
          }, GAP_MS);
        }
        if (res.step.phase === 'askWhich' || res.step.phase === 'offer') srRef.current?.abort();
        if (res.listen) startListening();
      });
    },
    [menu, onReadingItem, speak, startListening],
  );

  const stopAll = useCallback(() => {
    activeRef.current = false;
    setActive(false);
    setListening(false);
    listeningRef.current = false;
    stopWatchdog();
    speakSeq.current++; // cancela fala que ainda ia começar
    clearTimer();
    onReadingItem?.(null);
    if (srRef.current) {
      try {
        srRef.current.abort();
      } catch {
        /* já parado */
      }
    }
    if (speechSupported()) window.speechSynthesis.cancel();
    setStatus('Guia de voz desligado.');
  }, [onReadingItem, stopWatchdog]);

  // Pausa o guia (ex.: chegou uma ligação): a voz para na hora e o app
  // guarda onde parou. Para voltar, o cliente fala "continuar" ou toca em
  // Continuar. O microfone continua ligado para ouvir o "continuar".
  const pauseGuide = useCallback(() => {
    if (!activeRef.current) return;
    const cur = stepRef.current;
    if (cur.phase === 'paused' || cur.phase === 'waiting' || cur.phase === 'idle') return;
    clearTimer();
    speakSeq.current++; // cancela fala que ainda ia começar
    speakingRef.current = false;
    if (speechSupported()) window.speechSynthesis.cancel();
    const paused = pauseStep(cur);
    stepRef.current = paused;
    setStep(paused);
    saveGuideStep(paused);
    onReadingItem?.(null);
    setStatus('Pausado. Fale "continuar" ou toque em Continuar.');
  }, [onReadingItem]);

  // "Fechar aplicativo": desliga voz e microfone e tenta fechar a aba. O
  // navegador só deixa fechar em alguns casos; nos outros fica a tela de
  // encerrado.
  const closeApp = useCallback(() => {
    stopAll();
    stepRef.current = initialStep;
    setStep(initialStep);
    saveGuideStep(initialStep); // ao reabrir, começa do zero
    setHeard('');
    setClosed(true);
    if (speechSupported()) {
      window.setTimeout(() => window.speechSynthesis.speak(utter('Aplicativo encerrado.')), 150);
    }
    window.setTimeout(() => window.close(), 2000);
  }, [stopAll]);
  const closeRef = useRef(closeApp);
  closeRef.current = closeApp;
  const pauseRef = useRef(pauseGuide);
  pauseRef.current = pauseGuide;
  const applyRef = useRef(apply);
  applyRef.current = apply;

  const feed = useCallback(
    (text: string) => {
      const res = decide(menu, stepRef.current, text);
      if (!res.say && res.step === stepRef.current) return; // nada a fazer
      clearTimer();
      // "Parar" no meio da leitura: silencia a voz na hora e guarda o prato.
      if (res.step.phase === 'paused' && stepRef.current.phase === 'reading') {
        pauseGuide();
        return;
      }
      apply(res);
    },
    [apply, menu, pauseGuide],
  );

  // O `feed` muda quando o menu muda (ex.: a nuvem carregou): o
  // reconhecimento guarda o `feed` da hora em que ligou — sem o ref, o
  // guia decidia com o cardápio velho depois que a nuvem chegava.
  const feedRef = useRef(feed);
  feedRef.current = feed;

  // O cardápio mais novo para o microfone (o reconhecimento é criado uma vez
  // só e não pode ficar com o menu velho depois que a nuvem chega).
  const menuRef = useRef(menu);
  menuRef.current = menu;

  // Quando o celular sai do app (ex.: atender uma ligação), o guia pausa
  // sozinho — quando desligar, é só falar "continuar" ou tocar em Continuar.
  useEffect(() => {
    const onLeave = () => pauseGuide();
    const onVis = () => {
      if (document.hidden) onLeave();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onLeave);
    };
  }, [pauseGuide]);

  // O `start` muda quando o menu muda (a nuvem carregou): a abertura
  // automática dependia dele e, quando ele mudava, a limpeza do efeito
  // cancelava o temporizador e o guia nunca ligava ("desligado"). Sem o
  // ref, o `start` é guardado e a abertura roda uma vez só, com o `start`
  // mais novo na hora de ligar.
  const startRef = useRef<() => void>(() => {});
  const start = useCallback(() => {
    if (activeRef.current) return;
    activeRef.current = true;
    setActive(true);
    setMicDenied(false);
    // Se a página foi recarregada no meio do cardápio, volta em pausa no
    // mesmo ponto: o cliente fala "continuar" e segue de onde parou.
    const restored = loadGuideStep(menuRef.current);
    const first = restored ?? initialStep;
    stepRef.current = first;
    setStep(first);
    const sr = createRecognition();
    if (!sr) {
      setNoMic(true);
      setStatus('Este aparelho não entende voz. Toque em "Começar" abaixo.');
    } else {
      setNoMic(false);
      srRef.current = sr;
      sr.onstart = () => { listeningRef.current = true; setListening(true); handledIdx.current = -1; };
      sr.onresult = (e) => {
        const idx = e.results.length - 1;
        const r = e.results[idx];
        const alts: string[] = [];
        for (let i = 0; i < r.length; i++) {
          const t = r[i]?.transcript;
          if (t && t.trim()) alts.push(t);
        }
        if (alts.length) setHeard(alts[0].trim());
        if (!activeRef.current) return;
        if (heardClose(alts)) {
          handledIdx.current = idx;
          closeRef.current();
          return;
        }
        if (handledIdx.current === idx) return; // essa fala já foi tratada
        if (orderTimer.current !== null) {
          window.clearTimeout(orderTimer.current);
          orderTimer.current = null;
        }
        // Enquanto o app fala, o microfone ouve a voz do próprio app:
        // só passa o que pode ser comando do cliente naquela fase.
        const phase = stepRef.current.phase;
        // Respostas curtas valem na hora, sem esperar o Chrome fechar a frase
        // (era isso que exigia falar "comida" alto e mais de uma vez).
        const quick = phase === 'askWhich' || phase === 'offer' || phase === 'waiting' || phase === 'welcome' || phase === 'choice' || phase === 'afterList' || phase === 'confirmSwitch' || phase === 'paused';
        if (phase === 'reading' || phase === 'welcome' || phase === 'choice' || phase === 'afterList' || phase === 'confirmSwitch' || phase === 'askWhich' || phase === 'offer') {
          let spoken = '';
          if (phase === 'reading' && stepRef.current.list && speakingRef.current) {
            const cur = guideList(menuRef.current, stepRef.current.list)[stepRef.current.index];
            if (cur) spoken = itemGuideSpeech(cur.item, cur.category);
          }
          if (heardStop(alts, spoken, Boolean(r.isFinal))) {
            handledIdx.current = idx;
            pauseRef.current();
            sr.abort(); // escuta limpa para ouvir o "continuar"
            return;
          }
        }
        if (phase === 'reading' && stepRef.current.list) {
          const it = guideList(menuRef.current, stepRef.current.list)[stepRef.current.index];
          if (it && heardSkip(alts, itemGuideSpeech(it.item, it.category))) {
            handledIdx.current = idx;
            feedRef.current('pular');
            // Recomeça a escuta: sem isso o próximo "pular" caía na mesma
            // frase (já tratada) e era ignorado.
            sr.abort();
            return;
          }
        }
        // Pedido pelo nome ("parmegiana"): espera um instante, para pegar o
        // nome inteiro ("parmegiana simples de frango").
        const own = speakingRef.current || phase === 'reading' ? recentRef.current.join(' ') : '';
        if (orderByName(menuRef.current, stepRef.current, alts, own)) {
          const go = () => {
            orderTimer.current = null;
            const res = orderByName(menuRef.current, stepRef.current, alts, own);
            if (!res || !activeRef.current) return;
            handledIdx.current = idx;
            clearTimer();
            applyRef.current(res);
            sr.abort();
          };
          if (r.isFinal) go();
          else orderTimer.current = window.setTimeout(go, 900);
          return;
        }
        if (!r.isFinal && !quick) return;
        const heardCmd = pickHeard(menuRef.current, stepRef.current, alts, speakingRef.current, !r.isFinal);
        if (heardCmd) {
          handledIdx.current = idx;
          feedRef.current(heardCmd);
          sr.abort();
        }
      };
      sr.onend = () => {
        listeningRef.current = false;
        setListening(false);
        if (!activeRef.current) return;
        // Espera um pouco antes de ligar de novo (o Chrome falha se for na hora).
        window.setTimeout(() => {
          if (activeRef.current) startListening();
        }, 150);
      };
      sr.onerror = (e) => {
        listeningRef.current = false;
        setListening(false);
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          // Na pausa (ex.: durante uma ligação) o microfone pode ficar
          // ocupado: não desliga o guia, o vigia tenta de novo quando voltar.
          if (stepRef.current.phase === 'paused') return;
          setMicDenied(true);
          setStatus('O microfone não foi permitido. Toque em "Permitir" no navegador e depois no microfone aqui.');
          stopAll();
        } else if (e.error === 'no-speech' || e.error === 'network' || e.error === 'aborted') {
          // Erro passageiro: tenta ouvir de novo em vez de ficar mudo.
          window.setTimeout(() => {
            if (activeRef.current) startListening();
          }, 200);
        }
      };
      startListening();
      startWatchdog();
    }
    // Não fala nada ainda: espera o cliente dizer "Começar".
    setStatus(restored ? 'Pausado. Fale "continuar" ou toque em Continuar.' : 'Diga "Começar" para ouvir o cardápio.');
  }, [feed, startListening, stopAll, startWatchdog]);
  startRef.current = start;

  // Liga o microfone sozinho quando a tela do cliente abre (o QR já caiu direto aqui).
  // Roda uma vez só: se dependesse do `start` (que muda quando o menu
  // muda), a limpeza cancelava o temporizador e o guia nunca ligava.
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    const t = window.setTimeout(() => startRef.current(), 800);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(
    () => () => {
      activeRef.current = false;
      clearTimer();
      speakSeq.current++; // cancela fala que ainda ia começar
      if (watchdogRef.current !== null) {
        window.clearInterval(watchdogRef.current);
        watchdogRef.current = null;
      }
      if (srRef.current) {
        try {
          srRef.current.abort();
        } catch {
          /* já parado */
        }
      }
      if (speechSupported()) window.speechSynthesis.cancel();
    },
    [],
  );

  const t = menu.theme;
  const tap = (text: string) => {
    if (!activeRef.current) start();
    feed(text);
  };

  // Prato que está sendo lido agora (para mostrar em letras grandes).
  // Na pausa, continua mostrando o prato onde parou.
  const currentItem =
    step.phase === 'offer'
      ? [...guideList(menu, 'food'), ...guideList(menu, 'drink')].find((x) => x.item.id === step.choices?.[0]) ?? null
      : (step.phase === 'reading' || step.phase === 'paused') && step.list ? guideList(menu, step.list)[step.index] : null;

  if (closed) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 px-6 text-center" style={{ background: t.bg, color: t.text }} role="alert">
        <p className="text-2xl font-bold">Aplicativo encerrado.</p>
        <p className="opacity-80">O microfone está desligado. Pode fechar esta página.</p>
        <button onClick={() => { setClosed(false); start(); }} className="rounded-full px-6 py-3 text-lg font-bold text-white" style={{ background: t.accent }}>Abrir de novo</button>
      </div>
    );
  }

  return (
    <div
      className="fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-3xl p-4 shadow-2xl"
      style={{ background: t.card, border: `2px solid ${t.accent}`, color: t.text }}
      role="region"
      aria-label="Guia de voz do cardápio"
    >
      <div className="flex items-center gap-3">
        <button
          onClick={() => (active ? stopAll() : start())}
          aria-label={active ? 'Desligar guia de voz' : 'Ligar guia de voz'}
          aria-pressed={active}
          className="grid h-16 w-16 shrink-0 place-items-center rounded-full text-white"
          style={{ background: listening ? t.accent : '#555' }}
        >
          {active ? <Mic size={30} /> : <MicOff size={30} />}
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-bold">
            <Volume2 size={18} style={{ color: t.accent }} />
            Guia de voz {active ? 'ligado' : 'desligado'}
          </p>
          {status && (
            <p className="mt-0.5 text-sm leading-snug opacity-80" aria-live="polite">
              {status}
            </p>
          )}
          {heard && active && (
            <p className="mt-0.5 text-xs leading-snug opacity-50">Ouvi: “{heard}”</p>
          )}
        </div>
      </div>

      {currentItem && (
        <p className="mt-3 rounded-xl px-3 py-2 text-center text-xl font-bold" style={{ background: t.accent, color: '#fff' }}>
          {currentItem.item.name}
        </p>
      )}

      {active && (
        <div className="mt-3 flex flex-wrap gap-2">
          {step.phase === 'waiting' && (
            <button onClick={() => tap('começar')} className="rounded-full px-6 py-3 text-lg font-bold text-white" style={{ background: t.accent }}>Começar</button>
          )}
          {step.phase === 'welcome' && (
            <>
              <button onClick={() => tap('sim')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Sim, pode falar</button>
              <button onClick={() => tap('não')} className="rounded-full border px-5 py-3 text-base font-bold" style={{ borderColor: t.accent, color: t.text }}>Não, obrigado</button>
            </>
          )}
          {step.phase === 'choice' && (
            <>
              <button onClick={() => tap('comida')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Comida</button>
              <button onClick={() => tap('bebida')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Bebida</button>
            </>
          )}
          {step.phase === 'reading' && (
            <>
              <button onClick={() => tap('quero')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Quero esse</button>
              <button onClick={() => tap('pula')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Pular</button>
              <button onClick={() => tap('volta')} className="rounded-full border px-5 py-3 text-base font-bold" style={{ borderColor: t.accent, color: t.text }}>Voltar</button>
              <button onClick={() => tap('para')} className="rounded-full border px-5 py-3 text-base font-bold" style={{ borderColor: t.accent, color: t.text }}>Parar</button>
              <button onClick={() => tap('repete')} className="rounded-full border px-5 py-3 text-base font-bold" style={{ borderColor: t.accent, color: t.text }}>Repetir</button>
            </>
          )}
          {step.phase === 'askWhich' &&
            [...guideList(menu, 'food'), ...guideList(menu, 'drink')]
              .filter((x) => step.choices?.includes(x.item.id))
              .slice(0, 8)
              .map((x) => (
                <button key={x.item.id} onClick={() => tap(`${x.item.name} ${x.category.name}`)} className="rounded-full border px-4 py-2 text-sm font-bold" style={{ borderColor: t.accent, color: t.text }}>{x.item.name}</button>
              ))}
          {(step.phase === 'afterList' || step.phase === 'confirmSwitch' || step.phase === 'offer') && (
            <>
              <button onClick={() => tap('sim')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Sim</button>
              <button onClick={() => tap('não')} className="rounded-full border px-5 py-3 text-base font-bold" style={{ borderColor: t.accent, color: t.text }}>Não</button>
            </>
          )}
          {step.phase === 'idle' && (
            <button onClick={() => tap('me fale o cardápio')} className="rounded-full px-5 py-3 text-base font-bold text-white" style={{ background: t.accent }}>Ouvir o cardápio</button>
          )}
          {step.phase === 'paused' && (
            <button onClick={() => tap('continuar')} className="rounded-full px-6 py-3 text-lg font-bold text-white" style={{ background: t.accent }}>Continuar</button>
          )}
          {active && step.phase !== 'paused' && step.phase !== 'waiting' && step.phase !== 'idle' && (
            <button onClick={pauseGuide} className="rounded-full border px-5 py-3 text-base font-bold" style={{ borderColor: t.accent, color: t.text }}>Pausar</button>
          )}
        </div>
      )}

      {(noMic || micDenied) && (
        <p className="mt-3 text-sm leading-snug opacity-80">
          {noMic
            ? 'Este aparelho não entende voz (use o Chrome no Android). Os botões acima funcionam do mesmo jeito.'
            : 'O microfone não foi permitido. Permita o microfone no navegador e toque no microfone aqui para tentar de novo.'}
        </p>
      )}
    </div>
  );
}

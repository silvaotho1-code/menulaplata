import { useEffect, useState } from 'react';
import { Volume2, VolumeX, Square, Settings } from 'lucide-react';
import type { Menu } from '@/lib/types';
import { brl } from '@/lib/store';
import { itemSpeech, speechSupported, useSpeech } from '@/lib/speech';
import VoiceGuide from '@/components/VoiceGuide';

const img = (n: string) => `${import.meta.env.BASE_URL}img/${n}.jpg`;

export default function MenuView({ menu }: { menu: Menu }) {
  const { playing, toggle, stop } = useSpeech();
  const t = menu.theme;
  const ok = speechSupported();
  const [readingId, setReadingId] = useState<string | null>(null);

  // Quando o guia de voz lê um prato, rola a tela até ele e destaca o cartão.
  useEffect(() => {
    if (!readingId) return;
    document.getElementById(`item-${readingId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [readingId]);

  return (
    <div
      style={{ background: t.bg, color: t.text, ['--ring' as string]: t.accent + '99' }}
      className="min-h-screen"
    >
      <header
        className="relative overflow-hidden px-6 pt-14 pb-10 text-center"
        style={{ background: `radial-gradient(120% 90% at 50% 110%, ${t.accent}66 0%, ${t.accent}1f 40%, transparent 70%)` }}
      >
        <h1 className="sr-only">{menu.name}</h1>
        <img src={img('splash')} alt={menu.name} className="mx-auto w-full max-w-md" />
        {menu.tagline && <p className="mt-3 text-lg opacity-80">{menu.tagline}</p>}
        <p className="mt-5 text-sm opacity-70">
          {ok ? 'Toque no alto-falante ao lado de cada prato para ouvir a descrição.' : 'Seu navegador não suporta narração em voz.'}
        </p>
        <a
          href="#/dono"
          aria-label="Administrador"
          title="Administrador"
          className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full opacity-30 transition-opacity hover:opacity-80 focus:opacity-80"
          style={{ color: t.text }}
        >
          <Settings size={18} />
        </a>
      </header>

      <nav
        className="sticky top-0 z-10 flex gap-2 overflow-x-auto px-4 py-3 backdrop-blur"
        style={{ background: t.bg + 'ee', borderBottom: `1px solid ${t.accent}33` }}
        aria-label="Categorias"
      >
        {menu.categories.map((c) => (
          <a
            key={c.id}
            href={`#cat-${c.id}`}
            onClick={(e) => { e.preventDefault(); document.getElementById(`cat-${c.id}`)?.scrollIntoView({ behavior: 'smooth' }); }}
            className="shrink-0 rounded-full px-4 py-2 text-sm font-semibold"
            style={{ border: `1px solid ${t.accent}88`, color: t.text }}
          >
            {c.name}
          </a>
        ))}
      </nav>

      <main className="mx-auto max-w-2xl px-4 pb-32 pt-4">
        {menu.categories.map((c) => (
          <section key={c.id} id={`cat-${c.id}`} className="scroll-mt-20 pt-8">
            {c.img ? (
              <>
                <h2 className="sr-only">{c.name}</h2>
                <img src={img(c.img)} alt="" className="w-full rounded-xl" />
              </>
            ) : (
              <h2 className="font-display text-4xl tracking-wide" style={{ color: t.accent }}>{c.name}</h2>
            )}
            {c.labels && <p className="mt-3 text-sm font-semibold opacity-70">Preços: {c.labels[0]} | {c.labels[1]}</p>}
            {c.note && <p className="mt-2 rounded-lg px-3 py-2 text-sm font-semibold" style={{ background: t.accent, color: '#fff' }}>{c.note}</p>}
            <ul className="mt-3 space-y-3">
              {c.items.map((i) => {
                const on = playing === i.id;
                const reading = readingId === i.id;
                return (
                  <li
                    key={i.id}
                    id={`item-${i.id}`}
                    className="flex items-start gap-3 rounded-2xl p-4"
                    style={{ background: t.card, border: `2px solid ${reading ? t.accent : on ? t.accent : t.accent + '22'}` }}
                  >
                    <div className="min-w-0 flex-1">
                      <h3 className="text-lg font-bold leading-snug">
                        {i.code && <span className="opacity-60">({i.code}{i.code2 ? ` - ${i.code2}` : ''}) </span>}{i.name}
                      </h3>
                      {i.desc && <p className="mt-1 text-[15px] leading-relaxed opacity-80">{i.desc}</p>}
                      {i.price > 0 && (
                        <p className="mt-2 text-lg font-bold" style={{ color: t.accent }}>
                          {brl(i.price)}{i.price2 ? <span className="opacity-60"> | </span> : null}{i.price2 ? brl(i.price2) : null}
                        </p>
                      )}
                    </div>
                    {ok && (
                      <button
                        onClick={() => toggle(i.id, itemSpeech(i, c))}
                        aria-label={on ? `Parar narração de ${i.name}` : `Ouvir descrição de ${i.name}`}
                        aria-pressed={on}
                        className={`grid h-12 w-12 shrink-0 place-items-center rounded-full ${on ? 'speaking' : ''}`}
                        style={{ background: on ? t.accent : 'transparent', color: on ? t.bg : t.accent, border: `2px solid ${t.accent}` }}
                      >
                        {on ? <VolumeX size={22} /> : <Volume2 size={22} />}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        <ul className="mt-10 space-y-2 text-center text-sm opacity-75">
          {menu.notes.map((n) => <li key={n}>{n}</li>)}
        </ul>
      </main>

      {playing && (
        <button
          onClick={stop}
          className="fixed bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full px-6 py-3 font-bold shadow-2xl"
          style={{ background: t.accent, color: t.bg }}
        >
          <Square size={16} fill="currentColor" /> Parar narração
        </button>
      )}

      {/* Guia de voz para o cliente cego: fala sozinho e ouve "sim", "comida", "bebida", "pula". */}
      <VoiceGuide menu={menu} onReadingItem={setReadingId} />
    </div>
  );
}

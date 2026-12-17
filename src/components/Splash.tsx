import { useEffect, useRef } from 'react';
import type { Menu } from '@/lib/types';

const img = (n: string) => `${import.meta.env.BASE_URL}img/${n}.jpg`;

/** Abertura: COMEÇAR (quem enxerga) ou dois toques em qualquer lugar (menu alternativo). */
export default function Splash({ menu, onStart, onAlt }: { menu: Menu; onStart: () => void; onAlt: () => void }) {
  const timer = useRef<number | null>(null);
  const t = menu.theme;
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  const handleTap = (e: React.MouseEvent) => {
    const onButton = (e.target as HTMLElement).closest('[data-start]') !== null;
    if (timer.current !== null) { // segundo toque rápido
      window.clearTimeout(timer.current);
      timer.current = null;
      onAlt();
      return;
    }
    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (onButton) onStart();
    }, 350);
  };

  return (
    <div
      onClick={handleTap}
      className="flex min-h-screen flex-col items-center justify-center gap-8 px-6 text-center"
      style={{ background: `radial-gradient(120% 70% at 50% 100%, ${t.accent}55, ${t.bg} 65%)`, color: t.text }}
    >
      {/* Primeiro item para leitor de tela (VoiceOver/TalkBack); invisível para quem enxerga */}
      <button
        className="sr-only"
        onClick={(e) => { e.stopPropagation(); onAlt(); }}
      >
        Menu alternativo para quem não enxerga. Dê dois toques para abrir.
      </button>

      <img src={img('splash')} alt={menu.name} className="w-full max-w-sm rounded-2xl" />
      <p className="text-xl opacity-90">{menu.tagline}</p>
      <button
        data-start
        className="w-full max-w-xs rounded-full py-5 font-display text-4xl tracking-widest text-white"
        style={{ background: t.accent }}
      >
        COMEÇAR
      </button>
      <a
        href="#/dono"
        onClick={(e) => e.stopPropagation()}
        className="flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold opacity-80"
        style={{ borderColor: t.accent + '88', color: t.text }}
      >
        Administrador
      </a>
    </div>
  );
}

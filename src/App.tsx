import { useEffect, useRef, useState } from 'react';
import MenuView from '@/components/MenuView';
import Owner from '@/components/Owner';
import AdminGate from '@/components/AdminGate';
import Splash from '@/components/Splash';
import AltMenu from '@/components/AltMenu';
import type { Menu } from '@/lib/types';
import { isAdminSession } from '@/lib/adminAuth';
import { supabaseConfigured } from '@/lib/supabase';
import { decodeMenu, getCloudUpdatedAt, loadMenu, loadMenuFromCloud, loadMenuUpdatedAt, markCloudHydrated, saveMenu, saveMenuLocalOnly } from '@/lib/store';

const useHash = () => {
  const [h, setH] = useState(window.location.hash);
  useEffect(() => {
    const f = () => setH(window.location.hash);
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return h;
};

function SharedMenu({ code }: { code: string }) {
  const [menu, setMenu] = useState<Menu | null | undefined>(undefined);
  const [mode, setMode] = useState<'menu' | 'alt'>('menu');
  useEffect(() => { decodeMenu(code).then(setMenu); }, [code]);
  if (menu === undefined) return <div className="grid min-h-screen place-items-center bg-stone-950 text-stone-300">Carregando cardápio…</div>;
  if (menu === null) return <div className="grid min-h-screen place-items-center bg-stone-950 p-8 text-center text-stone-300">Não foi possível abrir este cardápio. Peça um novo QR Code ao restaurante.</div>;
  if (mode === 'alt') return <AltMenu menu={menu} onExit={() => setMode('menu')} />;
  return <MenuView menu={menu} />;
}

export default function App() {
  const hash = useHash();
  const [menu, setMenu] = useState<Menu>(loadMenu);
  const [intro, setIntro] = useState<'splash' | 'app' | 'alt'>('splash');
  const [adminOk, setAdminOk] = useState(isAdminSession());
  // O painel do dono só abre depois que a nuvem respondeu: numa janela
  // anônima o menu local é o padrão (sem senha) e a porta mostrava
  // "Cadastrar" mesmo já existindo administrador — cadastrar de novo
  // apagava a senha antiga na nuvem. Sem Supabase não há o que esperar.
  const [cloudReady, setCloudReady] = useState(!supabaseConfigured);
  // A nuvem não respondeu na abertura: a senha pode já existir lá e o
  // menu local (sem senha, na anônima) não pode dizer que não há ninguém.
  const [cloudError, setCloudError] = useState(false);
  const menuRef = useRef(menu);
  menuRef.current = menu;
  // A hora da última atualização do menu local ANTES de abrir: a nuvem só
  // é usada se for mais nova que ela. (Guardar aqui porque o save da
  // abertura marcaria "agora" e a nuvem pareceria velha.)
  const localTsRef = useRef(loadMenuUpdatedAt());
  // Não regrava o menu na abertura: ele já está no aparelho, e reescrever
  // marcaria "agora" como última atualização — a nuvem (mais antiga) então
  // pareceria velha e nunca seria carregada, e a senha não chegava no
  // celular nem na anônima. Só grava quando o menu muda de verdade.
  const firstMenuSave = useRef(true);
  // O menu que acabou de vir da nuvem não volta para a nuvem: só fica
  // guardado no aparelho. (Antes ele era regravado lá, e numa corrida o
  // cardápio padrão do aparelho novo era gravado por cima, apagando a senha.)
  const fromCloud = useRef(false);
  useEffect(() => {
    if (firstMenuSave.current) { firstMenuSave.current = false; return; }
    if (fromCloud.current) {
      fromCloud.current = false;
      saveMenuLocalOnly(menu, getCloudUpdatedAt());
      return;
    }
    saveMenu(menu);
  }, [menu]);

  // Ao abrir, tenta carregar o menu da nuvem (Supabase). Se vier um menu
  // válido e mais novo que o local, usa ele. O local não é apagado: se o
  // local for mais novo (ex.: edição feita sem internet), ele fica e sobe
  // para a nuvem no próximo save. Se a nuvem ainda não tem o cardápio
  // (tabela vazia, primeira abertura), grava o menu atual lá — sem isso
  // a linha nunca seria criada e o selo ficaria em "Modo local" para
  // sempre, mesmo com tudo certo.
  useEffect(() => {
    let alive = true;
    let loadError = false;
    let usedCloud = false;
    loadMenuFromCloud()
      .then(({ menu: cloud, error }) => {
        if (!alive) return;
        loadError = error;
        setCloudError(error);
        if (cloud) {
          if (getCloudUpdatedAt() >= localTsRef.current) {
            usedCloud = true;
            fromCloud.current = true;
            setMenu(cloud);
          }
        }
      })
      .finally(() => {
        markCloudHydrated();
        if (alive) {
          setCloudReady(true);
          // Só manda o menu local para a nuvem quando ele é o mais novo (edição
          // feita sem internet) ou quando a nuvem está vazia (primeira abertura).
          // Se o menu da nuvem foi usado, NÃO regrava: o menu local ainda é o
          // velho/padrão neste instante e apagaria a senha que está lá. E se
          // a nuvem não respondeu, também não grava por cima dela.
          if (!loadError && !usedCloud) saveMenu(menuRef.current);
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  // Tela inicial ao abrir o app: COMEÇAR (quem enxerga) ou dois toques (menu alternativo)
  const isRoot = hash === '' || hash === '#' || hash === '#/';
  if (isRoot && intro === 'splash') return <Splash menu={menu} onStart={() => setIntro('app')} onAlt={() => setIntro('alt')} />;
  if (isRoot && intro === 'alt') return <AltMenu menu={menu} onExit={() => setIntro('app')} />;

  if (hash.startsWith('#/c/') || hash === '#/c') return <SharedMenu code={hash.slice(4)} />;
  // Link do QR Code: abre direto na tela do cliente, sem a tela de abertura.
  if (hash === '#/cliente') return <MenuView menu={menu} />;
  if (hash === '#/preview') {
    return (
      <>
        <MenuView menu={menu} />
        <a href="#/" className="fixed right-3 top-3 z-20 rounded-full bg-black/80 px-4 py-2 text-sm font-semibold text-white">← Voltar ao painel</a>
      </>
    );
  }
  // Painel do dono: primeiro acesso cadastra a senha, depois pede a senha.
  // Qualquer outro endereço cai aqui também — o painel nunca abre sem senha.
  // Enquanto a nuvem não respondeu, não mostra a porta: o menu local ainda
  // é o padrão e ela diria que não há administrador (veja cloudReady).
  if (!cloudReady) {
    return <div className="grid min-h-screen place-items-center bg-stone-950 text-stone-300">Carregando…</div>;
  }
  if (adminOk) return <Owner menu={menu} setMenu={setMenu} onLock={() => setAdminOk(false)} />;
  return <AdminGate menu={menu} setMenu={setMenu} onUnlock={() => setAdminOk(true)} cloudError={cloudError} />;
}

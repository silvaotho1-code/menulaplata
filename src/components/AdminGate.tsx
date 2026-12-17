import { useState } from 'react';
import { Lock, LogIn, UserPlus } from 'lucide-react';
import type { Menu } from '@/lib/types';
import { genSalt, hasAdminPassword, hashPassword, setAdminSession, verifyPassword } from '@/lib/adminAuth';
import { loadMenuFromCloud, saveMenuToCloud } from '@/lib/store';
import { supabaseConfigured } from '@/lib/supabase';

const field = 'w-full rounded-lg border border-white/15 bg-white/5 px-3 py-3 text-white placeholder-white/40 focus:border-orange-400 focus:outline-none';

type Mode = 'menu' | 'login' | 'register';

/** Porta do painel do dono: "Entre e Cadastre" — só pode 1 administrador. */
export default function AdminGate({ menu, setMenu, onUnlock, cloudError }: { menu: Menu; setMenu: (m: Menu) => void; onUnlock: () => void; cloudError?: boolean }) {
  const registered = hasAdminPassword(menu);
  const [mode, setMode] = useState<Mode>('menu');
  const [pass, setPass] = useState('');
  const [pass2, setPass2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const register = async () => {
    setErr('');
    if (hasAdminPassword(menu)) return setErr('Já existe um administrador cadastrado. Só pode 1 administrador.');
    if (pass.length < 4) return setErr('A senha precisa ter pelo menos 4 números ou letras.');
    if (pass !== pass2) return setErr('As duas senhas não são iguais. Digite de novo.');
    setBusy(true);
    try {
      // Confere na nuvem antes de criar: numa janela anônima ou noutro
      // aparelho o menu local ainda não tem a senha, mas a nuvem tem —
      // criar outra apagaria a senha que já existe.
      const { menu: cloud, error } = await loadMenuFromCloud();
      // A nuvem não respondeu: não dá para saber se já existe senha — não
      // cria outra para não apagar a que já existe.
      if (error) {
        return setErr('Não consegui falar com a nuvem agora. Verifique a internet e tente de novo — não criei outra senha para não apagar a que já existe.');
      }
      if (cloud && hasAdminPassword(cloud)) {
        setMenu(cloud);
        setMode('login');
        setPass('');
        return setErr('Já existe um administrador cadastrado. Digite a senha para entrar.');
      }
      const salt = genSalt();
      const hash = await hashPassword(pass, salt);
      const base = cloud ?? menu;
      const next = { ...base, adminSalt: salt, adminPassHash: hash };
      // Guarda na nuvem e só vale se guardar lá: sem isso a senha só existe
      // neste aparelho e a anônima pede para criar outra de novo.
      if (supabaseConfigured) {
        const saved = await saveMenuToCloud(next);
        if (!saved) {
          return setErr('Não consegui guardar a senha na nuvem. Verifique a internet e tente de novo.');
        }
      }
      setMenu(next);
      setAdminSession();
      onUnlock();
    } catch {
      setErr('Não consegui guardar a senha. Tente de novo.');
    } finally {
      setBusy(false);
    }
  };

  const login = async () => {
    setErr('');
    if (!pass) return setErr('Digite a senha.');
    setBusy(true);
    try {
      const ok = await verifyPassword(menu, pass);
      if (!ok) return setErr('Senha errada. Tente de novo.');
      setAdminSession();
      onUnlock();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-stone-950 px-6 text-stone-100">
      <div className="w-full max-w-sm space-y-5 rounded-3xl border border-white/10 bg-white/[0.03] p-6">
        <div className="text-center">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-orange-600/15 text-orange-400">
            <Lock size={28} />
          </span>
          <h1 className="mt-3 font-display text-3xl tracking-wide text-orange-500">Administrador</h1>
          <p className="mt-1 text-sm text-stone-400">Entre com a sua senha ou cadastre-se. Só pode 1 administrador.</p>
        </div>

        {mode === 'menu' && (
          <div className="space-y-3">
            {cloudError && !registered ? (
              <>
                <p className="rounded-lg bg-yellow-500/10 p-3 text-sm text-yellow-200">
                  Não consegui falar com a nuvem agora. A senha pode já existir — recarregue a página antes de criar outra.
                </p>
                <button onClick={() => window.location.reload()}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-orange-600 py-3.5 font-bold text-white">
                  Recarregar a página
                </button>
              </>
            ) : (
              <>
                <button onClick={() => { setMode('login'); setErr(''); setPass(''); }}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-orange-600 py-3.5 font-bold text-white">
                  <LogIn size={18} /> Entrar
                </button>
                <button
                  onClick={() => { if (!registered) { setMode('register'); setErr(''); setPass(''); setPass2(''); } }}
                  disabled={registered}
                  className="flex w-full items-center justify-center gap-2 rounded-full border border-orange-500/60 py-3.5 font-bold text-orange-400 disabled:opacity-40">
                  <UserPlus size={18} /> Cadastrar
                </button>
                {registered && <p className="text-center text-sm text-stone-400">Já existe um administrador cadastrado.</p>}
              </>
            )}
          </div>
        )}

        {mode === 'login' && (
          <>
            <label className="block text-sm text-stone-400">Senha
              <input type="password" inputMode="numeric" autoComplete="current-password" className={field + ' mt-1'} placeholder="Digite a senha" value={pass}
                onChange={(e) => setPass(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') login(); }} />
            </label>
            {err && <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{err}</p>}
            <button onClick={login} disabled={busy} className="w-full rounded-full bg-orange-600 py-3.5 font-bold text-white disabled:opacity-50">
              {busy ? 'Aguarde…' : 'Entrar'}
            </button>
            <button onClick={() => { setMode('menu'); setErr(''); }} className="w-full text-center text-sm font-semibold text-orange-400">← Voltar</button>
          </>
        )}

        {mode === 'register' && (
          <>
            <label className="block text-sm text-stone-400">Crie a senha
              <input type="password" inputMode="numeric" autoComplete="new-password" className={field + ' mt-1'} placeholder="Digite a senha" value={pass}
                onChange={(e) => setPass(e.target.value)} />
            </label>
            <label className="block text-sm text-stone-400">Repita a senha
              <input type="password" inputMode="numeric" autoComplete="new-password" className={field + ' mt-1'} placeholder="Digite a senha de novo" value={pass2}
                onChange={(e) => setPass2(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') register(); }} />
            </label>
            {err && <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{err}</p>}
            <button onClick={register} disabled={busy} className="w-full rounded-full bg-orange-600 py-3.5 font-bold text-white disabled:opacity-50">
              {busy ? 'Aguarde…' : 'Cadastrar senha'}
            </button>
            <button onClick={() => { setMode('menu'); setErr(''); }} className="w-full text-center text-sm font-semibold text-orange-400">← Voltar</button>
          </>
        )}

        <a href="#/cliente" className="block text-center text-sm font-semibold text-orange-400">← Voltar ao cardápio</a>
      </div>
    </div>
  );
}

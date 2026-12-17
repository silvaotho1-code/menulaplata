import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Plus, Trash2, Download, Printer, Copy, Eye, ListChecks, Palette, QrCode, Check, KeyRound, LogOut } from 'lucide-react';
import type { Category, Menu, Theme } from '@/lib/types';
import { encodeMenu, getCloudStatus, loadBase, saveBase, uid } from '@/lib/store';
import { supabaseConfigured } from '@/lib/supabase';
import { clearAdminSession, genSalt, hashPassword, verifyPassword } from '@/lib/adminAuth';

const PRESETS: { name: string; theme: Theme }[] = [
  { name: 'Brasa', theme: { bg: '#120c09', card: '#1e1410', accent: '#e8541e', text: '#f6ebe0' } },
  { name: 'Oliva', theme: { bg: '#0f1a14', card: '#17261d', accent: '#c9a24b', text: '#f1efe4' } },
  { name: 'Vinho', theme: { bg: '#1a0b12', card: '#27121b', accent: '#e0527a', text: '#f8e9ee' } },
  { name: 'Claro', theme: { bg: '#faf6ef', card: '#ffffff', accent: '#b5381a', text: '#2a1a12' } },
];
const COLOR_LABELS: [keyof Theme, string][] = [['bg', 'Fundo'], ['card', 'Cartões'], ['accent', 'Destaque'], ['text', 'Texto']];

type Tab = 'menu' | 'cores' | 'qr';
const field = 'w-full rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-white placeholder-white/40 focus:border-orange-400 focus:outline-none';

export default function Owner({ menu, setMenu, onLock }: { menu: Menu; setMenu: (m: Menu) => void; onLock?: () => void }) {
  const [tab, setTab] = useState<Tab>('menu');
  const [cloud, setCloud] = useState(getCloudStatus());
  const [showPass, setShowPass] = useState(false);
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [nw2, setNw2] = useState('');
  const [passMsg, setPassMsg] = useState('');
  useEffect(() => {
    const f = () => setCloud(getCloudStatus());
    window.addEventListener('cardapio-cloud', f);
    return () => window.removeEventListener('cardapio-cloud', f);
  }, []);
  const upd = (patch: Partial<Menu>) => setMenu({ ...menu, ...patch });
  const setCat = (id: string, fn: (c: Category) => Category) =>
    upd({ categories: menu.categories.map((c) => (c.id === id ? fn(c) : c)) });

  const tabs: [Tab, string, typeof Eye][] = [['menu', 'Cardápio', ListChecks], ['cores', 'Cores', Palette], ['qr', 'QR Code', QrCode]];

  return (
    <div className="min-h-screen bg-stone-950 text-stone-100">
      <header className="border-b border-white/10 px-5 py-5">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-4xl tracking-wide text-orange-500">Cardápio Falado</h1>
            <p className="text-sm text-stone-400">Monte o cardápio, escolha as cores e imprima o QR Code.</p>
            <p className="mt-1">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${cloud === 'ok' ? 'bg-green-500/15 text-green-400' : 'bg-white/5 text-stone-400'}`}
                title={cloud === 'ok' ? 'Cardápio salvo na nuvem (Supabase).' : supabaseConfigured ? 'Não consegui falar com a nuvem — confira as variáveis do Supabase.' : 'Sem Supabase configurado: o cardápio fica só neste aparelho.'}
              >
                <span className={`h-2 w-2 rounded-full ${cloud === 'ok' ? 'bg-green-400' : 'bg-stone-500'}`} />
                {cloud === 'ok' ? 'Online (Supabase)' : 'Modo local'}
              </span>
            </p>
          </div>
          <a href="#/preview" className="flex items-center gap-2 rounded-full border border-orange-500/60 px-4 py-2 text-sm font-semibold text-orange-400">
            <Eye size={16} /> Ver como cliente
          </a>
        </div>
        <div className="mx-auto mt-3 flex max-w-3xl flex-wrap gap-2">
          <button onClick={() => { setShowPass((v) => !v); setPassMsg(''); }}
            className="flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-stone-300">
            <KeyRound size={14} /> Trocar senha
          </button>
          <button
            onClick={() => { clearAdminSession(); onLock?.(); window.location.hash = '#/cliente'; }}
            className="flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-xs font-semibold text-stone-300">
            <LogOut size={14} /> Sair
          </button>
        </div>
        {showPass && (
          <div className="mx-auto mt-3 max-w-3xl space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <div className="grid gap-2 sm:grid-cols-3">
              <input type="password" className={field} placeholder="Senha atual" value={cur} onChange={(e) => setCur(e.target.value)} />
              <input type="password" className={field} placeholder="Nova senha" value={nw} onChange={(e) => setNw(e.target.value)} />
              <input type="password" className={field} placeholder="Repita a nova senha" value={nw2} onChange={(e) => setNw2(e.target.value)} />
            </div>
            {passMsg && <p className="text-sm text-red-300">{passMsg}</p>}
            <button
              className="rounded-full bg-orange-600 px-4 py-2 text-sm font-bold text-white"
              onClick={async () => {
                setPassMsg('');
                if (!(await verifyPassword(menu, cur))) return setPassMsg('Senha atual errada.');
                if (nw.length < 4) return setPassMsg('A nova senha precisa ter pelo menos 4 números ou letras.');
                if (nw !== nw2) return setPassMsg('As duas senhas novas não são iguais.');
                const salt = genSalt();
                const hash = await hashPassword(nw, salt);
                setMenu({ ...menu, adminSalt: salt, adminPassHash: hash });
                setCur(''); setNw(''); setNw2(''); setShowPass(false);
              }}
            >
              Salvar nova senha
            </button>
          </div>
        )}
        <nav className="mx-auto mt-4 flex max-w-3xl gap-2">
          {tabs.map(([k, label, Icon]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold ${tab === k ? 'bg-orange-600 text-white' : 'bg-white/5 text-stone-300'}`}>
              <Icon size={16} /> {label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-3xl space-y-6 px-5 py-6 pb-24">
        {tab === 'menu' && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-stone-400">Nome do restaurante
                <input className={field + ' mt-1'} value={menu.name} onChange={(e) => upd({ name: e.target.value })} />
              </label>
              <label className="text-sm text-stone-400">Frase de destaque
                <input className={field + ' mt-1'} value={menu.tagline} onChange={(e) => upd({ tagline: e.target.value })} />
              </label>
            </div>

            {menu.categories.map((c) => (
              <section key={c.id} className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="flex gap-2">
                  <input className={field + ' font-bold'} value={c.name} aria-label="Nome da categoria"
                    onChange={(e) => setCat(c.id, (x) => ({ ...x, name: e.target.value }))} />
                  <button aria-label="Excluir categoria" className="rounded-lg px-3 text-red-400 hover:bg-red-500/10"
                    onClick={() => confirm(`Excluir "${c.name}" e todos os pratos?`) && upd({ categories: menu.categories.filter((x) => x.id !== c.id) })}>
                    <Trash2 size={18} />
                  </button>
                </div>
                <ul className="mt-3 space-y-3">
                  {c.items.map((i) => (
                    <li key={i.id} className="grid gap-2 rounded-xl bg-black/30 p-3 sm:grid-cols-[1fr_120px_auto]">
                      <input className={field} placeholder="Nome do prato" value={i.name}
                        onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, name: e.target.value } : y)) }))} />
                      <input className={field} placeholder={c.labels ? c.labels[0] : 'Preço'} inputMode="decimal" value={i.price || ''}
                        onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, price: parseFloat(e.target.value.replace(',', '.')) || 0 } : y)) }))} />
                      {c.labels && (
                        <input className={field + ' sm:col-start-2'} placeholder={c.labels[1]} inputMode="decimal" value={i.price2 || ''}
                          onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, price2: parseFloat(e.target.value.replace(',', '.')) || undefined } : y)) }))} />
                      )}
                      <button aria-label="Excluir prato" className="justify-self-end rounded-lg px-3 text-red-400 hover:bg-red-500/10"
                        onClick={() => setCat(c.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== i.id) }))}>
                        <Trash2 size={18} />
                      </button>
                      <div className="grid grid-cols-2 gap-2 sm:col-span-3">
                        <input className={field} placeholder="Código (Ex: 201)" value={i.code || ''}
                          onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, code: e.target.value } : y)) }))} />
                        {c.labels && (
                          <input className={field} placeholder="Código 2º preço (Ex: 080)" value={i.code2 || ''}
                            onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, code2: e.target.value } : y)) }))} />
                        )}
                        <input className={field} placeholder="Tempo de preparo (min) — 0 = pronta na hora" inputMode="numeric" value={i.prepTime ?? ''}
                          onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, prepTime: e.target.value === '' ? undefined : Math.max(0, parseInt(e.target.value, 10) || 0) } : y)) }))} />
                      </div>
                      <textarea className={field + ' sm:col-span-3'} rows={2} placeholder="Descrição (é isso que será narrado)" value={i.desc}
                        onChange={(e) => setCat(c.id, (x) => ({ ...x, items: x.items.map((y) => (y.id === i.id ? { ...y, desc: e.target.value } : y)) }))} />
                    </li>
                  ))}
                </ul>
                <button className="mt-3 flex items-center gap-2 text-sm font-semibold text-orange-400"
                  onClick={() => setCat(c.id, (x) => ({ ...x, items: [...x.items, { id: uid(), name: '', desc: '', price: 0 }] }))}>
                  <Plus size={16} /> Adicionar prato
                </button>
              </section>
            ))}
            <button className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-orange-500/60 py-3 font-semibold text-orange-400"
              onClick={() => upd({ categories: [...menu.categories, { id: uid(), name: 'Nova categoria', items: [] }] })}>
              <Plus size={18} /> Adicionar categoria
            </button>
          </>
        )}

        {tab === 'cores' && (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {PRESETS.map((p) => (
                <button key={p.name} onClick={() => upd({ theme: p.theme })}
                  className="rounded-xl p-3 text-left" style={{ background: p.theme.bg, color: p.theme.text, border: `2px solid ${p.theme.accent}` }}>
                  <span className="font-display text-2xl">{p.name}</span>
                  <span className="mt-2 block h-2 rounded" style={{ background: p.theme.accent }} />
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {COLOR_LABELS.map(([k, label]) => (
                <label key={k} className="text-sm text-stone-400">{label}
                  <input type="color" value={menu.theme[k]} className="mt-1 block h-12 w-full cursor-pointer rounded-lg border border-white/15 bg-transparent"
                    onChange={(e) => upd({ theme: { ...menu.theme, [k]: e.target.value } })} />
                </label>
              ))}
            </div>
            <p className="text-sm text-stone-400">Dica: abra "Ver como cliente" para conferir o resultado.</p>
          </>
        )}

        {tab === 'qr' && <QrTab menu={menu} />}
      </main>
    </div>
  );
}

function QrTab({ menu }: { menu: Menu }) {
  const [base, setBase] = useState(() => loadBase() || window.location.origin + window.location.pathname);
  const [url, setUrl] = useState('');
  const [img, setImg] = useState('');
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    const root = base.replace(/#.*$/, '');
    // Com Supabase, o QR Code é só o endereço do site + #/cliente: o app
    // abre direto na tela do cliente e carrega o menu da nuvem sozinho.
    const link = root + '#/cliente';
    if (supabaseConfigured) {
      (async () => {
        try {
          const data = await QRCode.toDataURL(link, { width: 900, margin: 2, errorCorrectionLevel: 'L' });
          if (alive) { setUrl(link); setImg(data); setErr(''); }
        } catch {
          if (alive) { setUrl(link); setImg(''); setErr('Não foi possível gerar o QR Code.'); }
        }
      })();
      return () => { alive = false; };
    }
    (async () => {
      const code = await encodeMenu(menu);
      // QR leve: se o cardápio for grande, usa o link curto (cardápio gravado no app)
      const link2 = code.length > 700 ? root + '#/c/padrao' : root + '#/c/' + code;
      try {
        const data = await QRCode.toDataURL(link2, { width: 900, margin: 2, errorCorrectionLevel: 'L' });
        if (alive) { setUrl(link2); setImg(data); setErr(''); }
      } catch {
        if (alive) { setUrl(link2); setImg(''); setErr('O cardápio ficou grande demais para caber em um QR Code. Reduza descrições ou use um banco de dados (ex.: Supabase).'); }
      }
    })();
    return () => { alive = false; };
  }, [menu, base]);

  const download = () => {
    const a = document.createElement('a');
    a.href = img; a.download = `qrcode-${menu.name.toLowerCase().replace(/\s+/g, '-')}.png`; a.click();
  };
  const copy = async () => { await navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); };

  return (
    <div className="space-y-5">
      <label className="block text-sm text-stone-400">Endereço do site publicado
        <input className={field + ' mt-1'} value={base} onChange={(e) => { setBase(e.target.value); saveBase(e.target.value); }} />
        <span className="mt-1 block text-xs">Publique o app (botão Deploy do Bolt) e cole aqui o endereço final antes de imprimir o QR Code.</span>
      </label>
      {err && <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{err}</p>}
      {img && (
        <div className="flex flex-col items-center gap-4 rounded-2xl bg-white p-6 print:p-0" id="qr-print">
          <p className="font-display text-4xl tracking-wide text-black">QR Code Restaurante</p>
          <hr className="w-full border-black/30" />
          <img src={img} alt="QR Code do cardápio" className="w-full max-w-xs" />
          <p className="font-display text-4xl tracking-wide text-black">QR Code Cliente</p>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button disabled={!img} onClick={download} className="flex items-center gap-2 rounded-lg bg-orange-600 px-4 py-2.5 font-semibold disabled:opacity-40"><Download size={16} /> Baixar PNG</button>
        <button disabled={!img} onClick={() => window.print()} className="flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2.5 font-semibold disabled:opacity-40"><Printer size={16} /> Imprimir</button>
        <button onClick={copy} className="flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2.5 font-semibold">{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copiado' : 'Copiar link'}</button>
      </div>
      <p className="text-xs text-stone-500">
        {supabaseConfigured
          ? 'O cardápio fica salvo na nuvem (Supabase). Alterou algo? O cliente já vê atualizado — não precisa baixar o QR Code de novo.'
          : 'O cardápio vai dentro do próprio link, então o cliente vê exatamente o que está salvo aqui. Alterou algo? Baixe o QR Code de novo.'}
      </p>
      <style>{`@media print { body * { visibility: hidden } #qr-print, #qr-print * { visibility: visible } #qr-print { position: fixed; inset: 0; margin: auto; height: fit-content } }`}</style>
    </div>
  );
}

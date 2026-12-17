import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Conexão com o Supabase (onde o cardápio fica salvo na nuvem).
 *
 * As chaves vêm das variáveis de ambiente (Cloudflare Pages -> Settings ->
 * Environment variables). Sem elas, o app funciona só no aparelho
 * (Modo local) — nada quebra.
 *
 * NUNCA coloque a chave aqui no código nem suba um `.env` no GitHub.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** true só quando as duas variáveis existem. */
export const supabaseConfigured = Boolean(url && anonKey);

/** Cliente do Supabase, ou null quando não configurado (Modo local). */
export const supabase: SupabaseClient | null = supabaseConfigured
  ? createClient(url as string, anonKey as string)
  : null;

import type { Menu } from './types';

// Senha do painel do dono: guardada como hash (SHA-256 com sal) dentro do
// próprio cardápio, então ela vale em qualquer aparelho (vai para a nuvem
// junto com o menu). A senha em si nunca é guardada. A sessão (já entrou)
// dura só até fechar a aba do navegador.

const SESSION_KEY = 'cardapio-admin';

export function hasAdminPassword(menu: Menu): boolean {
  return Boolean(menu.adminPassHash && menu.adminSalt);
}

export function genSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  return sha256Hex(`${salt}:${password}`);
}

export async function verifyPassword(menu: Menu, password: string): Promise<boolean> {
  if (!menu.adminPassHash || !menu.adminSalt) return false;
  const hash = await hashPassword(password, menu.adminSalt);
  return hash === menu.adminPassHash;
}

export function isAdminSession(): boolean {
  try {
    return sessionStorage.getItem(SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAdminSession() {
  try {
    sessionStorage.setItem(SESSION_KEY, '1');
  } catch {
    /* sem sessionStorage: pede a senha de novo na próxima abertura */
  }
}

export function clearAdminSession() {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    /* nada */
  }
}

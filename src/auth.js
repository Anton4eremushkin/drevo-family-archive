import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { validationError } from './errors.js';

export const SESSION_COOKIE = 'drevo_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, salt, expectedHex) {
  try {
    const actual = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(expectedHex, 'hex');
    return expected.length === actual.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const index = part.indexOf('=');
    if (index === -1) return [part, ''];
    try { return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))]; }
    catch { return [part.slice(0, index), '']; }
  }));
}

export function sessionCookie(token, { secure = false } = {}) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie({ secure = false } = {}) {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

export function validateCredentials(input, { signup = false } = {}) {
  if (!input || typeof input !== 'object') throw validationError('Ожидаются данные учетной записи');
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const displayName = typeof input.display_name === 'string' ? input.display_name.trim() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw validationError('Введите корректный email', { field: 'email' });
  if (password.length < 8 || password.length > 128) throw validationError('Пароль должен содержать от 8 до 128 символов', { field: 'password' });
  if (signup && (displayName.length < 2 || displayName.length > 80)) throw validationError('Имя должно содержать от 2 до 80 символов', { field: 'display_name' });
  return { email, password, display_name: displayName };
}

export class SessionCache {
  constructor(ttlMs = 60_000) { this.ttlMs = ttlMs; this.items = new Map(); }
  get(tokenHash) {
    const item = this.items.get(tokenHash);
    if (!item || item.cachedUntil < Date.now() || item.session.expires_at <= new Date().toISOString()) {
      this.items.delete(tokenHash); return null;
    }
    return item.session;
  }
  set(tokenHash, session) {
    if (this.items.size >= 5000) this.items.delete(this.items.keys().next().value);
    this.items.set(tokenHash, { session, cachedUntil: Date.now() + this.ttlMs });
  }
  delete(tokenHash) { this.items.delete(tokenHash); }
  clear() { this.items.clear(); }
}

import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

// Contraseñas con scrypt (incluido en Node, sin dependencias nuevas).
// Formato guardado: scrypt$N$r$p$salt(base64)$hash(base64)
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;

const scrypt = (password: string, salt: Buffer, n: number, r: number, p: number, keylen: number) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(password, salt, keylen, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)))
  );

export const MIN_PASSWORD_LENGTH = 10;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, N, R, P, KEYLEN);
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored || typeof password !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  if (expected.length === 0) return false;
  const key = await scrypt(password, Buffer.from(saltB64, 'base64'), Number(n), Number(r), Number(p), expected.length);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Hash fijo para gastar el mismo tiempo cuando el usuario no existe
// (así no se puede averiguar qué usuarios existen midiendo la demora).
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  if (!dummyHash) dummyHash = hashPassword(randomBytes(12).toString('hex'));
  await verifyPassword(String(password || ''), await dummyHash);
}

/** Devuelve el motivo si la contraseña no sirve, o null si está bien. */
export function passwordProblem(password: unknown, username?: string): string | null {
  if (typeof password !== 'string' || !password) return 'Ingresá una contraseña.';
  if (password.length < MIN_PASSWORD_LENGTH) return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (password.length > 200) return 'La contraseña es demasiado larga.';
  if (username && password.toLowerCase().includes(username.toLowerCase())) {
    return 'La contraseña no puede contener el nombre de usuario.';
  }
  if (/^(.)\1+$/.test(password)) return 'La contraseña no puede ser un mismo carácter repetido.';
  return null;
}

/** Contraseña temporal legible (sin caracteres confusos), 14 caracteres. */
export function generateTemporaryPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(14);
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

/** Usuario: minúsculas, números y . _ @ - (de 3 a 64). Sirve también un mail. */
export const USERNAME_RE = /^[a-z0-9][a-z0-9._@-]{2,63}$/;

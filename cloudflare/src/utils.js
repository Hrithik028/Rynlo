import { createHash, randomBytes } from 'node:crypto';
export class Problem extends Error {
  constructor(message, code = 400) { super(message); this.name = 'Problem'; this.code = code; }
}
export function require(condition, message, code = 400) { if (!condition) throw new Problem(message, code); }
export function digest(value) { return createHash('sha256').update(String(value)).digest('hex'); }
export function uid() { return randomBytes(12).toString('hex'); }
export function token(bytes = 40) { return randomBytes(bytes).toString('base64url'); }
export function now() { return Date.now() / 1000; }

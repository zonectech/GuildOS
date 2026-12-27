import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import type { AuthTokenPayload, AuthTokenPurpose } from '../types';

// Pin the signing algorithm on both sides so a forged token can't ask to be verified
// with a different (or "none") algorithm.
const JWT_ALGORITHM = 'HS256' as const;

export function createToken(payload: Omit<AuthTokenPayload, 'exp'>, ttlMs: number) {
  return jwt.sign({ ...payload }, config.jwtSecret, {
    algorithm: JWT_ALGORITHM,
    expiresIn: Math.max(1, Math.floor(ttlMs / 1000)),
  });
}

export function verifyToken(token: string) {
  try {
    return jwt.verify(token, config.jwtSecret, { algorithms: [JWT_ALGORITHM] }) as AuthTokenPayload;
  } catch {
    return null;
  }
}

export function createRandomToken() {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function isTokenPurpose(value: string, purpose: AuthTokenPurpose): boolean {
  return value === purpose;
}

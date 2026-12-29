import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../shared/types.ts';

export const SESSION_COOKIE_NAME = 'oj_session';

const globalKey = '__oneJunubiSessionSecret' as const;

function getSessionSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv && fromEnv.length >= 16) {
    return fromEnv;
  }
  const g = globalThis as unknown as Record<string, string | undefined>;
  if (!g[globalKey]) {
    g[globalKey] = crypto.randomBytes(32).toString('hex');
  }
  return g[globalKey]!;
}

export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function generateRecoveryCode(): string {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `OJ-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export function generateOtpCode(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

export function hashOtpCode(code: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code.trim()}`).digest('hex');
}

export function verifyOtpCodeHash(code: string, salt: string, expectedHash: string): boolean {
  if (!code || !salt || !expectedHash) return false;
  const candidate = Buffer.from(hashOtpCode(code, salt), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export interface SessionClaims {
  uid: string;
  role: UserRole;
  sid: string;
  exp: number;
}

export function signSessionToken(
  uid: string,
  role: UserRole,
  ttlSeconds = 60 * 60 * 24 * 14,
  sid = crypto.randomUUID(),
): string {
  const claims: SessionClaims = {
    uid,
    role,
    sid,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string): SessionClaims | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as SessionClaims;
    if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 14,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export interface AuthedRequest extends Request {
  authUser?: {
    uid: string;
    role: UserRole;
    sid?: string;
    authSource: 'bearer' | 'cookie';
  };
}

export function extractRequestToken(req: Request): { token: string; source: 'bearer' | 'cookie' } | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookieToken = (req.cookies?.[SESSION_COOKIE_NAME] as string | undefined) ?? '';
  if (cookieToken) return { token: cookieToken, source: 'cookie' };
  return null;
}

function getAllowedHosts(req: Request): Set<string> {
  const allowedHosts = new Set<string>();
  const appUrl = (process.env.APP_URL || '').replace(/\/+$/, '');
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowedHosts.add(new URL(appUrl).host);
    } catch {
      // ignore malformed APP_URL
    }
  }
  const forwardedHost = req.headers['x-forwarded-host'] as string | undefined;
  if (forwardedHost) {
    forwardedHost.split(',').forEach((h) => {
      const trimmed = h.trim();
      if (trimmed) allowedHosts.add(trimmed);
    });
  }
  if (req.headers.host) allowedHosts.add(req.headers.host);
  allowedHosts.add('localhost:3000');
  allowedHosts.add('127.0.0.1:3000');
  return allowedHosts;
}

export function verifyCsrfOnCookieMutation(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const authReq = req as AuthedRequest;
  if (authReq.authUser?.authSource === 'bearer') {
    next();
    return;
  }
  const allowedHosts = getAllowedHosts(req);
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const customHeader = req.headers['x-requested-with'];

  if (origin) {
    try {
      if (allowedHosts.has(new URL(origin).host)) {
        next();
        return;
      }
    } catch {
      // reject invalid Origin below
    }
    res.status(403).json({ error: 'Cross-origin request rejected.' });
    return;
  }

  if (referer) {
    try {
      if (allowedHosts.has(new URL(referer).host)) {
        next();
        return;
      }
    } catch {
      // fall through
    }
    res.status(403).json({ error: 'Cross-origin referer rejected.' });
    return;
  }

  // Require X-Requested-With on cookie-authenticated mutations when Origin & Referer are absent
  if (authReq.authUser?.authSource === 'cookie') {
    if (customHeader === 'XMLHttpRequest' || customHeader === 'one-junubi-app') {
      next();
      return;
    }
    res.status(403).json({ error: 'Missing same-origin verification header for cookie mutation.' });
    return;
  }

  next();
}


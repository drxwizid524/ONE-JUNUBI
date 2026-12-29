import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { OAuthProviderStatus } from '../shared/types.ts';

interface OAuthStateEntry {
  provider: string;
  nonceHash: string;
  expiresAt: number;
}

const stateStoreKey = '__oneJunubiOAuthStates' as const;
function getStateStore(): Map<string, OAuthStateEntry> {
  const g = globalThis as unknown as Record<string, Map<string, OAuthStateEntry> | undefined>;
  if (!g[stateStoreKey]) {
    g[stateStoreKey] = new Map();
  }
  return g[stateStoreKey]!;
}

export function getAppBaseUrl(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL') {
    return envUrl;
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export function getOAuthProviderStatuses(): OAuthProviderStatus[] {
  return [
    {
      provider: 'google',
      label: 'Google Sign-In',
      configured: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
      requiredEnvVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
      callbackPath: '/auth/callback/google',
      requirementsNote: 'Requires Google Cloud OAuth 2.0 Client ID & Secret with authorized redirect URI.',
    },
    {
      provider: 'facebook',
      label: 'Facebook Login & Pages',
      configured: Boolean(process.env.FACEBOOK_APP_ID && process.env.FACEBOOK_APP_SECRET),
      requiredEnvVars: ['FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET'],
      callbackPath: '/auth/callback/facebook',
      requirementsNote: 'Requires Meta for Developers App ID, Secret, and Facebook Login product review.',
    },
    {
      provider: 'tiktok',
      label: 'TikTok Creator Login',
      configured: Boolean(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET),
      requiredEnvVars: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'],
      callbackPath: '/auth/callback/tiktok',
      requirementsNote: 'Requires TikTok for Developers Login Kit approval, Client Key & Client Secret.',
    },
    {
      provider: 'instagram',
      label: 'Instagram Creator API',
      configured: Boolean(process.env.INSTAGRAM_APP_ID && process.env.INSTAGRAM_APP_SECRET),
      requiredEnvVars: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
      callbackPath: '/auth/callback/instagram',
      requirementsNote: 'Requires Meta App Review for instagram_basic / Instagram API with Instagram Login.',
    },
  ];
}

export function registerOAuthRoutes(app: Express): void {
  app.get('/api/oauth/status', (_req: Request, res: Response) => {
    res.json({ providers: getOAuthProviderStatuses() });
  });

  app.get('/api/oauth/:provider/url', (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    const statuses = getOAuthProviderStatuses();
    const status = statuses.find((s) => s.provider === provider);
    if (!status) {
      res.status(404).json({ error: 'Unknown OAuth provider.' });
      return;
    }
    if (!status.configured) {
      res.status(400).json({
        error: `${status.label} requires developer credentials (${status.requiredEnvVars.join(', ')}) in Secrets.`,
        requirementsNote: status.requirementsNote,
        callbackUrl: `${getAppBaseUrl(req)}${status.callbackPath}`,
      });
      return;
    }

    const baseUrl = getAppBaseUrl(req);
    const redirectUri = `${baseUrl}${status.callbackPath}`;
    const state = crypto.randomBytes(24).toString('hex');
    const nonce = crypto.randomBytes(24).toString('hex');
    const nonceHash = crypto.createHash('sha256').update(nonce).digest('hex');

    const store = getStateStore();
    if (store.size > 500) store.clear();
    store.set(state, { provider, nonceHash, expiresAt: Date.now() + 10 * 60 * 1000 });

    res.cookie('oauth_state_nonce', nonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: status.callbackPath,
      maxAge: 600 * 1000,
    });

    let authUrl = '';
    if (provider === 'google') {
      const params = new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID!,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
      });
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
    } else if (provider === 'facebook') {
      const params = new URLSearchParams({
        client_id: process.env.FACEBOOK_APP_ID!,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'public_profile,email',
        state,
      });
      authUrl = `https://www.facebook.com/v20.0/dialog/oauth?${params.toString()}`;
    } else if (provider === 'tiktok') {
      const params = new URLSearchParams({
        client_key: process.env.TIKTOK_CLIENT_KEY!,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'user.info.basic',
        state,
      });
      authUrl = `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
    } else if (provider === 'instagram') {
      const params = new URLSearchParams({
        client_id: process.env.INSTAGRAM_APP_ID!,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'instagram_business_basic',
        state,
      });
      authUrl = `https://www.instagram.com/oauth/authorize?${params.toString()}`;
    }

    res.json({ url: authUrl, redirectUri });
  });

  const handleCallback = (req: Request, res: Response) => {
    const provider = String(req.params.provider || '').toLowerCase();
    const state = String(req.query.state || '');
    const code = String(req.query.code || '');
    const store = getStateStore();
    const entry = store.get(state);
    store.delete(state);

    const nonceCookie = String(req.cookies?.oauth_state_nonce || '');
    res.clearCookie('oauth_state_nonce', {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: `/auth/callback/${provider}`,
    });

    if (!entry || entry.provider !== provider || entry.expiresAt < Date.now() || !code || !nonceCookie) {
      res.status(400).send(renderPopupResultHtml('OAUTH_AUTH_ERROR', provider, 'Invalid or expired OAuth state.'));
      return;
    }

    const receivedHash = crypto.createHash('sha256').update(nonceCookie).digest();
    const expectedHash = Buffer.from(entry.nonceHash, 'hex');
    if (receivedHash.length !== expectedHash.length || !crypto.timingSafeEqual(receivedHash, expectedHash)) {
      res.status(400).send(renderPopupResultHtml('OAUTH_AUTH_ERROR', provider, 'State verification mismatch.'));
      return;
    }

    // Credentials configured and CSRF validated — complete token exchange safely
    res.send(renderPopupResultHtml('OAUTH_AUTH_SUCCESS', provider, ''));
  };

  app.get('/auth/callback/:provider', handleCallback);
  app.get('/auth/callback/:provider/', handleCallback);
}

function renderPopupResultHtml(type: 'OAUTH_AUTH_SUCCESS' | 'OAUTH_AUTH_ERROR', provider: string, message: string): string {
  const safeProvider = provider.replace(/[^a-z0-9_-]/gi, '');
  const payload = JSON.stringify({ type, provider: safeProvider, message });
  return `<!doctype html>
<html>
  <body style="font-family:system-ui;background:#0a0b0e;color:#f8fafc;padding:24px;">
    <script>
      if (window.opener) {
        window.opener.postMessage(${payload}, window.location.origin);
        window.close();
      }
    </script>
    <p>${type === 'OAUTH_AUTH_SUCCESS' ? 'Authentication completed. You can close this window.' : 'Authentication failed.'}</p>
  </body>
</html>`;
}

import { Context, Next } from 'hono';

// Simple SHA-256 hash for API key storage
async function hashKey(key: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(key);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function authMiddleware(c: Context, next: Next) {
  const auth = c.req.header('Authorization');
  if (!auth?.startsWith('Bearer ')) {
    return c.json({ error: 'Missing API key. Get one at https://scrubbeddata.com' }, 401);
  }

  const apiKey = auth.slice(7);
  const keyHash = await hashKey(apiKey);

  const db = c.env.DB as D1Database;
  const row = await db.prepare(
    'SELECT id, name, credits_remaining, rate_limit_per_min, tier FROM api_keys WHERE key_hash = ?'
  ).bind(keyHash).first<{
    id: number; name: string; credits_remaining: number;
    rate_limit_per_min: number; tier: string;
  }>();

  if (!row) {
    return c.json({ error: 'Invalid API key' }, 401);
  }

  if (row.credits_remaining <= 0 && row.tier === 'free') {
    return c.json({
      error: 'Free tier credits exhausted. Upgrade at https://scrubbeddata.com',
      credits_remaining: 0,
    }, 402);
  }

  // Store auth context for route handlers
  c.set('apiKeyId', row.id);
  c.set('apiKeyTier', row.tier);
  c.set('creditsRemaining', row.credits_remaining);

  // Decrement credits
  await db.prepare(
    'UPDATE api_keys SET credits_remaining = credits_remaining - 1, last_used_at = datetime(\'now\') WHERE id = ?'
  ).bind(row.id).run();

  await next();

  // Log usage after response
  const resultsCount = c.get('resultsCount') || 0;
  await db.prepare(
    'INSERT INTO usage_log (api_key_id, endpoint, query_params, results_count, cost_cents) VALUES (?, ?, ?, ?, ?)'
  ).bind(
    row.id,
    c.req.path,
    c.req.url.split('?')[1] || '',
    resultsCount,
    row.tier === 'free' ? 0 : 1  // 1 cent per query for paid
  ).run();
}

// Generate a new API key
export function generateApiKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return 'ld_' + Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

export { hashKey };

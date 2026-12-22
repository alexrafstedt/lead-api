import { Hono } from 'hono';
import { generateApiKey, hashKey } from '../lib/auth';

type Bindings = { DB: D1Database };

export const keyRoutes = new Hono<{ Bindings: Bindings }>();

// Self-service API key generation
keyRoutes.post('/register', async (c) => {
  const body = await c.req.json<{ name: string; email: string }>();

  if (!body.name || !body.email) {
    return c.json({ error: 'name and email required' }, 400);
  }

  // Check if email already has a key
  const existing = await c.env.DB.prepare(
    'SELECT id FROM api_keys WHERE email = ?'
  ).bind(body.email).first();

  if (existing) {
    return c.json({ error: 'Email already registered. Contact support for key recovery.' }, 409);
  }

  const apiKey = generateApiKey();
  const keyHash = await hashKey(apiKey);

  await c.env.DB.prepare(
    'INSERT INTO api_keys (key_hash, name, email, credits_remaining, tier) VALUES (?, ?, ?, 1000, \'free\')'
  ).bind(keyHash, body.name, body.email).run();

  return c.json({
    api_key: apiKey,
    tier: 'free',
    credits: 1000,
    note: 'Save this key — it cannot be recovered. Free tier includes 1000 queries. Upgrade at https://scrubbeddata.com',
    usage: {
      header: 'Authorization: Bearer ' + apiKey,
      example: `curl -H "Authorization: Bearer ${apiKey}" "https://data-api.square-river-a91d.workers.dev/api/leads/search?industry=contractors&category=roofing&state=TX"`,
    },
  });
});

// Check key status
keyRoutes.get('/status', async (c) => {
  const auth = c.req.header('Authorization');
  if (!auth?.startsWith('Bearer ')) {
    return c.json({ error: 'Provide API key as Bearer token' }, 401);
  }

  const keyHash = await hashKey(auth.slice(7));
  const row = await c.env.DB.prepare(
    'SELECT name, email, credits_remaining, tier, created_at, last_used_at FROM api_keys WHERE key_hash = ?'
  ).bind(keyHash).first();

  if (!row) return c.json({ error: 'Invalid API key' }, 401);

  return c.json(row);
});

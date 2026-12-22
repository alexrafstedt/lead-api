import { Hono } from 'hono';
import { generateApiKey, hashKey } from '../lib/auth';
import { createCheckoutSession } from '../lib/commas';

type Bindings = {
  DB: D1Database;
  COMMAS_API_KEY: string;
  COMMAS_API_URL: string;
  COMMAS_WEBHOOK_SECRET: string;
};

export const keyRoutes = new Hono<{ Bindings: Bindings }>();

// Credit tiers for API access
const CREDIT_TIERS = [
  { id: 'starter', queries: 5_000, cents: 2500, label: '5,000 queries — $25' },
  { id: 'growth', queries: 25_000, cents: 10000, label: '25,000 queries — $100' },
  { id: 'pro', queries: 100_000, cents: 30000, label: '100,000 queries — $300' },
  { id: 'enterprise', queries: 500_000, cents: 100000, label: '500,000 queries — $1,000' },
];

// Self-service API key registration (free tier)
keyRoutes.post('/register', async (c) => {
  const body = await c.req.json<{ name: string; email: string }>();

  if (!body.name || !body.email) {
    return c.json({ error: 'name and email required' }, 400);
  }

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
    upgrade: '/keys/tiers',
    note: 'Save this key — it cannot be recovered. Free tier: 1000 queries.',
    usage: {
      header: 'Authorization: Bearer ' + apiKey,
      example: `curl -H "Authorization: Bearer ${apiKey}" "https://data-api.square-river-a91d.workers.dev/api/leads/search?industry=contractors&category=roofing&state=TX"`,
    },
  });
});

// List credit tiers
keyRoutes.get('/tiers', (c) => {
  return c.json({ tiers: CREDIT_TIERS });
});

// Purchase credits via Commas
keyRoutes.post('/upgrade', async (c) => {
  const auth = c.req.header('Authorization');
  if (!auth?.startsWith('Bearer ')) {
    return c.json({ error: 'Provide your API key as Bearer token' }, 401);
  }

  const keyHash = await hashKey(auth.slice(7));
  const apiKeyRow = await c.env.DB.prepare(
    'SELECT id, email FROM api_keys WHERE key_hash = ?'
  ).bind(keyHash).first<{ id: number; email: string }>();

  if (!apiKeyRow) return c.json({ error: 'Invalid API key' }, 401);

  const { tier_id } = await c.req.json<{ tier_id: string }>();
  const tier = CREDIT_TIERS.find(t => t.id === tier_id);
  if (!tier) {
    return c.json({ error: 'Invalid tier_id. Use GET /keys/tiers to see options.' }, 400);
  }

  const baseUrl = 'https://data-api.square-river-a91d.workers.dev';

  const session = await createCheckoutSession(
    c.env.COMMAS_API_KEY,
    c.env.COMMAS_API_URL,
    {
      title: `LeadAPI — ${tier.label}`,
      amountCents: tier.cents,
      successUrl: `${baseUrl}/keys/status`,
      webhookUrl: `${baseUrl}/webhooks/commas`,
      metadata: {
        api_key_id: String(apiKeyRow.id),
        queries: String(tier.queries),
        tier_id: tier.id,
      },
    }
  );

  return c.json({
    payment_link: session.payment_link,
    tier: tier.label,
    queries: tier.queries,
    amount_usd: (tier.cents / 100).toFixed(2),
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

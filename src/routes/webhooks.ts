import { Context } from 'hono';

// Verify Commas webhook signature (HMAC-SHA256)
async function verifyWebhookSignature(rawBody: string, signature: string | null, secret: string): Promise<boolean> {
  if (!signature || !secret) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(rawBody));
  const expected = Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, '0')).join('');
  const provided = (signature || '').replace(/^sha256=/, '');
  if (expected.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0;
}

// Commas webhook — payment.succeeded
export async function handleCommasWebhook(c: Context) {
  const rawBody = await c.req.text();
  const body = JSON.parse(rawBody);

  // Verify signature
  const signature = c.req.header('x-commas-signature') || c.req.header('x-webhook-signature');
  if (!c.env.COMMAS_WEBHOOK_SECRET) {
    return c.json({ error: 'Webhook not configured' }, 500);
  }
  const valid = await verifyWebhookSignature(rawBody, signature, c.env.COMMAS_WEBHOOK_SECRET);
  if (!valid) {
    return c.json({ error: 'Invalid signature' }, 401);
  }

  const event = body.event ?? body.type;
  if (event !== 'payment.succeeded') {
    return c.json({ received: true });
  }

  const metadata = body.metadata ?? body.data?.metadata;
  if (!metadata?.api_key_id || !metadata?.queries) {
    return c.json({ error: 'Missing metadata' }, 400);
  }

  const db = c.env.DB as D1Database;
  const apiKeyId = parseInt(metadata.api_key_id);
  const queries = parseInt(metadata.queries);

  // Add credits and upgrade to pro tier
  await db.prepare(
    'UPDATE api_keys SET credits_remaining = credits_remaining + ?, tier = \'pro\' WHERE id = ?'
  ).bind(queries, apiKeyId).run();

  // Log the purchase
  await db.prepare(
    'INSERT INTO usage_log (api_key_id, endpoint, query_params, results_count, cost_cents) VALUES (?, ?, ?, ?, ?)'
  ).bind(apiKeyId, 'purchase', `tier=${metadata.tier_id}`, queries, 0).run();

  return c.json({ received: true, credits_added: queries });
}

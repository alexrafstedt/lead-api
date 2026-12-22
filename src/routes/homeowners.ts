import { Hono } from 'hono';
import {
  getEstimate, placeOrder, getOrderStatus, downloadOrder,
  getZipsForState, HOMEOWNER_PRICE_CENTS_PER_RECORD, MIN_ORDER_RECORDS, MAX_ORDER_RECORDS,
  type PhantomFilters
} from '../lib/phantom';

type Bindings = {
  DB: D1Database;
  PHANTOM_DATA_API_KEY: string;
};

export const homeownerRoutes = new Hono<{ Bindings: Bindings }>();

// Get estimate — how many records available + cost
homeownerRoutes.post('/estimate', async (c) => {
  const body = await c.req.json<{
    states: string[];
    quantity?: number;
    filters?: PhantomFilters;
  }>();

  if (!body.states || body.states.length === 0) {
    return c.json({ error: 'states[] required (e.g. ["FL","TX"])' }, 400);
  }

  const quantity = Math.min(Math.max(body.quantity || 1000, MIN_ORDER_RECORDS), MAX_ORDER_RECORDS);
  const zips = body.states.flatMap(s => getZipsForState(s)).slice(0, 100);

  if (zips.length === 0) {
    return c.json({ error: 'No valid US states provided' }, 400);
  }

  const estimate = await getEstimate(c.env.PHANTOM_DATA_API_KEY, zips, quantity, body.filters);
  const ourPriceCents = estimate.estimated_records * HOMEOWNER_PRICE_CENTS_PER_RECORD;

  return c.json({
    available_records: estimate.available,
    estimated_records: estimate.estimated_records,
    price_per_record_usd: (HOMEOWNER_PRICE_CENTS_PER_RECORD / 100).toFixed(2),
    total_price_usd: (ourPriceCents / 100).toFixed(2),
    total_price_cents: ourPriceCents,
    states: body.states,
    filters: body.filters || null,
    note: 'Call POST /api/homeowners/order to place this order. Skip-traced mobile numbers + email included.',
  });
});

// Place order — charges credits, starts async Phantom order
homeownerRoutes.post('/order', async (c) => {
  const body = await c.req.json<{
    states: string[];
    quantity?: number;
    filters?: PhantomFilters;
  }>();

  if (!body.states || body.states.length === 0) {
    return c.json({ error: 'states[] required' }, 400);
  }

  const quantity = Math.min(Math.max(body.quantity || 1000, MIN_ORDER_RECORDS), MAX_ORDER_RECORDS);
  const zips = body.states.flatMap(s => getZipsForState(s)).slice(0, 100);
  if (zips.length === 0) return c.json({ error: 'No valid states' }, 400);

  // Check credits
  const apiKeyId = c.get('apiKeyId') as number;
  const keyRow = await c.env.DB.prepare(
    'SELECT credits_remaining FROM api_keys WHERE id = ?'
  ).bind(apiKeyId).first<{ credits_remaining: number }>();

  const costCredits = quantity * HOMEOWNER_PRICE_CENTS_PER_RECORD; // 1 credit = 1 cent
  if (!keyRow || keyRow.credits_remaining < costCredits) {
    return c.json({
      error: 'Insufficient credits',
      required_credits: costCredits,
      your_credits: keyRow?.credits_remaining || 0,
      upgrade: '/keys/tiers',
    }, 402);
  }

  // Place Phantom order
  const orderId = crypto.randomUUID().slice(0, 8);
  const phantomOrder = await placeOrder(
    c.env.PHANTOM_DATA_API_KEY, zips, quantity, `LA-${orderId}`, body.filters
  );

  // Deduct credits
  await c.env.DB.prepare(
    'UPDATE api_keys SET credits_remaining = credits_remaining - ? WHERE id = ?'
  ).bind(costCredits, apiKeyId).run();

  // Store order
  await c.env.DB.prepare(`
    INSERT INTO usage_log (api_key_id, endpoint, query_params, results_count, cost_cents)
    VALUES (?, ?, ?, ?, ?)
  `).bind(apiKeyId, 'homeowner_order', JSON.stringify({
    states: body.states,
    quantity,
    phantom_uuid: phantomOrder.uuid,
    filters: body.filters,
  }), quantity, costCredits).run();

  return c.json({
    order_id: orderId,
    phantom_uuid: phantomOrder.uuid,
    status: phantomOrder.status || 'processing',
    records_requested: quantity,
    credits_charged: costCredits,
    states: body.states,
    check_status: `/api/homeowners/order/${phantomOrder.uuid}`,
    note: 'Order is processing. Poll the check_status URL until status is "completed", then download.',
  });
});

// Check order status
homeownerRoutes.get('/order/:uuid', async (c) => {
  const uuid = c.req.param('uuid');
  const status = await getOrderStatus(c.env.PHANTOM_DATA_API_KEY, uuid);

  const response: any = {
    uuid,
    status: status.status,
    progress_pct: status.progress_pct,
    progress_detail: status.progress_detail,
  };

  if (status.status === 'completed') {
    response.records_delivered = status.records_delivered;
    response.download = `/api/homeowners/order/${uuid}/download`;
  }

  return c.json(response);
});

// Download completed order as CSV
homeownerRoutes.get('/order/:uuid/download', async (c) => {
  const uuid = c.req.param('uuid');

  // Verify completed
  const status = await getOrderStatus(c.env.PHANTOM_DATA_API_KEY, uuid);
  if (status.status !== 'completed') {
    return c.json({ error: 'Order not ready', status: status.status }, 400);
  }

  const csv = await downloadOrder(c.env.PHANTOM_DATA_API_KEY, uuid);

  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="homeowners-${uuid}.csv"`,
    },
  });
});

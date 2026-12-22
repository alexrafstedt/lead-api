import { Hono } from 'hono';

type Bindings = { DB: D1Database };

export const leadRoutes = new Hono<{ Bindings: Bindings }>();

// Search leads
leadRoutes.get('/search', async (c) => {
  const db = c.env.DB;
  const tier = c.get('apiKeyTier') as string;

  const industry = c.req.query('industry');
  const category = c.req.query('category');
  const state = c.req.query('state');
  const city = c.req.query('city');
  const country = c.req.query('country') || 'US';
  const hasPhone = c.req.query('has_phone');
  const hasEmail = c.req.query('has_email');
  const minRating = c.req.query('min_rating');
  const q = c.req.query('q'); // free-text search on name/business
  const page = parseInt(c.req.query('page') || '1');
  const maxLimit = tier === 'free' ? 10 : 100;
  const limit = Math.min(parseInt(c.req.query('limit') || '10'), maxLimit);
  const offset = (page - 1) * limit;

  const conditions: string[] = [];
  const params: any[] = [];

  if (industry) { conditions.push('industry = ?'); params.push(industry); }
  if (category) { conditions.push('category LIKE ?'); params.push(`%${category}%`); }
  if (state) { conditions.push('state = ?'); params.push(state.toUpperCase()); }
  if (city) { conditions.push('city LIKE ?'); params.push(`%${city}%`); }
  if (country) { conditions.push('country = ?'); params.push(country); }
  if (hasPhone === 'true') { conditions.push('phone_digits IS NOT NULL AND phone_digits != \'\''); }
  if (hasEmail === 'true') { conditions.push('email IS NOT NULL AND email != \'\''); }
  if (minRating) { conditions.push('rating >= ?'); params.push(parseFloat(minRating)); }
  if (q) { conditions.push('(name LIKE ? OR business_name LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }

  if (conditions.length === 0) {
    return c.json({ error: 'At least one filter required (industry, category, state, city, q)' }, 400);
  }

  const where = conditions.join(' AND ');

  const countResult = await db.prepare(
    `SELECT COUNT(*) as total FROM leads WHERE ${where}`
  ).bind(...params).first<{ total: number }>();

  const results = await db.prepare(
    `SELECT name, phone, email, website, category, address, city, state, country, rating, reviews, source
     FROM leads WHERE ${where} LIMIT ? OFFSET ?`
  ).bind(...params, limit, offset).all();

  c.set('resultsCount', results.results?.length || 0);

  return c.json({
    total: countResult?.total || 0,
    page,
    limit,
    results: results.results || [],
  });
});

// Get stats
leadRoutes.get('/stats', async (c) => {
  const db = c.env.DB;

  const stats = await db.prepare(
    `SELECT industry, category, state, country, total, with_phone, with_email, avg_rating
     FROM lead_stats ORDER BY total DESC`
  ).all();

  const totals = await db.prepare(
    `SELECT COUNT(*) as total_leads, COUNT(DISTINCT industry) as industries,
     COUNT(DISTINCT category) as categories, COUNT(DISTINCT state) as states
     FROM leads`
  ).first();

  c.set('resultsCount', 1);

  return c.json({
    overview: totals,
    breakdown: stats.results || [],
  });
});

// List industries
leadRoutes.get('/industries', async (c) => {
  const db = c.env.DB;
  const results = await db.prepare(
    `SELECT industry, COUNT(*) as count FROM leads GROUP BY industry ORDER BY count DESC`
  ).all();

  c.set('resultsCount', 1);
  return c.json({ industries: results.results || [] });
});

// List categories within an industry
leadRoutes.get('/categories', async (c) => {
  const db = c.env.DB;
  const industry = c.req.query('industry');

  let query = 'SELECT category, COUNT(*) as count FROM leads';
  const params: any[] = [];
  if (industry) {
    query += ' WHERE industry = ?';
    params.push(industry);
  }
  query += ' GROUP BY category ORDER BY count DESC';

  const results = await db.prepare(query).bind(...params).all();

  c.set('resultsCount', 1);
  return c.json({ categories: results.results || [] });
});

// Lookup specific business
leadRoutes.get('/lookup', async (c) => {
  const db = c.env.DB;
  const name = c.req.query('name');
  const phone = c.req.query('phone');

  if (!name && !phone) {
    return c.json({ error: 'Provide name or phone parameter' }, 400);
  }

  let query = 'SELECT name, phone, email, website, category, address, city, state, country, rating, reviews FROM leads WHERE ';
  const params: any[] = [];

  if (phone) {
    const digits = phone.replace(/\D/g, '');
    query += 'phone_digits = ?';
    params.push(digits);
  } else {
    query += 'name LIKE ?';
    params.push(`%${name}%`);
  }
  query += ' LIMIT 10';

  const results = await db.prepare(query).bind(...params).all();
  c.set('resultsCount', results.results?.length || 0);

  return c.json({ results: results.results || [] });
});

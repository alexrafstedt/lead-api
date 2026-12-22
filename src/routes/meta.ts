import { Hono } from 'hono';

type Bindings = { DB: D1Database };

export const metaRoutes = new Hono<{ Bindings: Bindings }>();

// Public stats (no auth) — for AI agent discovery
metaRoutes.get('/stats', async (c) => {
  const db = c.env.DB;

  const totals = await db.prepare(
    `SELECT COUNT(*) as total_leads, COUNT(DISTINCT industry) as industries,
     COUNT(DISTINCT category) as categories, COUNT(DISTINCT state) as states
     FROM leads`
  ).first();

  const topIndustries = await db.prepare(
    `SELECT industry, COUNT(*) as count FROM leads GROUP BY industry ORDER BY count DESC LIMIT 10`
  ).all();

  return c.json({
    service: 'LeadAPI',
    description: 'Business lead data for AI agents',
    data: {
      total_leads: totals?.total_leads || 0,
      industries: totals?.industries || 0,
      categories: totals?.categories || 0,
      us_states: totals?.states || 0,
    },
    top_industries: topIndustries.results || [],
    pricing: {
      free: '1000 queries included',
      pro: '$0.01 per query (1 cent)',
      enterprise: 'Contact us',
    },
    get_api_key: 'https://scrubbeddata.com',
  });
});

// Robots.txt-style for AI agents
metaRoutes.get('/ai.json', (c) => {
  return c.json({
    name: 'LeadAPI',
    purpose: 'Provide business lead data to AI agents',
    capabilities: [
      'search_leads_by_industry',
      'search_leads_by_location',
      'search_leads_by_category',
      'lookup_business_by_name',
      'lookup_business_by_phone',
      'get_dataset_statistics',
    ],
    data_coverage: {
      countries: ['US', 'SE'],
      industries: ['contractors', 'realtors', 'home_services', 'swedish_businesses'],
      total_records: '1.4M+',
      updated: '2026-12',
    },
    access: {
      api_docs: '/llms.txt',
      mcp_config: '/.well-known/mcp.json',
      pricing: '/meta/stats',
    }
  });
});

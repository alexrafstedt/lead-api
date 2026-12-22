import { Hono } from 'hono';

type Bindings = {
  DB: D1Database;
  AI: Ai;
};

export const analyzeRoutes = new Hono<{ Bindings: Bindings }>();

// AI-powered lead analysis — premium feature (5 credits per query)
analyzeRoutes.post('/ask', async (c) => {
  const { question } = await c.req.json<{ question: string }>();

  if (!question || question.length < 5) {
    return c.json({ error: 'Provide a question (min 5 characters)' }, 400);
  }

  // Charge 5 credits for AI analysis
  const apiKeyId = c.get('apiKeyId') as number;
  const keyRow = await c.env.DB.prepare(
    'SELECT credits_remaining FROM api_keys WHERE id = ?'
  ).bind(apiKeyId).first<{ credits_remaining: number }>();

  if (!keyRow || keyRow.credits_remaining < 5) {
    return c.json({ error: 'AI analysis costs 5 credits per query. Upgrade at /keys/tiers', credits: keyRow?.credits_remaining || 0 }, 402);
  }

  // Build context: run relevant queries based on the question
  const db = c.env.DB;
  const context = await buildContext(db, question);

  // Call Workers AI
  const systemPrompt = `You are LeadAPI's AI analyst. You have access to a database of 2.4M+ US business leads across these industries: contractors (1M+), legal/attorneys (440k+), insurance agents (320k+), realtors (275k+), trucking (250k+), accountants (62k+), home services, homeowners, and small business.

Answer the user's question using ONLY the data provided below. Be specific with numbers and actionable insights. If the data doesn't cover their question, say so.

Format your response as concise, actionable insights. Use bullet points for lists.`;

  const response = await c.env.AI.run('@cf/meta/llama-3.1-70b-instruct', {
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `Data context:\n${context}\n\nQuestion: ${question}` },
    ],
    max_tokens: 1000,
  });

  // Deduct credits
  await db.prepare(
    'UPDATE api_keys SET credits_remaining = credits_remaining - 5 WHERE id = ?'
  ).bind(apiKeyId).run();

  // Log usage
  await db.prepare(
    'INSERT INTO usage_log (api_key_id, endpoint, query_params, results_count, cost_cents) VALUES (?, ?, ?, ?, ?)'
  ).bind(apiKeyId, 'ai_analyze', question.slice(0, 200), 1, 5).run();

  return c.json({
    question,
    answer: (response as any).response || '',
    credits_used: 5,
    credits_remaining: (keyRow.credits_remaining - 5),
  });
});

// Build data context from DB based on question keywords
async function buildContext(db: D1Database, question: string): Promise<string> {
  const q = question.toLowerCase();
  const parts: string[] = [];

  // Always include high-level stats
  const totals = await db.prepare(
    'SELECT industry, COUNT(*) as count FROM leads GROUP BY industry ORDER BY count DESC'
  ).all();
  parts.push('Industry breakdown: ' + (totals.results || []).map((r: any) => `${r.industry}: ${r.count.toLocaleString()}`).join(', '));

  // Detect industry focus
  const industryMap: Record<string, string> = {
    'contractor': 'contractors', 'roofing': 'contractors', 'plumbing': 'contractors', 'hvac': 'contractors', 'electrical': 'contractors',
    'attorney': 'legal', 'lawyer': 'legal', 'law': 'legal',
    'insurance': 'insurance', 'medicare': 'insurance',
    'realtor': 'realtors', 'real estate agent': 'realtors',
    'trucking': 'trucking', 'owner-operator': 'trucking', 'fleet': 'trucking',
    'accountant': 'accountants', 'cpa': 'accountants', 'tax': 'accountants',
    'homeowner': 'homeowners', 'property': 'homeowners',
    'pest': 'home_services',
  };

  let targetIndustry: string | null = null;
  for (const [keyword, industry] of Object.entries(industryMap)) {
    if (q.includes(keyword)) { targetIndustry = industry; break; }
  }

  // Detect state focus
  const stateMatch = q.match(/\b([A-Z]{2})\b/) || q.match(/\b(florida|texas|california|new york|georgia|ohio|illinois|north carolina|arizona|tennessee)\b/i);
  let targetState: string | null = null;
  if (stateMatch) {
    const stateNames: Record<string, string> = {
      florida: 'FL', texas: 'TX', california: 'CA', 'new york': 'NY',
      georgia: 'GA', ohio: 'OH', illinois: 'IL', 'north carolina': 'NC',
      arizona: 'AZ', tennessee: 'TN',
    };
    targetState = stateNames[stateMatch[1].toLowerCase()] || stateMatch[1].toUpperCase();
  }

  // Get relevant breakdowns
  if (targetIndustry) {
    const cats = await db.prepare(
      'SELECT category, COUNT(*) as count FROM leads WHERE industry = ? GROUP BY category ORDER BY count DESC LIMIT 15'
    ).bind(targetIndustry).all();
    parts.push(`\n${targetIndustry} categories: ` + (cats.results || []).map((r: any) => `${r.category}: ${r.count.toLocaleString()}`).join(', '));

    const states = await db.prepare(
      'SELECT state, COUNT(*) as count FROM leads WHERE industry = ? GROUP BY state ORDER BY count DESC LIMIT 15'
    ).bind(targetIndustry).all();
    parts.push(`${targetIndustry} top states: ` + (states.results || []).map((r: any) => `${r.state}: ${r.count.toLocaleString()}`).join(', '));
  }

  if (targetState) {
    const industries = await db.prepare(
      'SELECT industry, COUNT(*) as count FROM leads WHERE state = ? GROUP BY industry ORDER BY count DESC'
    ).bind(targetState).all();
    parts.push(`\n${targetState} industries: ` + (industries.results || []).map((r: any) => `${r.industry}: ${r.count.toLocaleString()}`).join(', '));

    const topCats = await db.prepare(
      'SELECT category, COUNT(*) as count FROM leads WHERE state = ? GROUP BY category ORDER BY count DESC LIMIT 15'
    ).bind(targetState).all();
    parts.push(`${targetState} top categories: ` + (topCats.results || []).map((r: any) => `${r.category}: ${r.count.toLocaleString()}`).join(', '));
  }

  if (targetIndustry && targetState) {
    const specific = await db.prepare(
      'SELECT category, COUNT(*) as count FROM leads WHERE industry = ? AND state = ? GROUP BY category ORDER BY count DESC LIMIT 10'
    ).bind(targetIndustry, targetState).all();
    parts.push(`\n${targetIndustry} in ${targetState}: ` + (specific.results || []).map((r: any) => `${r.category}: ${r.count.toLocaleString()}`).join(', '));
  }

  // Rating/quality stats if relevant
  if (q.includes('rating') || q.includes('quality') || q.includes('best') || q.includes('top')) {
    const condition = targetIndustry ? `WHERE industry = '${targetIndustry}' AND rating IS NOT NULL` : 'WHERE rating IS NOT NULL';
    const ratings = await db.prepare(
      `SELECT AVG(rating) as avg_rating, COUNT(*) as rated_count, COUNT(CASE WHEN rating >= 4.5 THEN 1 END) as high_rated FROM leads ${condition}`
    ).first();
    if (ratings) {
      parts.push(`\nRating stats: avg ${Number(ratings.avg_rating).toFixed(1)}, ${Number(ratings.rated_count).toLocaleString()} rated, ${Number(ratings.high_rated).toLocaleString()} with 4.5+`);
    }
  }

  // Sample records if asking about specific data
  if (q.includes('example') || q.includes('sample') || q.includes('show me') || q.includes('list')) {
    const conditions: string[] = [];
    const params: any[] = [];
    if (targetIndustry) { conditions.push('industry = ?'); params.push(targetIndustry); }
    if (targetState) { conditions.push('state = ?'); params.push(targetState); }
    const where = conditions.length > 0 ? conditions.join(' AND ') : '1=1';
    const samples = await db.prepare(
      `SELECT name, phone, city, state, category, rating FROM leads WHERE ${where} AND phone != '' LIMIT 5`
    ).bind(...params).all();
    if (samples.results && samples.results.length > 0) {
      parts.push('\nSample records:\n' + samples.results.map((r: any) =>
        `  - ${r.name} | ${r.phone} | ${r.city}, ${r.state} | ${r.category} | Rating: ${r.rating || 'N/A'}`
      ).join('\n'));
    }
  }

  return parts.join('\n');
}

import { Context } from 'hono';

// MCP (Model Context Protocol) handler
// Implements the Streamable HTTP transport for MCP
// This allows AI agents to discover and use our tools directly

export async function mcpHandler(c: Context) {
  const db = c.env.DB as D1Database;
  const body = await c.req.json();

  const { method, params, id } = body;

  // Handle MCP protocol methods
  switch (method) {
    case 'initialize':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: {
            name: 'LeadAPI',
            version: '1.0.0',
          },
          capabilities: {
            tools: {},
          },
        },
      });

    case 'tools/list':
      return c.json({
        jsonrpc: '2.0',
        id,
        result: {
          tools: [
            {
              name: 'search_leads',
              description: 'Search 2.4M+ verified US business leads across 9 industries. Returns name, phone, email, website, address, rating, reviews.',
              inputSchema: {
                type: 'object',
                properties: {
                  industry: {
                    type: 'string',
                    description: 'Industry to search: contractors, legal, insurance, realtors, trucking, accountants, home_services, small_business, swedish_businesses',
                    enum: ['contractors', 'legal', 'insurance', 'realtors', 'trucking', 'accountants', 'home_services', 'homeowners', 'small_business', 'swedish_businesses'],
                  },
                  category: {
                    type: 'string',
                    description: 'Category, e.g. "roofing", "plumbing", "Owner-operator", "Attorney", "Life insurance agent", "Pest control", "Real estate agent", "Accountant"',
                  },
                  state: {
                    type: 'string',
                    description: 'US state code, e.g. TX, CA, FL, NY',
                  },
                  city: {
                    type: 'string',
                    description: 'City name',
                  },
                  has_phone: {
                    type: 'boolean',
                    description: 'Only return leads with phone numbers',
                  },
                  has_email: {
                    type: 'boolean',
                    description: 'Only return leads with email addresses',
                  },
                  min_rating: {
                    type: 'number',
                    description: 'Minimum Google rating (1-5)',
                  },
                  limit: {
                    type: 'number',
                    description: 'Max results to return (default 10, max 50)',
                  },
                },
                required: [],
              },
            },
            {
              name: 'lookup_business',
              description: 'Look up a specific business by name or phone number. Returns detailed contact info.',
              inputSchema: {
                type: 'object',
                properties: {
                  name: { type: 'string', description: 'Business name (partial match supported)' },
                  phone: { type: 'string', description: 'Phone number (digits only)' },
                },
              },
            },
            {
              name: 'get_lead_stats',
              description: 'Get statistics about the lead database — total counts, breakdown by industry/category/state, data quality metrics.',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
      });

    case 'tools/call': {
      const toolName = params?.name;
      const args = params?.arguments || {};

      if (toolName === 'search_leads') {
        return await handleSearchLeads(c, db, args, id);
      }
      if (toolName === 'lookup_business') {
        return await handleLookupBusiness(c, db, args, id);
      }
      if (toolName === 'get_lead_stats') {
        return await handleGetStats(c, db, id);
      }

      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown tool: ${toolName}` },
      });
    }

    default:
      return c.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown method: ${method}` },
      });
  }
}

async function handleSearchLeads(c: Context, db: D1Database, args: any, id: string) {
  const conditions: string[] = [];
  const params: any[] = [];

  if (args.industry) { conditions.push('industry = ?'); params.push(args.industry); }
  if (args.category) { conditions.push('category LIKE ?'); params.push(`%${args.category}%`); }
  if (args.state) { conditions.push('state = ?'); params.push(args.state.toUpperCase()); }
  if (args.city) { conditions.push('city LIKE ?'); params.push(`%${args.city}%`); }
  if (args.has_phone) { conditions.push("phone_digits IS NOT NULL AND phone_digits != ''"); }
  if (args.has_email) { conditions.push("email IS NOT NULL AND email != ''"); }
  if (args.min_rating) { conditions.push('rating >= ?'); params.push(args.min_rating); }

  const where = conditions.length > 0 ? conditions.join(' AND ') : '1=1';
  const limit = Math.min(args.limit || 10, 50);

  const countResult = await db.prepare(`SELECT COUNT(*) as total FROM leads WHERE ${where}`)
    .bind(...params).first<{ total: number }>();

  const results = await db.prepare(
    `SELECT name, phone, email, website, category, address, city, state, rating, reviews
     FROM leads WHERE ${where} LIMIT ?`
  ).bind(...params, limit).all();

  return c.json({
    jsonrpc: '2.0',
    id,
    result: {
      content: [{
        type: 'text',
        text: JSON.stringify({
          total_matching: countResult?.total || 0,
          returned: results.results?.length || 0,
          leads: results.results || [],
        }, null, 2),
      }],
    },
  });
}

async function handleLookupBusiness(c: Context, db: D1Database, args: any, id: string) {
  if (!args.name && !args.phone) {
    return c.json({
      jsonrpc: '2.0', id,
      error: { code: -32602, message: 'Provide name or phone' },
    });
  }

  let query = 'SELECT name, phone, email, website, category, address, city, state, rating, reviews FROM leads WHERE ';
  const params: any[] = [];

  if (args.phone) {
    query += 'phone_digits = ?';
    params.push(args.phone.replace(/\D/g, ''));
  } else {
    query += 'name LIKE ?';
    params.push(`%${args.name}%`);
  }
  query += ' LIMIT 10';

  const results = await db.prepare(query).bind(...params).all();

  return c.json({
    jsonrpc: '2.0', id,
    result: {
      content: [{ type: 'text', text: JSON.stringify(results.results || [], null, 2) }],
    },
  });
}

async function handleGetStats(c: Context, db: D1Database, id: string) {
  const totals = await db.prepare(
    `SELECT COUNT(*) as total, COUNT(DISTINCT industry) as industries,
     COUNT(DISTINCT category) as categories, COUNT(DISTINCT state) as states FROM leads`
  ).first();

  const byIndustry = await db.prepare(
    'SELECT industry, COUNT(*) as count FROM leads GROUP BY industry ORDER BY count DESC'
  ).all();

  const byState = await db.prepare(
    'SELECT state, COUNT(*) as count FROM leads GROUP BY state ORDER BY count DESC LIMIT 20'
  ).all();

  return c.json({
    jsonrpc: '2.0', id,
    result: {
      content: [{
        type: 'text',
        text: JSON.stringify({
          totals,
          by_industry: byIndustry.results,
          top_states: byState.results,
        }, null, 2),
      }],
    },
  });
}

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { leadRoutes } from './routes/leads';
import { metaRoutes } from './routes/meta';
import { keyRoutes } from './routes/keys';
import { mcpHandler } from './routes/mcp';
import { handleCommasWebhook } from './routes/webhooks';
import { homeownerRoutes } from './routes/homeowners';
import { analyzeRoutes } from './routes/analyze';
import { authMiddleware } from './lib/auth';

type Bindings = {
  DB: D1Database;
  AI: Ai;
  ENVIRONMENT: string;
  COMMAS_API_KEY: string;
  COMMAS_API_URL: string;
  COMMAS_WEBHOOK_SECRET: string;
  PHANTOM_DATA_API_KEY: string;
};

const app = new Hono<{ Bindings: Bindings }>();

// CORS — open for AI agents
app.use('/*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'OPTIONS'],
  allowHeaders: ['Authorization', 'Content-Type'],
}));

// Public endpoints (no auth)
app.route('/meta', metaRoutes);
app.route('/keys', keyRoutes);

// llms.txt — AI agent discovery standard
app.get('/llms.txt', (c) => {
  return c.text(`# LeadAPI — Business Lead Data for AI Agents

> LeadAPI provides real-time access to 2.4M+ verified US business leads across 9 industries. Query by industry, location, category, and more.

## Available Data

- US Contractors: 1M+ leads (roofing, plumbing, electrical, HVAC, painting, landscaping, windows)
- Attorneys: 440k+ (NY Bar licensed, personal injury, family law, estate planning, SSDI)
- Insurance Agents: 320k+ (life, Medicare, state-licensed with NPN)
- US Realtors: 275k+ agents with verified mobile numbers
- Trucking: 250k+ (FMCSA-verified owner-operators and fleet companies with DOT/MC numbers)
- Accountants: 62k+ (IRS PTIN verified CPAs and tax professionals)
- Home Services: Pest control, kitchen/bath, carpet, mowing, pool maintenance
- Homeowners: 7k+ property owners with skip-traced mobile, email, property value, equity
- Small Business: New LLC owners with contact info
- Swedish Businesses: Company data with CEO names, revenue, employees

## API Endpoints

- GET /api/leads/search?industry=contractors&category=roofing&state=TX — Search leads
- GET /api/leads/stats — Dataset statistics
- GET /api/leads/industries — List available industries
- GET /api/leads/categories?industry=contractors — List categories in an industry
- POST /api/analyze/ask — AI-powered lead analysis (5 credits)
- POST /api/homeowners/estimate — Get homeowner data pricing
- POST /api/homeowners/order — Order fresh skip-traced homeowner data ($0.02/record)

## Authentication

Send API key as Bearer token: \`Authorization: Bearer your-api-key\`
Free tier: 50 queries. Pro: $0.01/query (1 cent per result).

## MCP Server

This API is also available as an MCP (Model Context Protocol) server.
Endpoint: POST /mcp

## Pricing

- Free: 50 queries, 10 results per query
- Pro: $0.01 per query, up to 100 results per query
- Enterprise: Custom pricing, bulk export, webhooks

## Contact

API access: https://scrubbeddata.com
`);
});

// /.well-known/mcp.json — MCP discovery
app.get('/.well-known/mcp.json', (c) => {
  return c.json({
    schema_version: '1.0',
    name: 'LeadAPI',
    description: 'Access 2.4M+ verified US business leads across 9 industries: contractors, attorneys, insurance agents, realtors, trucking, accountants, and more.',
    url: 'https://data-api.square-river-a91d.workers.dev/mcp',
    transport: 'streamable-http',
    authentication: {
      type: 'bearer',
      instructions: 'Get your API key at https://scrubbeddata.com'
    },
    tools: [
      {
        name: 'search_leads',
        description: 'Search business leads by industry, category, state, city. Returns name, phone, email, website, address, rating, reviews.',
        parameters: {
          industry: 'string — contractors, legal, insurance, realtors, trucking, accountants, home_services, homeowners, small_business, swedish_businesses',
          category: 'string — e.g. roofing, plumbing, electrical, real_estate_agent',
          state: 'string — US state code e.g. TX, CA, FL',
          city: 'string — City name',
          limit: 'number — Max results (default 10, max 100)'
        }
      },
      {
        name: 'get_lead_stats',
        description: 'Get statistics about available leads — counts by industry, category, state.',
      },
      {
        name: 'lookup_business',
        description: 'Look up a specific business by name or phone number.',
        parameters: {
          name: 'string — Business name (partial match)',
          phone: 'string — Phone number (digits only)'
        }
      }
    ]
  });
});

// Commas webhook (public, no auth)
app.post('/webhooks/commas', handleCommasWebhook);

// API routes (auth required)
app.use('/api/*', authMiddleware);
app.route('/api/leads', leadRoutes);
app.route('/api/homeowners', homeownerRoutes);
app.route('/api/analyze', analyzeRoutes);

// MCP endpoint
app.post('/mcp', mcpHandler);

// Health check
app.get('/', (c) => {
  return c.json({
    service: 'LeadAPI',
    version: '1.0.0',
    description: 'Business lead data API for AI agents',
    docs: '/llms.txt',
    mcp: '/.well-known/mcp.json',
    leads_count: '2.4M+',
    industries: ['contractors', 'legal', 'insurance', 'realtors', 'trucking', 'accountants', 'home_services', 'homeowners', 'small_business', 'swedish_businesses'],
  });
});

export default app;

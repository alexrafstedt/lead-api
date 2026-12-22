# LeadAPI — Business Lead Data for AI Agents

MCP server and REST API providing real-time access to 1.4M+ verified US business leads. Built for AI agents to discover, query, and pay for lead data programmatically.

## Data

- **US Contractors:** 700k+ leads (roofing, plumbing, electrical, HVAC, painting, landscaping, windows)
- **US Realtors:** 270k+ agents with verified mobile numbers
- **Home Services:** Kitchen/bath, carpet, mowing, pool maintenance, tree trimming
- **Swedish Businesses:** Company data with CEO names, revenue, employees

## Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/leads/search` | Bearer | Search leads by industry, category, state, city |
| GET | `/api/leads/stats` | Bearer | Dataset statistics |
| GET | `/api/leads/industries` | Bearer | List available industries |
| GET | `/api/leads/categories` | Bearer | List categories per industry |
| GET | `/api/leads/lookup` | Bearer | Look up a business by name or phone |
| POST | `/mcp` | Bearer | MCP protocol endpoint |
| POST | `/keys/register` | — | Register for a free API key |
| GET | `/keys/tiers` | — | View credit pricing tiers |
| POST | `/keys/upgrade` | Bearer | Purchase credits via Commas |
| GET | `/keys/status` | Bearer | Check remaining credits |
| GET | `/llms.txt` | — | AI agent discovery |
| GET | `/.well-known/mcp.json` | — | MCP server manifest |

## MCP Tools

- **search_leads** — Search by industry, category, state, city. Returns name, phone, email, website, address, rating, reviews.
- **lookup_business** — Find a specific business by name or phone number.
- **get_lead_stats** — Statistics about available leads by industry, category, state.

## Authentication

```
Authorization: Bearer your-api-key
```

Register for a free key (1000 queries):

```bash
curl -X POST https://data-api.square-river-a91d.workers.dev/keys/register \
  -H "Content-Type: application/json" \
  -d '{"name": "Your Name", "email": "you@example.com"}'
```

## Pricing

| Tier | Queries | Price |
|------|---------|-------|
| Free | 1,000 | $0 |
| Starter | 5,000 | $25 |
| Growth | 25,000 | $100 |
| Pro | 100,000 | $300 |
| Enterprise | 500,000 | $1,000 |

## Stack

- [Cloudflare Workers](https://workers.cloudflare.com/) + [Hono](https://hono.dev/)
- [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite)
- [Commas](https://www.commas.com/) for payments

## License

MIT

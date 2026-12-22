# LeadAPI — Business Lead Data for AI Agents

MCP server and REST API providing real-time access to 2.4M+ verified business leads across 9 industries. Built for AI agents to discover, query, and pay for lead data programmatically.

## Data

- **US Contractors:** 1M+ leads (roofing, plumbing, electrical, HVAC, painting, landscaping, windows)
- **Attorneys:** 440k+ (NY Bar licensed, personal injury, family law, estate planning, SSDI)
- **Insurance Agents:** 320k+ (life, Medicare, state-licensed with NPN)
- **US Realtors:** 275k+ agents with verified mobile numbers
- **Trucking:** 250k+ (FMCSA-verified owner-operators and fleet companies with DOT/MC numbers)
- **Accountants:** 62k+ (IRS PTIN verified CPAs and tax professionals)
- **Home Services:** Pest control, kitchen/bath, carpet, mowing, pool maintenance
- **Small Business:** New LLC owners with contact info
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

Register for a free key (50 queries):

```bash
curl -X POST https://data-api.square-river-a91d.workers.dev/keys/register \
  -H "Content-Type: application/json" \
  -d '{"name": "Your Name", "email": "you@example.com"}'
```

## Pricing

| Tier | Queries | Price |
|------|---------|-------|
| Free | 50 | $0 |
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

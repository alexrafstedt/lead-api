# LeadAPI — Discovery & Launch Checklist

## Already Done
- [x] API deployed to https://data-api.square-river-a91d.workers.dev
- [x] MCP server endpoint: POST /mcp
- [x] /.well-known/mcp.json discovery file
- [x] /llms.txt (AI agent-readable docs)
- [x] /meta/ai.json (capabilities manifest)
- [x] 1.16M leads loaded locally, importing to remote D1

## Discovery Channels (DO THESE)

### 1. Smithery.ai (MCP Registry) — HIGHEST PRIORITY
- [ ] Go to https://smithery.ai/submit
- [ ] Submit the MCP server config from smithery.yaml
- [ ] This is where Claude, Cursor, Windsurf look for MCP servers

### 2. mcp.run (MCP Marketplace)
- [ ] Go to https://mcp.run
- [ ] Register your MCP server
- [ ] Agents using mcp.run will auto-discover your tools

### 3. Glama.ai (MCP Directory)
- [ ] Go to https://glama.ai/mcp/servers
- [ ] Submit your server for listing

### 4. scrubbeddata.com — your landing page
- [ ] Add /llms.txt to scrubbeddata.com (copy from API)
- [ ] Add /.well-known/mcp.json to scrubbeddata.com
- [ ] Create a simple landing page for API key signup
- [ ] Add Commas payment integration for API key purchases

### 5. RapidAPI
- [ ] Go to https://rapidapi.com/provider
- [ ] Create an API listing with:
  - Title: "US Business Leads API — 1.4M Contractors & Realtors"
  - Category: Data > Business
  - Pricing: Freemium (1000 free, then $0.01/query)
- [ ] RapidAPI handles billing and has millions of active developers

### 6. ProgrammableWeb / API Directory
- [ ] Submit to https://www.programmableweb.com/

### 7. GitHub
- [ ] Create a public repo with the MCP server config
- [ ] Add to awesome-mcp-servers list

## Pricing (via Commas)

### Tiers
- **Free**: 1000 queries, 10 results per query
- **Pro**: $0.01/query (1 cent), 100 results per query
- **Enterprise**: $0.005/query (bulk), API key + SLA

### Revenue projection
- 10 agents × 100 queries/day = 1,000 queries/day × $0.01 = $10/day
- 100 agents × 100 queries/day = 10,000/day = $100/day = $3,000/month
- Scale: data refreshes + more industries = more queries

## URLs
- API: https://data-api.square-river-a91d.workers.dev
- MCP: https://data-api.square-river-a91d.workers.dev/mcp
- Docs: https://data-api.square-river-a91d.workers.dev/llms.txt
- Discovery: https://data-api.square-river-a91d.workers.dev/.well-known/mcp.json
- Stats: https://data-api.square-river-a91d.workers.dev/meta/stats

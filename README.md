# Twiggy Genie

An AI-powered food ordering assistant built for India AI Open 2026, AI Engineer — Build.

Twiggy Genie allows users to discover food, manage carts, preview and place simulated orders through conversational AI and the Model Context Protocol (MCP).

## Features

- Supabase authentication and per-user profiles
- Restaurant and menu discovery
- Dietary, allergen, price and ETA filtering
- Authenticated Streamable HTTP MCP server
- Eight typed MCP tools
- Multi-turn AI chat powered by GPT-OSS 20B
- Streaming responses and visible tool-call traces
- Live shopping cart
- Expiring, single-use order confirmations
- Order status simulation
- Browser-based voice input and read-aloud support

## Technology Stack

- Node.js and Express
- Supabase PostgreSQL and Auth
- Official MCP TypeScript SDK
- Zod
- Groq
- HTML, CSS and JavaScript

## Getting Started

1. Clone this repository.
2. Extract the competition-provided dataset into the `data` folder.
3. Create a Supabase project.
4. Apply `backend/schema.sql` using the Supabase SQL Editor.
5. Copy `backend/.env.example` to `backend/.env`.
6. Configure the required Supabase and Groq credentials.

Run the following commands:

```bash
cd backend
npm install
npm run seed
npm start
```

Open http://localhost:5000.

## MCP Server

Endpoint: `/mcp`

Transport: Streamable HTTP

Authentication: Per-user Bearer token

### Obtain an evaluation token

```powershell
$result = Invoke-RestMethod -Uri "http://localhost:5000/api/eval/token" -Method POST -ContentType "application/json" -Body '{"diet":"veg","allergens":["peanut"],"city":"Hyderabad","budget":500}'
```

### Connect using MCP Inspector

```powershell
npx -y @modelcontextprotocol/inspector --cli http://localhost:5000/mcp --transport http --method tools/list --header "Authorization: Bearer $($result.token)"
```

### Available Tools

| Tool | Purpose |
|---|---|
| search_restaurants | Search matching food |
| get_menu | Retrieve safe menu items |
| add_to_cart | Add, edit or remove items |
| view_cart | Inspect the shopping cart |
| preview_order | Generate order confirmation |
| place_order | Place a confirmed order |
| track_order | Retrieve delivery status |
| cancel_order | Cancel an eligible order |

## Safety and Guardrails

Diet and allergen restrictions are enforced in backend code.

Cart changes increment a version number. Confirmation IDs expire after five minutes and cannot be reused or applied to a changed cart.

Orders exceeding ₹2,000 require an additional approval step. The Genie agent cannot directly invoke order placement through its LLM tool selection.

Untrusted restaurant descriptions are excluded from tool results to reduce prompt-injection risk.

## Evaluations

From the project root:

```bash
node evals/run.mjs 25
```

The evaluation script tests supplied intents against the live backend.

Results are available in [evals/results.json](evals/results.json).

Evaluation metrics include task success, detected constraint violations, tool calls, latency, token consumption and estimated model cost.

The results include unsuccessful cases and heuristic checks that require manual review.

## Known Limitations

- Conversation history is stored in memory and resets after a server restart.
- Delivery estimates use city-centre coordinates when precise coordinates are unavailable.
- Order lifecycle progression is simulated.
- Voice support depends on the browser.
- Free AI API quotas may cause rate-limit errors.
- Food orders are simulated; no real payment or delivery takes place.
## Measured evaluation results (baseline)

```json
{
    "attempted":  25,
    "successful":  16,
    "task_success_rate":  64,
    "constraint_violations":  0,
    "average_tool_calls":  2.68,
    "average_latency_ms":  6170.52,
    "input_tokens":  51953,
    "output_tokens":  6481,
    "estimated_model_cost_usd":  0.011165169999999999,
    "errors":  2
}
```

These results were measured on the initial agent implementation before the final prompt improvements.

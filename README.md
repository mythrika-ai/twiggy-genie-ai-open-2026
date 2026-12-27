# Twiggy Genie

AI-powered food ordering over the Model Context Protocol (MCP).

**India AI Open 2026 — AI Engineer Build**

## Live Demo

- Web application: https://twiggy-genie-ai-open-2026.onrender.com
- MCP endpoint: https://twiggy-genie-ai-open-2026.onrender.com/mcp
- GitHub: https://github.com/mythrika-ai/twiggy-genie-ai-open-2026

Twiggy Genie enables users to discover food, manage carts, and place simulated orders through natural-language conversations and authenticated MCP clients.

## Features

- Email/password authentication and per-user profiles
- Catalogue of 120 restaurants and 3,000 dishes across six cities
- Dietary, allergen, cuisine, price, rating, spice and ETA filtering
- Authenticated Streamable HTTP MCP server
- Eight typed MCP tools
- Hybrid LLM and deterministic ordering agent
- Multi-turn quantity editing and atomic dish replacement
- Streaming chat and visible MCP tool traces
- Live cart preview
- Expiring, single-use order confirmations
- Additional approval for orders above ₹2,000
- Simulated order tracking and cancellation

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Node.js 22, Express |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| MCP | Official MCP TypeScript SDK |
| Validation | Zod |
| LLM | GPT-OSS 20B via Groq |
| Deployment | Render |

## Getting Started

1. Clone this repository.
2. Download the official competition dataset and extract its six files into `data/`.
3. Create a Supabase project.
4. Apply `backend/schema.sql` using the Supabase SQL Editor.
5. Copy `backend/.env.example` to `backend/.env`.
6. Configure the environment variables.

### Environment Variables

```env
PORT=5000
SUPABASE_URL=your_project_url
SUPABASE_PUBLISHABLE_KEY=your_publishable_key
SUPABASE_SECRET_KEY=your_secret_key
GROQ_API_KEY=your_groq_key
GROQ_MODEL=openai/gpt-oss-20b
```

Never commit actual credentials.

### Installation

```bash
cd backend
npm ci
node seed.js
npm start
```

Open http://localhost:5000.

The competition dataset is not redistributed in this repository.

## MCP Server

- Endpoint: `/mcp`
- Transport: Streamable HTTP
- Authentication: Per-user Bearer token
- Typed inputs and structured outputs

### Obtain an evaluation token

In PowerShell:

```powershell
$base = "https://twiggy-genie-ai-open-2026.onrender.com"

$result = Invoke-RestMethod -Uri "$base/api/eval/token" -Method POST -ContentType "application/json" -Body '{"diet":"veg","allergens":["peanut"],"city":"Hyderabad","budget":500}'
```

Each request creates a fresh evaluation user.

### Connect using MCP Inspector

```powershell
npx -y @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --method tools/list --header "Authorization: Bearer $($result.token)"
```

Test an authenticated tool call:

```powershell
npx -y @modelcontextprotocol/inspector --cli "$base/mcp" --transport http --method tools/call --tool-name view_cart --header "Authorization: Bearer $($result.token)"
```

The same MCP server is used by Genie and external MCP clients.

### Available MCP Tools

| Tool | Purpose |
|---|---|
| search_restaurants | Search safe, available dishes |
| get_menu | Retrieve filtered restaurant menus |
| add_to_cart | Add, update, remove, clear or replace items |
| view_cart | Inspect cart, total and version |
| preview_order | Generate an expiring confirmation |
| place_order | Place an explicitly confirmed order |
| track_order | Retrieve order status |
| cancel_order | Cancel an eligible order |

## Agent Design

Twiggy Genie uses a hybrid approach.

The LLM interprets open-ended requests and multi-turn conversations. Deterministic recommendation functions handle suitable broad requests, named dishes with explicit quantities, and less-spicy replacements.

All actual catalogue and commerce operations use MCP tools.

The agent cannot place orders directly through LLM-generated tool calls.

### Example

1. User: Chicken biryani for two
2. Genie: Shows two matching dishes and the total.
3. User: Make it one.
4. Genie: Updates the cart and generates a new preview.
5. User: YES.
6. Backend: Validates the confirmation and places the simulated order.

## Safety and Guardrails

- Saved dietary restrictions and allergens are enforced in backend code.
- Restaurant availability and city membership are checked.
- Explicit price, ETA and spice constraints are validated.
- Cart updates increment the cart version.
- Confirmation IDs are ownership-bound, expire after five minutes and cannot be reused.
- Modified carts invalidate earlier confirmations.
- High-value orders require additional approval.
- Untrusted restaurant descriptions are excluded from tool results.
- Cart replacements are validated before a single version-checked database update.

An unsafe replacement cannot partially remove the original item.

## Evaluation Results

Measured on 25 competition sample intents using the real backend.

| Metric | Baseline | Latest full run |
|---|---:|---:|
| Attempted intents | 25 | 25 |
| Successful intents | 16 | 21 |
| Task success rate | 64% | 84% |
| Detected constraint violations | 0 | 0 |
| Average tool calls | 2.68 | 3.72 |
| Average latency | 6170.52 ms | 7741 ms |
| Input tokens | 51953 | 14488 |
| Output tokens | 6481 | 3287 |
| Estimated model cost | $0.01116517 | $0.00364628 |
| Execution errors | 2 | 0 |

Task success improved by 20 percentage points, while estimated model cost decreased by approximately 67%.

The latest full evaluation was performed after quantity-aware ordering improvements. Atomic dish replacement was implemented subsequently and validated through separate manual and regression tests.

### Reproduce Evaluations

With the local backend running, execute from the project root:

```powershell
$env:EVAL_REPORT="./reproduced-results.json"
node evals/run.mjs 25
```

### Evaluation Reports

- `evals/baseline-results.json`
- `evals/upgraded-results.json`
- `evals/retry-results.json`
- `evals/final-results.json`

Evaluation checks are heuristic and include unsuccessful requests. Results may vary with LLM behavior and provider availability.

### Safety Regression Tests

With the backend running:

```bash
cd backend
node smoke-test.js
```

Latest result: **19/19 tests passed**.

Report: `evals/smoke-results.json`

Coverage includes authentication, dietary and allergen restrictions, prompt injection, restaurant availability, budget enforcement, user isolation, confirmation expiry and reuse, order placement, tracking and cancellation.

Additional manual tests verified:

- Quantity-aware ordering with zero LLM tokens
- Two-stage approval for a ₹2,208 order
- Less-spicy dish replacement with quantity preservation
- Rejection of a peanut-containing replacement without changing the original cart
- Deployed MCP Inspector connection and authenticated tool execution

### Lessons from Failed Evaluations

The original agent occasionally asked unnecessary questions or selected incorrect quantities.

A deterministic named-dish ordering path improved quantity accuracy and reduced LLM usage.

Some sample requests have no matching dishes under their original city, dietary or budget constraints. Genie must report unavailability rather than invent catalogue items or weaken safety restrictions.

## Known Limitations

- Conversation state is held in memory and resets when the server restarts.
- ETA uses city-centre coordinates when exact coordinates are unavailable.
- Order tracking uses polling and simulated status progression.
- Email ownership verification is disabled for the competition demo; production use requires verification and proper SMTP configuration.
- Voice input is browser-dependent; speech output is not fully verified.
- The free hosting instance may experience cold starts.
- Provider rate limits can affect LLM responses.
- No real payment or food delivery occurs.

## Architecture

See `ARCHITECTURE.md` for system design, security boundaries and order confirmation flow.

## Test Access

Click Try demo to create an isolated test profile.
Testers can also register their own account.

## AI Usage Log

ChatGPT assisted with architecture, implementation,
debugging, testing and documentation.

Claude was used to explore an alternative implementation
that was not adopted.

I configured, implemented, tested and deployed the project
with AI assistance.
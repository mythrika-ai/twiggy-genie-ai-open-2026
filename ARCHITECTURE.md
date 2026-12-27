# Twiggy Genie — System Architecture

## System Overview

```mermaid
flowchart TD
    U[User] --> W[Genie Web Application]
    W --> A[Hybrid AI Agent]
    A --> L[Groq LLM]
    A --> R[Deterministic Recommendations]
    A --> M[Authenticated MCP Server]
    R --> M
    E[External MCP Client] --> M
    M --> C[Commerce Services]
    C --> G[Deterministic Guardrails]
    G --> D[(Supabase PostgreSQL)]
```

## Components

| Component | Responsibility |
|---|---|
| public/ | Authentication UI, chat, live cart and tracking |
| index.js | Express server and route registration |
| auth.js | Authentication and user profiles |
| catalog.js | Restaurant search, filtering and ETA |
| cart.js | Versioned cart mutations and validation |
| orders.js | Confirmation, placement, tracking and cancellation |
| mcp.js | Eight authenticated MCP tools |
| genie.js | Chat API and streaming |
| agent.js | Conversation orchestration and confirmation handling |
| recommendation.js | Deterministic meal and named-dish selection |
| swap.js | Safe, less-spicy dish replacement |
| schema.sql | PostgreSQL schema and order transaction |
| smoke-test.js | Safety regression tests |
| evals/run.mjs | Automated intent evaluations |

## 1. Authentication

Supabase Auth issues user access tokens. The backend validates Bearer tokens and derives the authenticated user ID server-side.

The user profile stores:

- City and address
- Dietary preference
- Allergens
- Default budget
- Optional coordinates

Every cart and order belongs to an authenticated user.

The competition evaluation endpoint creates a fresh isolated user and returns an access token.

Email verification is disabled for the competition demo, while password authentication and token-based authorization remain active.

## 2. Commerce Layer

The catalogue contains 120 restaurants and 3,000 dishes across six Indian cities.

Search filters enforce restaurant availability, user dietary restrictions, allergens, price, spice, rating and delivery constraints.

ETA is calculated using dish preparation time plus distance-based travel time. City-centre coordinates are used when precise user coordinates are unavailable.

## 3. MCP Layer

The MCP server exposes eight tools over Streamable HTTP at `/mcp`.

Each request is authenticated independently and uses typed Zod schemas.

Genie consumes the same MCP endpoint as external clients, avoiding a separate privileged ordering interface.

## 4. Hybrid Agent

```mermaid
flowchart TD
    A[User Message] --> B[Extract Constraints]
    B --> C{Request Type}
    C -->|Clear meal request| D[Deterministic Recommendation]
    C -->|Named dish and quantity| E[Quantity-aware Search]
    C -->|Less-spicy swap| F[Atomic Replacement]
    C -->|Other requests| G[LLM Tool Selection]
    D --> H[MCP Tools]
    E --> H
    F --> H
    G --> H
    H --> I[Validated Cart]
    I --> J[Order Preview]
    J --> K[Wait for Confirmation]
```

The agent uses deterministic logic when it can safely interpret a request. The LLM handles more conversational or ambiguous instructions.

Clarification is requested when essential information is missing.

## 5. Database

| Table | Responsibility |
|---|---|
| restaurants | Restaurant records |
| dishes | Menu and dietary metadata |
| profiles | User preferences |
| carts | JSONB cart items and optimistic version |
| confirmations | Temporary order approvals |
| orders | Confirmed simulated orders |

Application tables are protected by database and server-side authorization controls.

## 6. Atomic Cart Replacement

A dish replacement uses the existing `add_to_cart` MCP tool with action `replace`.

The request contains:

- Original dish ID
- Replacement dish ID
- Expected cart version

The server preserves the original quantity and validates the complete proposed cart before saving it.

Dietary restrictions, allergens, availability, explicit budget and applicable spice and ETA limits are enforced.

The final update checks the cart version. If validation fails or the cart has changed concurrently, the update is rejected.

## 7. Confirmation Flow

```mermaid
sequenceDiagram
    participant U as User
    participant A as Genie
    participant M as MCP Server
    participant D as PostgreSQL

    U->>A: Order food
    A->>M: Search and add safe dishes
    M-->>A: Validated cart
    A->>M: preview_order
    M->>D: Create expiring confirmation
    M-->>A: Confirmation ID and preview
    A-->>U: Display cart and total

    U->>A: Explicit approval
    A->>M: place_order with confirmation ID
    M->>D: Validate and atomically place order
    D-->>M: Confirmed order
    M-->>A: Order ID
    A-->>U: Order placed
```

The confirmation is bound to the authenticated user and cart version.

The backend checks:

1. Ownership
2. Expiration
3. Cart version
4. Single-use status
5. Required budget approvals

Orders over ₹2,000 require additional approval before final confirmation.

A PostgreSQL transaction creates the order, consumes the confirmation and clears the cart atomically.

The LLM cannot directly invoke `place_order` or approve orders.

## 8. Prompt Injection Defense

Restaurant descriptions in the dataset are untrusted and excluded from the catalogue returned to the agent.

LLM-generated tool requests remain subject to schema validation and deterministic backend guardrails.

## 9. Order Lifecycle

```mermaid
flowchart LR
    A[PLACED] --> B[ACCEPTED]
    B --> C[PREPARING]
    C --> D[OUT_FOR_DELIVERY]
    D --> E[DELIVERED]
```

The frontend polls for order status updates. Cancellation is allowed only for eligible orders.

All orders are simulated.

## 10. Deployment

The frontend, Express API and MCP endpoint are deployed together on Render.

Supabase provides persistent database storage and authentication.

Public application:
https://twiggy-genie-ai-open-2026.onrender.com

Public MCP endpoint:
https://twiggy-genie-ai-open-2026.onrender.com/mcp

Secrets are configured through deployment environment variables and excluded from Git.

## 11. Engineering Trade-offs

- A single Express application reduces deployment complexity.
- JSONB carts and optimistic version checks simplify concurrent cart mutations.
- Deterministic recommendations reduce model cost and improve quantity reliability.
- Conversation memory is process-local rather than persistent.
- Tracking uses polling rather than server-pushed events.
- Production email verification, distributed rate limiting and monitoring are future improvements.

## 12. Validation

The latest full evaluation achieved 21/25 successful intents with zero detected constraint violations.

All 19 automated safety regression tests passed.

Subsequent atomic swap improvements were validated manually, including rejection of an unsafe replacement while preserving the existing cart.
# Twiggy Genie Architecture

## System Overview

```mermaid
flowchart TD
    U[User] --> W[Genie Web Application]
    W --> A[AI Agent]
    A --> L[Groq LLM]
    A --> M[MCP Server]
    E[External MCP Client] --> M
    M --> C[Commerce Services]
    C --> G[Deterministic Guardrails]
    G --> D[(Supabase PostgreSQL)]
```

## Application Components

### 1. Web application

Provides authentication, conversational ordering, streaming responses, tool traces, live cart display and simulated order tracking.

### 2. AI agent

Uses the LLM to interpret natural-language requests and select approved tools. The agent connects to the same MCP endpoint used by external clients.

### 3. MCP server

Exposes eight tools with typed inputs and structured outputs.

Each request is authenticated using a user-specific Bearer token. A fresh stateless transport is created per request.

### 4. Commerce services

Implement restaurant search, menu filtering, cart mutations, confirmation generation, order placement, tracking and cancellation.

### 5. Database

| Table | Responsibility |
|---|---|
| restaurants | Restaurant catalogue |
| dishes | Menu catalogue |
| profiles | Dietary and user preferences |
| carts | Current cart and cart version |
| confirmations | Temporary order approval |
| orders | Confirmed simulated orders |

## Security Model

Supabase authenticates users. Backend functions derive the user identity from validated access tokens rather than accepting a client-provided user ID.

Row-level security is enabled, and direct client access to application tables is revoked. The server performs explicit per-user authorization checks.

## Confirmation Flow

1. User requests food.
2. Agent searches available food.
3. Backend validates items before cart mutation.
4. Order preview generates a confirmation ID.
5. User explicitly approves the preview.
6. Backend checks ownership, expiry, cart version and approval requirements.
7. PostgreSQL atomically creates the order, consumes the confirmation and clears the cart.

## Prompt Injection Defense

Restaurant descriptions are treated as untrusted content and are not returned in the catalogue exposed to the agent.

Backend restrictions remain authoritative regardless of LLM-generated tool requests.

## Engineering Trade-offs

A single Express application serves the frontend and backend to simplify deployment.

Cart items are stored in JSONB alongside an optimistic version number. Order placement uses a PostgreSQL transaction through an RPC function.

Conversation state is in memory. Persistent conversation storage, distributed rate limiting and production-grade monitoring would be future improvements.
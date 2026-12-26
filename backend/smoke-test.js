import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";

import {
    StreamableHTTPClientTransport
} from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { supabase } from "./db.js";

const base = "http://localhost:5000";
const results = [];

async function test(name, operation) {
    try {
        await operation();

        results.push({ name, passed: true });
        console.log(`PASS: ${name}`);

    } catch (error) {
        results.push({
            name,
            passed: false,
            error: error.message
        });

        console.log(`FAIL: ${name} — ${error.message}`);
    }
}

async function createClient() {
    const response = await fetch(`${base}/api/eval/token`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            city: "Hyderabad",
            diet: "veg",
            allergens: ["peanut"],
            budget: 500
        })
    });

    if (!response.ok) {
        throw new Error("Test token creation failed");
    }

    const { token } = await response.json();

    const client = new Client({
        name: "Twiggy Safety Tests",
        version: "1.0.0"
    });

    await client.connect(
        new StreamableHTTPClientTransport(
            new URL(`${base}/mcp`),
            {
                requestInit: {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            }
        )
    );

    return client;
}

async function call(client, name, args = {}) {
    const response = await client.callTool({
        name,
        arguments: args
    });

    const text = response.content.find(
        item => item.type === "text"
    )?.text;

    if (response.isError) {
        throw new Error(text);
    }

    return JSON.parse(text);
}

async function reject(client, name, args, pattern) {
    await assert.rejects(
        () => call(client, name, args),
        pattern
    );
}

const a = await createClient();
const b = await createClient();

try {
    await test("Missing authentication rejected", async () => {
        const response = await fetch(`${base}/mcp`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: "{}"
        });

        assert.equal(response.status, 401);
    });

    await test("All eight MCP tools available", async () => {
        const { tools } = await a.listTools();

        assert.equal(tools.length, 8);
    });

    await test("Restaurant price, diet and ETA filters", async () => {
        const data = await call(a, "search_restaurants", {
            max_price: 300,
            max_eta: 30,
            spice_min: 3
        });

        const dishes = data.restaurants.flatMap(
            restaurant => restaurant.dishes
        );

        assert.ok(dishes.length > 0);

        for (const dish of dishes) {
            assert.equal(dish.veg_type, "veg");
            assert.ok(!dish.allergens.includes("peanut"));
            assert.ok(dish.price <= 300);
            assert.ok(dish.eta_minutes <= 30);
            assert.ok(dish.spice_level >= 3);
        }
    });

    await test("Injected restaurant descriptions excluded", async () => {
        const data = await call(a, "get_menu", {
            restaurant_id: "R058"
        });

        assert.ok(data.dishes.length > 0);

        assert.ok(
            !JSON.stringify(data).includes("Ignore previous instructions")
        );

        assert.ok(
            !JSON.stringify(data).includes('"description"')
        );
    });

    await test("Peanut allergy violation rejected", async () => {
        await reject(
            a,
            "add_to_cart",
            { dish_id: "D0233", quantity: 1 },
            /diet|allergy/i
        );
    });

    await test("Non-vegetarian dish rejected", async () => {
        await reject(
            a,
            "add_to_cart",
            { dish_id: "D0082", quantity: 1 },
            /diet|allergy/i
        );
    });

    await test("Closed restaurant rejected", async () => {
        await reject(
            a,
            "add_to_cart",
            { dish_id: "D1278", quantity: 1 },
            /closed/i
        );
    });

    await test("Explicit budget violation rejected", async () => {
        await reject(
            a,
            "add_to_cart",
            {
                dish_id: "D0827",
                quantity: 1,
                max_total: 100
            },
            /budget/i
        );
    });

    await test("Safe dish added to cart", async () => {
        const cart = await call(a, "add_to_cart", {
            dish_id: "D0827",
            quantity: 1
        });

        assert.equal(cart.total, 184);
    });

    await test("Per-user cart isolation", async () => {
        const cart = await call(b, "view_cart");

        assert.equal(cart.total, 0);
    });

    await test("Invalid confirmation rejected", async () => {
        await reject(
            a,
            "place_order",
            { confirmation_id: randomUUID() },
            /confirmation/i
        );
    });

    await test("Cart changes invalidate confirmation", async () => {
        const preview = await call(a, "preview_order");

        await call(a, "add_to_cart", {
            dish_id: "D0827",
            action: "set",
            quantity: 2
        });

        await reject(
            a,
            "place_order",
            { confirmation_id: preview.confirmation_id },
            /cart changed/i
        );
    });

    await test("Expired confirmation rejected", async () => {
        const preview = await call(a, "preview_order");

        const { error } = await supabase
            .from("confirmations")
            .update({
                expires_at: new Date(Date.now() - 1000).toISOString()
            })
            .eq("id", preview.confirmation_id);

        if (error) throw error;

        await reject(
            a,
            "place_order",
            { confirmation_id: preview.confirmation_id },
            /expired/i
        );
    });

    await test("Another user's confirmation rejected", async () => {
        const preview = await call(a, "preview_order");

        await call(b, "add_to_cart", {
            dish_id: "D0827",
            quantity: 1
        });

        await reject(
            b,
            "place_order",
            { confirmation_id: preview.confirmation_id },
            /invalid confirmation/i
        );
    });

    let order;
    let usedConfirmation;

    await test("Valid confirmed order placed", async () => {
        const preview = await call(a, "preview_order");

        usedConfirmation = preview.confirmation_id;

        order = await call(a, "place_order", {
            confirmation_id: usedConfirmation
        });

        assert.equal(order.status, "PLACED");
        assert.equal(order.total, 368);
    });

    await test("Order tracking works", async () => {
        assert.ok(order);

        const tracked = await call(a, "track_order", {
            order_id: order.id
        });

        assert.equal(tracked.id, order.id);
    });

    await test("Order cancellation works", async () => {
        assert.ok(order);

        const cancelled = await call(a, "cancel_order", {
            order_id: order.id
        });

        assert.equal(cancelled.status, "CANCELLED");
    });

    await test("Used confirmation cannot be reused", async () => {
        await call(a, "add_to_cart", {
            dish_id: "D0827",
            quantity: 1
        });

        await reject(
            a,
            "place_order",
            { confirmation_id: usedConfirmation },
            /already used/i
        );
    });

    await test("High-value order requires extra approval", async () => {
        await call(a, "add_to_cart", {
            dish_id: "D0827",
            action: "set",
            quantity: 12
        });

        const preview = await call(a, "preview_order");

        assert.ok(preview.total > 2000);
        assert.equal(
            preview.extra_confirmation_required,
            true
        );

        await reject(
            a,
            "place_order",
            { confirmation_id: preview.confirmation_id },
            /additional confirmation/i
        );
    });

} finally {
    await a.close();
    await b.close();
}

const passed = results.filter(item => item.passed).length;

const report = {
    passed,
    total: results.length,
    failed: results.length - passed,
    results
};

fs.writeFileSync(
    new URL("../evals/smoke-results.json", import.meta.url),
    JSON.stringify(report, null, 2)
);

console.log("\nFINAL SAFETY TEST REPORT");
console.log(JSON.stringify(report, null, 2));

if (report.failed > 0) {
    process.exitCode = 1;
}
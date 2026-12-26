import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import {
    StreamableHTTPServerTransport
} from "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { z } from "zod";

import {
    searchRestaurants,
    getMenu
} from "./catalog.js";

import {
    addToCart,
    viewCart,
    cartInputSchema
} from "./cart.js";

import {
    previewOrder,
    placeOrder,
    trackOrder,
    cancelOrder,
    previewSchema,
    placeSchema
} from "./orders.js";

// INPUT SCHEMAS

const filtersSchema = z.object({
    query: z.string().optional(),
    cuisine: z.string().optional(),
    diet: z.enum([
        "veg", "jain", "eggetarian", "nonveg"
    ]).optional(),
    veg_only: z.boolean().optional(),
    max_price: z.number().positive().optional(),
    min_rating: z.number().min(0).max(5).optional(),
    max_eta: z.number().positive().optional(),
    spice_min: z.number().min(0).max(5).optional(),
    spice_max: z.number().min(0).max(5).optional(),
    exclude_allergens: z.array(z.string()).optional()
});

const orderIdSchema = z.object({
    order_id: z.string().uuid()
});

// OUTPUT SCHEMAS

const dishSchema = z.object({
    id: z.string(),
    restaurant_id: z.string(),
    name: z.string(),
    price: z.number(),
    veg_type: z.string(),
    jain_friendly: z.boolean(),
    allergens: z.array(z.string()),
    spice_level: z.number(),
    eta_minutes: z.number()
});

const cartItemSchema = z.object({
    dish_id: z.string(),
    name: z.string(),
    quantity: z.number(),
    price: z.number(),
    subtotal: z.number(),
    allergens: z.array(z.string()),
    veg_type: z.string(),
    jain_friendly: z.boolean(),
    restaurant_id: z.string()
});

const cartSchema = z.object({
    items: z.array(cartItemSchema),
    total: z.number(),
    version: z.number(),
    budget: z.number().optional(),
    budget_exceeded: z.boolean(),
    requires_extra_confirmation: z.boolean().optional()
});

const orderSchema = z.object({
    id: z.string(),
    status: z.string(),
    total: z.number(),
    items: z.array(cartItemSchema),
    created_at: z.string()
});

// CREATE MCP SERVER PER REQUEST

export function createMcpServer(profile) {
    const server = new McpServer({
        name: "Twiggy Genie",
        version: "1.0.0"
    });

    function register(name, description, input, output, execute) {
        server.registerTool(
            name,
            {
                description,
                inputSchema: input.shape,
                outputSchema: output.shape
            },
            async args => {
                try {
                    const result = await execute(args);

                    output.parse(result);

                    return {
                        content: [{
                            type: "text",
                            text: JSON.stringify(result)
                        }],
                        structuredContent: output.parse(result)
                    };
                } catch (error) {
                    return {
                        isError: true,
                        content: [{
                            type: "text",
                            text: error.message
                        }]
                    };
                }
            }
        );
    }

    register(
        "search_restaurants",
        "Search open restaurants and safe dishes using diet, allergens, price, cuisine, spice and ETA filters.",
        filtersSchema,
        z.object({
            restaurants: z.array(z.object({
                id: z.string(),
                name: z.string(),
                cuisine: z.string(),
                rating: z.number(),
                dishes: z.array(dishSchema)
            }))
        }),
        async args => ({
            restaurants: await searchRestaurants(profile, args)
        })
    );

    register(
        "get_menu",
        "Get safe available menu items for a restaurant.",
        filtersSchema.extend({
            restaurant_id: z.string()
        }),
        z.object({
            dishes: z.array(dishSchema)
        }),
        async args => ({
            dishes: await getMenu(
                profile,
                args.restaurant_id,
                args
            )
        })
    );

    register(
        "add_to_cart",
        "Add, set quantity, remove or clear cart items. Enforces dietary restrictions and allergens. Pass the user's requested maximum total.",
        cartInputSchema,
        cartSchema,
        args => addToCart(profile, args)
    );

    register(
        "view_cart",
        "View current cart, total price and budget warnings.",
        z.object({}),
        cartSchema,
        () => viewCart(profile)
    );

    register(
        "preview_order",
        "Preview the order before asking the user to confirm. Set additional approval flags only after explicit user approval.",
        previewSchema,
        z.object({
            confirmation_id: z.string(),
            expires_at: z.string(),
            items: z.array(cartItemSchema),
            total: z.number(),
            ready_to_confirm: z.boolean(),
            budget_approval_required: z.boolean(),
            extra_confirmation_required: z.boolean(),
            message: z.string()
        }),
        args => previewOrder(profile, args)
    );

    register(
        "place_order",
        "Place an order ONLY after explicit user confirmation of the latest preview. Requires a valid confirmation ID.",
        placeSchema,
        orderSchema,
        args => placeOrder(profile, args)
    );

    register(
        "track_order",
        "Track an order belonging to the current user.",
        orderIdSchema,
        orderSchema,
        args => trackOrder(profile, args.order_id)
    );

    register(
        "cancel_order",
        "Cancel the current user's order if still eligible.",
        orderIdSchema,
        orderSchema,
        args => cancelOrder(profile, args.order_id)
    );

    return server;
}

// STREAMABLE HTTP TRANSPORT

export async function handleMcp(req, res) {
    const server = createMcpServer(req.profile);

    const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true
    });

    res.on("close", () => {
        transport.close();
        server.close();
    });

    try {
        await server.connect(transport);

        await transport.handleRequest(
            req,
            res,
            req.body
        );
    } catch (error) {
        console.error("MCP error:", error.message);

        if (!res.headersSent) {
            res.status(500).json({
                error: "MCP server error"
            });
        }
    }
}

import { z } from "zod";
import { supabase } from "./db.js";

import {
    dishAllowed,
    deliveryETA,
    dietAllowed,
    allergenAllowed
} from "./catalog.js";

export const cartInputSchema = z.object({
    dish_id: z.string().optional(),

    replacement_dish_id: z.string().optional(),

    expected_version: z.number().int().min(0).optional(),

    quantity: z.number().int().min(0).max(99).default(1),

    action: z.enum([
        "add",
        "set",
        "remove",
        "clear",
        "replace"
    ]).default("add"),

    max_total: z.number().positive().optional(),

    diet: z.enum([
        "veg", "jain", "eggetarian", "nonveg"
    ]).optional(),

    exclude_allergens: z.array(z.string()).default([]),

    max_eta: z.number().positive().optional(),

    spice_min: z.number().min(0).max(5).optional(),

    spice_max: z.number().min(0).max(5).optional()
});

// CREATE OR FETCH USER'S CART

export async function readCart(profile) {
    const { error: createError } = await supabase
        .from("carts")
        .upsert(
            { user_id: profile.id },
            {
                onConflict: "user_id",
                ignoreDuplicates: true
            }
        );

    if (createError) throw createError;

    const { data, error } = await supabase
        .from("carts")
        .select("*")
        .eq("user_id", profile.id)
        .single();

    if (error) throw error;

    return data;
}

// VALIDATE ITEMS AND CALCULATE TOTAL

export async function cartSnapshot(profile, items) {
    if (items.length === 0) {
        return {
            items: [],
            total: 0,
            budget_exceeded: false
        };
    }

    const ids = items.map(item => item.dish_id);

    const { data, error } = await supabase
        .from("dishes")
        .select(`
            *,
            restaurants!inner(
                id,
                name,
                city,
                lat,
                lng,
                is_open
            )
        `)
        .in("id", ids);

    if (error) throw error;

    const result = [];

    for (const item of items) {
        const dish = data.find(
            d => d.id === item.dish_id
        );

        if (!dish) {
            throw new Error("Dish not found");
        }

        const restaurant = dish.restaurants;

        if (!restaurant.is_open) {
            throw new Error("Restaurant is closed");
        }

        if (restaurant.city !== profile.city) {
            throw new Error(
                "Restaurant is outside your city"
            );
        }

        if (!dishAllowed(dish, profile)) {
            throw new Error(
                "Dish violates your diet or allergy restrictions"
            );
        }

        result.push({
            dish_id: dish.id,
            name: dish.name,
            restaurant_id: restaurant.id,
            restaurant_name: restaurant.name,
            quantity: item.quantity,
            price: dish.price,
            subtotal: dish.price * item.quantity,
            allergens: dish.allergens,
            veg_type: dish.veg_type,
            jain_friendly: dish.jain_friendly,
            spice_level: dish.spice_level,
            eta_minutes: deliveryETA(
                dish,
                restaurant,
                profile
            )
        });
    }

    const total = result.reduce(
        (sum, item) => sum + item.subtotal,
        0
    );

    return {
        items: result,
        total,
        budget: profile.budget,
        budget_exceeded: total > profile.budget,
        requires_extra_confirmation: total > 2000
    };
}

// VIEW CART

export async function viewCart(profile) {
    const cart = await readCart(profile);

    const snapshot = await cartSnapshot(
        profile,
        cart.items
    );

    return {
        ...snapshot,
        version: cart.version
    };
}

// ADD, UPDATE, REMOVE OR REPLACE ITEMS

export async function addToCart(profile, input) {
    const args = cartInputSchema.parse(input);

    const cart = await readCart(profile);

    if (
        args.expected_version != null &&
        args.expected_version !== cart.version
    ) {
        throw new Error(
            "Cart changed. Please retry."
        );
    }

    let items = cart.items.map(
        item => ({ ...item })
    );

    if (args.action === "clear") {
        items = [];

    } else if (args.action === "replace") {

        // Atomic replacement preserves the old quantity.

        if (!args.dish_id || !args.replacement_dish_id) {
            throw new Error(
                "Original and replacement dish IDs are required"
            );
        }

        if (args.dish_id === args.replacement_dish_id) {
            throw new Error(
                "Choose a different replacement dish"
            );
        }

        const original = items.find(
            item => item.dish_id === args.dish_id
        );

        if (!original) {
            throw new Error(
                "Original dish is not in your cart"
            );
        }

        const replacementQuantity = original.quantity;

        items = items.filter(
            item => item.dish_id !== args.dish_id
        );

        const replacement = items.find(
            item =>
                item.dish_id === args.replacement_dish_id
        );

        if (replacement) {
            replacement.quantity += replacementQuantity;
        } else {
            items.push({
                dish_id: args.replacement_dish_id,
                quantity: replacementQuantity
            });
        }

    } else {
        if (!args.dish_id) {
            throw new Error("Dish ID is required");
        }

        const existing = items.find(
            item => item.dish_id === args.dish_id
        );

        if (
            args.action === "remove" ||
            (
                args.action === "set" &&
                args.quantity === 0
            )
        ) {
            items = items.filter(
                item => item.dish_id !== args.dish_id
            );

        } else if (existing) {
            existing.quantity =
                args.action === "set"
                    ? args.quantity
                    : existing.quantity + args.quantity;

        } else {
            if (args.quantity === 0) {
                throw new Error(
                    "Quantity must be positive"
                );
            }

            items.push({
                dish_id: args.dish_id,
                quantity: args.quantity
            });
        }
    }

    if (items.some(
        item => item.quantity > 99 ||
            item.quantity < 1
    )) {
        throw new Error("Invalid item quantity");
    }

    // All validation happens before saving the cart.

    const snapshot = await cartSnapshot(
        profile,
        items
    );

    for (const item of snapshot.items) {
        if (
            args.max_eta != null &&
            item.eta_minutes > args.max_eta
        ) {
            throw new Error(
                "Delivery ETA exceeds requested limit"
            );
        }

        if (
            args.spice_min != null &&
            item.spice_level < args.spice_min
        ) {
            throw new Error(
                "Dish is less spicy than requested"
            );
        }

        if (
            args.spice_max != null &&
            item.spice_level > args.spice_max
        ) {
            throw new Error(
                "Dish is spicier than requested"
            );
        }

        if (
            args.diet &&
            !dietAllowed(item, args.diet)
        ) {
            throw new Error(
                "Requested diet violation"
            );
        }

        if (!allergenAllowed(
            item,
            args.exclude_allergens
        )) {
            throw new Error(
                "Requested allergen violation"
            );
        }
    }

    if (
        args.max_total != null &&
        snapshot.total > args.max_total
    ) {
        throw new Error(
            "Cart would exceed your requested budget"
        );
    }

    // Version-checked single database update.

    const { data, error } = await supabase
        .from("carts")
        .update({
            items,
            version: cart.version + 1,
            updated_at: new Date().toISOString()
        })
        .eq("user_id", profile.id)
        .eq("version", cart.version)
        .select()
        .maybeSingle();

    if (error) throw error;

    if (!data) {
        throw new Error(
            "Cart changed. Please retry."
        );
    }

    return {
        ...snapshot,
        version: data.version
    };
}
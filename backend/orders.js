import { z } from "zod";
import { supabase } from "./db.js";
import { viewCart } from "./cart.js";

export const previewSchema = z.object({
    approve_over_budget: z.boolean().default(false),
    approve_high_value: z.boolean().default(false)
});

export const placeSchema = z.object({
    confirmation_id: z.string().uuid()
});

// PREVIEW ORDER

export async function previewOrder(profile, input = {}) {
    const args = previewSchema.parse(input);

    const cart = await viewCart(profile);

    if (cart.items.length === 0) {
        throw new Error("Your cart is empty");
    }

    const needsBudgetApproval =
        cart.total > profile.budget &&
        !args.approve_over_budget;

    const needsExtraConfirmation =
        cart.total > 2000 &&
        !args.approve_high_value;

    const expiresAt = new Date(
        Date.now() + 5 * 60 * 1000
    ).toISOString();

    const { data, error } = await supabase
        .from("confirmations")
        .insert({
            user_id: profile.id,
            cart_version: cart.version,
            snapshot: {
                ...cart,
                budget_approved: !needsBudgetApproval
            },
            high_value_approved: !needsExtraConfirmation,
            expires_at: expiresAt
        })
        .select()
        .single();

    if (error) throw error;

    return {
        confirmation_id: data.id,
        expires_at: expiresAt,
        items: cart.items,
        total: cart.total,
        budget_approval_required: needsBudgetApproval,
        extra_confirmation_required: needsExtraConfirmation,
        ready_to_confirm:
            !needsBudgetApproval && !needsExtraConfirmation,
        message: needsBudgetApproval || needsExtraConfirmation
            ? "Explicit additional approval required"
            : "Please confirm your order"
    };
}

// PLACE ORDER

export async function placeOrder(profile, input) {
    const args = placeSchema.parse(input);

    // Recheck current diet, allergens and restaurant availability.
    const cart = await viewCart(profile);

    if (cart.items.length === 0) {
        throw new Error("Cart is empty");
    }

    const { data, error } = await supabase.rpc(
        "place_confirmed_order",
        {
            p_user_id: profile.id,
            p_confirmation_id: args.confirmation_id
        }
    );

    if (error) throw error;

    return Array.isArray(data) ? data[0] : data;
}

// ORDER STATUS SIMULATOR

function simulatedStatus(createdAt) {
    const seconds =
        (Date.now() - new Date(createdAt).getTime()) / 1000;

    if (seconds >= 120) return "DELIVERED";
    if (seconds >= 60) return "OUT_FOR_DELIVERY";
    if (seconds >= 35) return "PREPARING";
    if (seconds >= 15) return "ACCEPTED";

    return "PLACED";
}

// TRACK ORDER

export async function trackOrder(profile, orderId) {
    const { data: order, error } = await supabase
        .from("orders")
        .select("*")
        .eq("id", orderId)
        .eq("user_id", profile.id)
        .single();

    if (error || !order) {
        throw new Error("Order not found");
    }

    if (["CANCELLED", "DELIVERED"].includes(order.status)) {
        return order;
    }

    const nextStatus = simulatedStatus(order.created_at);

    if (nextStatus === order.status) {
        return order;
    }

    const { data, error: updateError } = await supabase
        .from("orders")
        .update({ status: nextStatus })
        .eq("id", orderId)
        .eq("user_id", profile.id)
        .eq("status", order.status)
        .select()
        .maybeSingle();

    if (updateError) throw updateError;

    if (!data) {
        return trackOrder(profile, orderId);
    }

    return data;
}

// CANCEL ORDER

export async function cancelOrder(profile, orderId) {
    const order = await trackOrder(profile, orderId);

    if (!["PLACED", "ACCEPTED"].includes(order.status)) {
        throw new Error(
            "Order can no longer be cancelled"
        );
    }

    const { data, error } = await supabase
        .from("orders")
        .update({ status: "CANCELLED" })
        .eq("id", orderId)
        .eq("user_id", profile.id)
        .in("status", ["PLACED", "ACCEPTED"])
        .select()
        .maybeSingle();

    if (error || !data) {
        throw new Error("Cancellation failed");
    }

    return data;
}
export async function recommendMildSwap(
    text,
    profile,
    constraints,
    currentCart,
    callTool
) {
    const match = text.match(
        /\b(?:swap|replace)\s+(.+?)\s+(?:for|with)\s+(.+)/i
    );

    if (
        !match ||
        !/\b(?:less spicy|milder|mild|not too spicy)\b/i.test(match[2])
    ) {
        return null;
    }

    if (!currentCart.items.length) {
        return {
            unavailable: true,
            reply: "Your cart is empty. Which dish would you like to order?"
        };
    }

    const words = value => value.toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(word =>
            word.length > 3
                ? word.replace(/s$/, "")
                : word
        );

    const ignored = new Set([
        "the", "my", "current", "one", "two",
        "both", "all", "dish", "item", "it",
        "in", "cart", "of"
    ]);

    const targetWords = words(match[1])
        .filter(word =>
            !ignored.has(word) &&
            !/^\d+$/.test(word)
        );

    const matches = currentCart.items.filter(item =>
        targetWords.every(word =>
            words(item.name).includes(word)
        )
    );

    if (matches.length !== 1) {
        return {
            unavailable: true,
            reply: "Which cart item should I replace with a milder dish?"
        };
    }

    const original = matches[0];

    const maxSpice = Math.min(
        constraints.spice_max ?? 2,
        original.spice_level - 1
    );

    if (!Number.isFinite(maxSpice) || maxSpice < 0) {
        return {
            unavailable: true,
            reply: "Your selected dish is already at the lowest spice level. Would you like another mild option?"
        };
    }

    const limit =
        constraints.max_total ?? profile.budget;

    const remaining =
        limit - (currentCart.total - original.subtotal);

    if (remaining <= 0) {
        return {
            unavailable: true,
            reply: "There is no budget remaining for a replacement. Would you like to change the quantity or budget?"
        };
    }

    const filters = {
        spice_max: maxSpice,
        exclude_allergens:
            constraints.exclude_allergens || []
    };

    if (constraints.diet) {
        filters.diet = constraints.diet;
    }

    if (constraints.max_eta != null) {
        filters.max_eta = constraints.max_eta;
    }

    const result = await callTool(
        "search_restaurants",
        {
            ...filters,
            max_price: remaining / original.quantity
        }
    );

    const candidates = result.restaurants.flatMap(
        restaurant => restaurant.dishes.map(dish => ({
            ...dish,
            cuisine: restaurant.cuisine
        }))
    ).filter(dish =>
        dish.id !== original.dish_id &&
        dish.spice_level <= maxSpice &&
        dish.price * original.quantity <= remaining
    );

    candidates.sort((a, b) =>
        Number(
            ["Desserts", "Street Food"].includes(a.cuisine)
        ) -
        Number(
            ["Desserts", "Street Food"].includes(b.cuisine)
        ) ||
        (b.rating || 0) - (a.rating || 0) ||
        a.price - b.price
    );

    if (!candidates.length) {
        return {
            unavailable: true,
            reply: "I couldn't find a milder replacement within your budget and dietary requirements. Your cart is unchanged. Would you like another option?"
        };
    }

    const cart = await callTool("add_to_cart", {
        action: "replace",
        dish_id: original.dish_id,
        replacement_dish_id: candidates[0].id,
        expected_version: currentCart.version,
        max_total: limit,
        ...filters
    });

    return { cart };
}
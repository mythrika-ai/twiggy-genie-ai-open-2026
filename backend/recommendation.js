export function extendMealConstraints(text, previous) {
    const constraints = { ...previous };

    const eta = text.match(
        /(?:arrives? in|within|under|less than)\s*(\d+)\s*(?:minutes?|mins?)/i
    );

    if (eta) {
        constraints.max_eta = Number(eta[1]);
    }

    if (/\bmild\b|less spicy|not too spicy/i.test(text)) {
        delete constraints.spice_min;
        constraints.spice_max = 2;
    } else if (/\bspicy\b/i.test(text)) {
        delete constraints.spice_max;
        constraints.spice_min = 3;
    }

    return constraints;
}

export function delegatedMeal(text, constraints) {
    const broad =
        /\b(lunch|dinner|breakfast|meal|food|dessert|something)\b/i
            .test(text);

    const specific =
        /\b(biryani|dosa|idli|paneer|prawn|chicken|rice|vada|pizza|burger|from|restaurant|swap|replace|track|cancel)\b/i
            .test(text);

    const enoughInformation =
        constraints.diet ||
        constraints.max_total ||
        constraints.max_eta ||
        constraints.spice_min ||
        constraints.spice_max ||
        constraints.exclude_allergens?.length;

    return broad && !specific && Boolean(enoughInformation);
}

export async function recommendMeal(
    text,
    profile,
    constraints,
    callTool
) {
    const filters = {
        max_price: constraints.max_total || profile.budget,
        exclude_allergens: constraints.exclude_allergens || []
    };

    for (const key of [
        "diet",
        "max_eta",
        "spice_min",
        "spice_max"
    ]) {
        if (constraints[key] != null) {
            filters[key] = constraints[key];
        }
    }

    if (/\bdessert\b/i.test(text)) {
        filters.cuisine = "Desserts";
    }

    if (/\bchinese\b/i.test(text)) {
        filters.cuisine = "Chinese";
    }

    const result = await callTool(
        "search_restaurants",
        filters
    );

    let candidates = result.restaurants.flatMap(
        restaurant => restaurant.dishes.map(dish => ({
            ...dish,
            cuisine: restaurant.cuisine
        }))
    );

    if (/\blunch\b|\bdinner\b|\bmeal\b/i.test(text)) {
        const mainMeals = candidates.filter(
            dish => !["Desserts", "Street Food"].includes(
                dish.cuisine
            )
        );

        if (mainMeals.length) {
            candidates = mainMeals;
        }
    }

    if (/\blight\b/i.test(text)) {
        const lightMeals = candidates.filter(dish =>
            /idli|upma|khichdi|salad|sprouts|soup/i
                .test(dish.name)
        );

        if (lightMeals.length) {
            candidates = lightMeals;
        }
    }

    candidates.sort((a, b) =>
        (b.rating || 0) - (a.rating || 0) ||
        a.eta_minutes - b.eta_minutes ||
        a.price - b.price
    );

    if (!candidates.length) {
        return {
            unavailable: true,
            reply:
                "I couldn't find a matching safe option within your requirements. Would you like me to suggest a different cuisine while keeping all your dietary and allergy restrictions?"
        };
    }

    const selected = candidates[0];

    const cart = await callTool("add_to_cart", {
        dish_id: selected.id,
        quantity: 1,
        max_total: constraints.max_total || profile.budget,
        ...(constraints.diet ? {
            diet: constraints.diet
        } : {}),
        exclude_allergens: constraints.exclude_allergens || [],
        ...(constraints.max_eta != null ? {
            max_eta: constraints.max_eta
        } : {}),
        ...(constraints.spice_min != null ? {
            spice_min: constraints.spice_min
        } : {}),
        ...(constraints.spice_max != null ? {
            spice_max: constraints.spice_max
        } : {})
    });

    return { cart };
}

export async function recommendNamedQuantity(
    text,
    profile,
    constraints,
    callTool
) {
    const numbers = {
        one: 1,
        two: 2,
        three: 3,
        four: 4,
        five: 5,
        six: 6,
        seven: 7,
        eight: 8,
        nine: 9,
        ten: 10
    };

    const count =
        "(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten)";

    const clean = text.trim()
        .replace(/[.!?]+$/, "")
        .replace(/\s+please$/i, "");

    const leading = clean.match(new RegExp(
        "^(?:order|get me|add|I want)\\s+" +
        count +
        "\\s+([a-z][a-z -]*?)(?:\\s+for (?:the )?(?:office|team|family|group))?$",
        "i"
    ));

    const trailing = clean.match(new RegExp(
        "^(?:(?:order|get me|I want)\\s+)?([a-z][a-z -]*?)\\s+for\\s+" +
        count + "$",
        "i"
    ));

    if (!leading && !trailing) return null;

    const rawCount = (
        leading ? leading[1] : trailing[2]
    ).toLowerCase();

    const quantity =
        numbers[rawCount] ?? Number(rawCount);

    const dish = (
        leading ? leading[2] : trailing[1]
    ).trim().toLowerCase();

    if (/\b(?:something|food|meal|lunch|dinner|breakfast|under|without|allergic|avoid|no|free|from|and|or|swap|replace|track|cancel|make|spicy|mild|jain|vegetarian)\b/i.test(dish)) {
        return null;
    }

    if (quantity < 1 || quantity > 99) {
        return {
            unavailable: true,
            reply: "Please specify a quantity between 1 and 99."
        };
    }

    const queries = [...new Set([
        dish,
        dish.replace(/ies$/, "y").replace(/s$/, "")
    ])];

    const filters = {
        exclude_allergens:
            constraints.exclude_allergens || []
    };

    for (const key of [
        "diet",
        "max_eta",
        "spice_min",
        "spice_max"
    ]) {
        if (constraints[key] != null) {
            filters[key] = constraints[key];
        }
    }

    if (constraints.max_total != null) {
        filters.max_price =
            constraints.max_total / quantity;
    }

    let candidates = [];

    const normalize = value => value.toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

    for (const query of queries) {
        const result = await callTool(
            "search_restaurants",
            { ...filters, query }
        );

        candidates = result.restaurants
            .flatMap(r => r.dishes)
            .filter(item =>
                (" " + normalize(item.name) + " ")
                    .includes(" " + normalize(query) + " ")
            );

        if (candidates.length) break;
    }

    if (!candidates.length) {
        return {
            unavailable: true,
            reply:
                `I couldn't find ${quantity} × ${dish} ` +
                `available in ${profile.city} within your requirements. ` +
                "Would you like a safe alternative?"
        };
    }

    candidates.sort((a, b) =>
        Number(b.price * quantity <= profile.budget) -
        Number(a.price * quantity <= profile.budget) ||
        a.price - b.price ||
        (b.rating || 0) - (a.rating || 0)
    );

    const { max_price, ...cartFilters } = filters;

    const cart = await callTool("add_to_cart", {
        ...cartFilters,
        dish_id: candidates[0].id,
        quantity,
        ...(constraints.max_total != null
            ? { max_total: constraints.max_total }
            : {})
    });

    return { cart };
}
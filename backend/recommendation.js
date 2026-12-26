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
    const broad = /\b(lunch|dinner|breakfast|meal|food|dessert|something)\b/i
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
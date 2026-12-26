import { supabase } from "./db.js";

const cityCoordinates = {
    Bengaluru: [12.9716, 77.5946],
    Mumbai: [19.0760, 72.8777],
    Delhi: [28.6139, 77.2090],
    Hyderabad: [17.3850, 78.4867],
    Chennai: [13.0827, 80.2707],
    Pune: [18.5204, 73.8567]
};

function normalizeAllergen(value) {
    const name = value.toLowerCase()
        .trim()
        .replace(/[\s-]+/g, "_");

    const aliases = {
        peanuts: "peanut",
        tree_nuts: "tree_nut",
        eggs: "egg",
        milk: "dairy",
        prawns: "shellfish",
        shrimp: "shellfish"
    };

    return aliases[name] || name;
}

// DIET GUARDRAIL

export function dietAllowed(dish, diet) {
    switch (diet) {
        case "jain":
            return dish.veg_type === "veg" &&
                dish.jain_friendly === true;

        case "veg":
            return dish.veg_type === "veg";

        case "eggetarian":
            return ["veg", "egg"].includes(dish.veg_type);

        case "nonveg":
            return true;

        default:
            return false;
    }
}

// ALLERGEN GUARDRAIL

export function allergenAllowed(dish, allergies = []) {
    const blocked = allergies.map(normalizeAllergen);

    return !(dish.allergens || []).some(
        allergen => blocked.includes(
            normalizeAllergen(allergen)
        )
    );
}

export function dishAllowed(dish, profile) {
    return dietAllowed(dish, profile.diet) &&
        allergenAllowed(dish, profile.allergens);
}

// DISTANCE AND DELIVERY ETA

export function deliveryETA(dish, restaurant, profile) {
    const fallback = cityCoordinates[profile.city];

    const userLat = profile.lat ?? fallback[0];
    const userLng = profile.lng ?? fallback[1];

    const radians = value => value * Math.PI / 180;

    const dLat = radians(restaurant.lat - userLat);
    const dLng = radians(restaurant.lng - userLng);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(radians(userLat)) *
        Math.cos(radians(restaurant.lat)) *
        Math.sin(dLng / 2) ** 2;

    const distance = 6371 * 2 *
        Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const travelMinutes = Math.ceil(distance / 20 * 60);

    return dish.prep_minutes + travelMinutes;
}

// FETCH CITY CATALOGUE

async function getCatalog(profile) {
    const { data, error } = await supabase
        .from("dishes")
        .select(`
            *,
            restaurants!inner(
                id,
                name,
                city,
                cuisine,
                lat,
                lng,
                rating,
                is_open
            )
        `)
        .eq("restaurants.city", profile.city);

    if (error) throw error;

    return data;
}

// FILTER DISHES

function matchesFilters(dish, profile, filters = {}) {
    const restaurant = dish.restaurants;

    if (!restaurant.is_open) return false;

    if (!dishAllowed(dish, profile)) return false;

    if (filters.diet &&
        !dietAllowed(dish, filters.diet)) {
        return false;
    }

    if (!allergenAllowed(
        dish,
        filters.exclude_allergens || []
    )) {
        return false;
    }

    if (filters.veg_only && dish.veg_type !== "veg") {
        return false;
    }

    if (filters.max_price != null &&
        dish.price > filters.max_price) {
        return false;
    }

    if (filters.min_rating != null &&
        restaurant.rating < filters.min_rating) {
        return false;
    }

    if (filters.max_eta != null &&
        deliveryETA(dish, restaurant, profile) >
        filters.max_eta) {
        return false;
    }

    if (filters.spice_min != null &&
        dish.spice_level < filters.spice_min) {
        return false;
    }

    if (filters.spice_max != null &&
        dish.spice_level > filters.spice_max) {
        return false;
    }

    if (filters.cuisine &&
        !restaurant.cuisine.toLowerCase().includes(
            filters.cuisine.toLowerCase()
        )) {
        return false;
    }

    if (filters.query) {
        const searchable = [
            dish.name,
            restaurant.name,
            restaurant.cuisine
        ].join(" ").toLowerCase();

        if (!searchable.includes(
            filters.query.trim().toLowerCase()
        )) {
            return false;
        }
    }

    return true;
}

function formatDish(dish, profile) {
    const { restaurants, ...item } = dish;

    return {
        ...item,
        eta_minutes: deliveryETA(
            dish,
            restaurants,
            profile
        )
    };
}

// SEARCH RESTAURANTS

export async function searchRestaurants(profile, filters = {}) {
    const catalogue = await getCatalog(profile);

    const matches = catalogue.filter(
        dish => matchesFilters(dish, profile, filters)
    );

    const grouped = new Map();

    for (const dish of matches) {
        const restaurant = dish.restaurants;

        if (!grouped.has(restaurant.id)) {
            grouped.set(restaurant.id, {
                id: restaurant.id,
                name: restaurant.name,
                cuisine: restaurant.cuisine,
                city: restaurant.city,
                rating: restaurant.rating,
                dishes: []
            });
        }

        grouped.get(restaurant.id)
            .dishes.push(formatDish(dish, profile));
    }

    return [...grouped.values()]
        .map(restaurant => ({
            ...restaurant,
            dishes: restaurant.dishes
                .sort((a, b) => a.price - b.price)
                .slice(0, 6)
        }))
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 20);
}

// GET MENU

export async function getMenu(profile, restaurantId, filters = {}) {
    const catalogue = await getCatalog(profile);

    return catalogue
        .filter(dish =>
            dish.restaurant_id === restaurantId &&
            matchesFilters(dish, profile, filters)
        )
        .map(dish => formatDish(dish, profile));
}
import fs from "node:fs";
import { supabase } from "./db.js";

const restaurants = JSON.parse(
    fs.readFileSync(
        new URL("../data/restaurants.json", import.meta.url),
        "utf8"
    )
);

const dishes = JSON.parse(
    fs.readFileSync(
        new URL("../data/dishes.json", import.meta.url),
        "utf8"
    )
);

async function seed() {
    const { error } = await supabase
        .from("restaurants")
        .upsert(restaurants);

    if (error) throw error;

    console.log("Restaurants imported:", restaurants.length);

    for (let i = 0; i < dishes.length; i += 500) {
        const batch = dishes.slice(i, i + 500);

        const { error } = await supabase
            .from("dishes")
            .upsert(batch);

        if (error) throw error;

        console.log("Dishes imported:", i + batch.length);
    }

    console.log("Dataset imported successfully!");
}

seed().catch(error => {
    console.error("Import failed:", error.message);
    process.exitCode = 1;
});
import express from "express";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { supabase } from "./db.js";

export const authRouter = express.Router();

function authClient() {
    return createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_PUBLISHABLE_KEY,
        {
            auth: {
                persistSession: false,
                autoRefreshToken: false
            }
        }
    );
}

const profileSchema = z.object({
    city: z.enum([
        "Bengaluru",
        "Mumbai",
        "Delhi",
        "Hyderabad",
        "Chennai",
        "Pune"
    ]),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
    allergens: z.array(z.string()).default([]),
    budget: z.number().int().positive().default(500),
    address: z.string().default(""),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional()
});

async function createProfile(userId, profile) {
    const { error } = await supabase
        .from("profiles")
        .upsert(
            { id: userId, ...profile },
            { onConflict: "id", ignoreDuplicates: true }
        );

    if (error) throw error;
}

// SIGN UP

authRouter.post("/auth/signup", async (req, res) => {
    try {
        const schema = profileSchema.extend({
            email: z.string().email(),
            password: z.string().min(8)
        });

        const { email, password, ...profile } =
            schema.parse(req.body);

        const { data, error } = await authClient()
            .auth.signUp({
                email,
                password,
                options: {
                    data: { profile }
                }
            });

        if (error) {
            return res.status(400).json({
                error: error.message
            });
        }

        if (data.session) {
            await createProfile(data.user.id, profile);
        }

        res.status(201).json({
            message: "Signup successful. Verify your email if required.",
            token: data.session?.access_token || null
        });

    } catch (error) {
        res.status(400).json({
            error: "Signup failed. Check your details."
        });
    }
});

// LOGIN

authRouter.post("/auth/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        const { data, error } = await authClient()
            .auth.signInWithPassword({ email, password });

        if (error) {
            return res.status(401).json({
                error: "Invalid login or unverified email"
            });
        }

        const profile = profileSchema.parse(
            data.user.user_metadata.profile
        );

        await createProfile(data.user.id, profile);

        res.json({
            token: data.session.access_token,
            userId: data.user.id
        });

    } catch (error) {
        res.status(400).json({
            error: "Login failed"
        });
    }
});

// COMPETITION EVALUATION TOKEN

authRouter.post("/eval/token", async (req, res) => {
    try {
        const profile = profileSchema.parse(req.body);

        const email =
            `eval-${randomUUID()}@example.com`;

        const password = randomUUID() + "Aa1!";

        const { data, error } = await supabase
            .auth.admin.createUser({
                email,
                password,
                email_confirm: true,
                user_metadata: { profile }
            });

        if (error) throw error;

        await createProfile(data.user.id, profile);

        const login = await authClient()
            .auth.signInWithPassword({ email, password });

        if (login.error) throw login.error;

        res.json({
            token: login.data.session.access_token
        });

    } catch (error) {
        console.error("Eval token error:", error.message);

        res.status(400).json({
            error: "Unable to create evaluation token"
        });
    }
});

// AUTHENTICATION MIDDLEWARE

export async function requireAuth(req, res, next) {
    try {
        const header = req.headers.authorization;

        if (!header?.startsWith("Bearer ")) {
            return res.status(401).json({
                error: "Bearer token required"
            });
        }

        const token = header.slice(7);

        const { data, error } = await authClient()
            .auth.getUser(token);

        if (error || !data.user) {
            return res.status(401).json({
                error: "Invalid or expired token"
            });
        }

        const { data: profile, error: profileError } =
            await supabase
                .from("profiles")
                .select("*")
                .eq("id", data.user.id)
                .single();

        if (profileError || !profile) {
            return res.status(403).json({
                error: "Profile unavailable"
            });
        }

        req.user = data.user;
        req.profile = profile;

        next();

    } catch (error) {
        res.status(401).json({
            error: "Authentication failed"
        });
    }
}

// VIEW PROFILE

authRouter.get("/profile", requireAuth, (req, res) => {
    res.json(req.profile);
});
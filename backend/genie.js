import express from "express";
import { requireAuth } from "./auth.js";
import { runGenie } from "./agent.js";

export const genieRouter = express.Router();

genieRouter.post("/chat", requireAuth, async (req, res) => {
    const { message, stream } = req.body;

    if (typeof message !== "string" || !message.trim()) {
        return res.status(400).json({
            error: "Message is required"
        });
    }

    if (message.length > 3000) {
        return res.status(400).json({
            error: "Message is too long"
        });
    }

    const token = req.headers.authorization.slice(7);

    if (stream) {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");

        res.flushHeaders();
    }

    function emit(event, data) {
        if (stream) {
            res.write(
                `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
            );
        }
    }

    try {
        const result = await runGenie(
            req.profile,
            token,
            message,
            emit
        );

        if (stream) {
            emit("final", result);
            res.end();
        } else {
            res.json(result);
        }

    } catch (error) {
        console.error("Genie error:", error.message);

        if (stream) {
            emit("error", { error: error.message });
            res.end();
        } else {
            res.status(400).json({
                error: error.message
            });
        }
    }
});
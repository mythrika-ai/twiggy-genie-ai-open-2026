import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { rateLimit } from "express-rate-limit";
import { fileURLToPath } from "node:url";

import {
    authRouter,
    requireAuth
} from "./auth.js";

import { commerceRouter } from "./commerce.js";
import { genieRouter } from "./genie.js";
import { handleMcp } from "./mcp.js";

dotenv.config();

const app = express();

app.disable("x-powered-by");

if (process.env.RENDER) {
    app.set("trust proxy", 1);
}

app.use(cors());
app.use(express.json({ limit: "64kb" }));

function limiter(limit) {
    return rateLimit({
        windowMs: 60 * 1000,
        limit,
        standardHeaders: "draft-7",
        legacyHeaders: false,
        message: {
            error: "Too many requests. Please try again shortly."
        }
    });
}

app.use("/api/eval/token", limiter(30));
app.use("/api/auth", limiter(15));
app.use("/api/chat", limiter(20));
app.use("/mcp", limiter(180));

app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
});

app.use("/api", authRouter);
app.use("/api", genieRouter);
app.use("/api", commerceRouter);

app.post("/mcp", requireAuth, handleMcp);

app.get("/mcp", requireAuth, (req, res) => {
    res.status(405).json({
        error: "Use POST for stateless MCP"
    });
});

app.delete("/mcp", requireAuth, (req, res) => {
    res.status(405).end();
});

app.use(express.static(
    fileURLToPath(new URL("./public", import.meta.url))
));

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Twiggy Genie running on port ${PORT}`);
    console.log("MCP server available at /mcp");
    console.log("Genie available at /api/chat");
});
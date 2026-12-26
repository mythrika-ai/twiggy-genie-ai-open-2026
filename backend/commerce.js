import express from "express";
import { requireAuth } from "./auth.js";
import { searchRestaurants, getMenu } from "./catalog.js";
import { addToCart, viewCart } from "./cart.js";
import {
    previewOrder,
    placeOrder,
    trackOrder,
    cancelOrder
} from "./orders.js";

export const commerceRouter = express.Router();

commerceRouter.use(requireAuth);

function handler(operation) {
    return async (req, res) => {
        try {
            res.json(await operation(req));
        } catch (error) {
            res.status(400).json({
                error: error.message
            });
        }
    };
}

commerceRouter.post(
    "/restaurants/search",
    handler(req => searchRestaurants(req.profile, req.body))
);

commerceRouter.get(
    "/restaurants/:id/menu",
    handler(req => getMenu(req.profile, req.params.id))
);

commerceRouter.post(
    "/cart/add",
    handler(req => addToCart(req.profile, req.body))
);

commerceRouter.get(
    "/cart",
    handler(req => viewCart(req.profile))
);

commerceRouter.post(
    "/orders/preview",
    handler(req => previewOrder(req.profile, req.body || {}))
);

commerceRouter.post(
    "/orders/place",
    handler(req => placeOrder(req.profile, req.body))
);

commerceRouter.get(
    "/orders/:id",
    handler(req => trackOrder(req.profile, req.params.id))
);

commerceRouter.post(
    "/orders/:id/cancel",
    handler(req => cancelOrder(req.profile, req.params.id))
);
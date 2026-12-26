CREATE TABLE restaurants (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    cuisine TEXT NOT NULL,
    description TEXT,
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    rating NUMERIC,
    open_hours TEXT,
    is_open BOOLEAN NOT NULL DEFAULT TRUE,
    price_band INTEGER
);

CREATE TABLE dishes (
    id TEXT PRIMARY KEY,
    restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
    name TEXT NOT NULL,
    veg_type TEXT NOT NULL
        CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
    jain_friendly BOOLEAN NOT NULL DEFAULT FALSE,
    spice_level INTEGER CHECK (spice_level BETWEEN 0 AND 5),
    allergens TEXT[] NOT NULL DEFAULT '{}',
    price INTEGER NOT NULL CHECK (price > 0),
    prep_minutes INTEGER NOT NULL,
    rating NUMERIC
);

CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    address TEXT,
    city TEXT NOT NULL,
    lat DOUBLE PRECISION,
    lng DOUBLE PRECISION,
    diet TEXT NOT NULL CHECK (
        diet IN ('veg', 'jain', 'eggetarian', 'nonveg')
    ),
    allergens TEXT[] NOT NULL DEFAULT '{}',
    budget INTEGER NOT NULL DEFAULT 500 CHECK (budget > 0),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE carts (
    user_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    items JSONB NOT NULL DEFAULT '[]',
    version BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE confirmations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    cart_version BIGINT NOT NULL,
    snapshot JSONB NOT NULL,
    high_value_approved BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ NOT NULL,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id),
    confirmation_id UUID NOT NULL UNIQUE REFERENCES confirmations(id),
    items JSONB NOT NULL,
    total INTEGER NOT NULL CHECK (total > 0),
    status TEXT NOT NULL DEFAULT 'PLACED' CHECK (
        status IN (
            'PLACED', 'ACCEPTED', 'PREPARING',
            'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'
        )
    ),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX restaurants_city_idx ON restaurants(city);
CREATE INDEX dishes_restaurant_idx ON dishes(restaurant_id);
CREATE INDEX orders_user_idx ON orders(user_id);
CREATE INDEX confirmations_user_idx ON confirmations(user_id);

ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE dishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE confirmations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON restaurants, dishes, profiles, carts,
    orders, confirmations FROM anon, authenticated;

GRANT ALL ON restaurants, dishes, profiles, carts,
    orders, confirmations TO service_role;

CREATE OR REPLACE FUNCTION public.place_confirmed_order(
    p_user_id UUID,
    p_confirmation_id UUID
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_cart public.carts%ROWTYPE;
    v_confirmation public.confirmations%ROWTYPE;
    v_profile public.profiles%ROWTYPE;
    v_order public.orders%ROWTYPE;
    v_total INTEGER;
BEGIN
    SELECT * INTO v_cart
    FROM public.carts
    WHERE user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Cart not found';
    END IF;

    SELECT * INTO v_confirmation
    FROM public.confirmations
    WHERE id = p_confirmation_id
      AND user_id = p_user_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid confirmation ID';
    END IF;

    IF v_confirmation.consumed_at IS NOT NULL THEN
        RAISE EXCEPTION 'Confirmation already used';
    END IF;

    IF v_confirmation.expires_at <= NOW() THEN
        RAISE EXCEPTION 'Confirmation expired';
    END IF;

    IF v_confirmation.cart_version <> v_cart.version THEN
        RAISE EXCEPTION 'Cart changed. Preview again';
    END IF;

    IF jsonb_array_length(v_cart.items) = 0 THEN
        RAISE EXCEPTION 'Cart is empty';
    END IF;

    SELECT * INTO v_profile
    FROM public.profiles
    WHERE id = p_user_id;

    v_total := (v_confirmation.snapshot->>'total')::INTEGER;

    IF v_total > 2000
       AND NOT v_confirmation.high_value_approved THEN
        RAISE EXCEPTION 'Additional confirmation required';
    END IF;

    IF v_total > v_profile.budget AND
       NOT COALESCE(
           (v_confirmation.snapshot->>'budget_approved')::BOOLEAN,
           FALSE
       ) THEN
        RAISE EXCEPTION 'Budget approval required';
    END IF;

    INSERT INTO public.orders (
        user_id,
        confirmation_id,
        items,
        total,
        status
    )
    VALUES (
        p_user_id,
        p_confirmation_id,
        v_confirmation.snapshot->'items',
        v_total,
        'PLACED'
    )
    RETURNING * INTO v_order;

    UPDATE public.confirmations
    SET consumed_at = NOW()
    WHERE id = p_confirmation_id;

    UPDATE public.carts
    SET items = '[]'::JSONB,
        version = version + 1,
        updated_at = NOW()
    WHERE user_id = p_user_id;

    RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION
public.place_confirmed_order(UUID, UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.place_confirmed_order(UUID, UUID)
TO service_role;
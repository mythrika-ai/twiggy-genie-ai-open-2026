const $ = id => document.getElementById(id);

let token = sessionStorage.getItem("twiggy_token");
let mode = "login";
let busy = false;
let pending = false;
let lastReply = "";
let trackingTimer = null;

// AUTHENTICATION

async function api(path, method = "GET", body = null) {
    const response = await fetch(path, {
        method,
        headers: {
            "Content-Type": "application/json",
            ...(token ? {
                Authorization: `Bearer ${token}`
            } : {})
        },
        ...(body ? {
            body: JSON.stringify(body)
        } : {})
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Request failed");
    }

    return data;
}

function changeMode(nextMode) {
    mode = nextMode;

    document.querySelectorAll("[data-mode]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.mode === mode
        );
    });

    $("credentials").classList.toggle(
        "hidden",
        mode === "demo"
    );

    $("preferences").classList.toggle(
        "hidden",
        mode === "login"
    );

    $("auth-submit").textContent = {
        login: "Log in",
        signup: "Create account",
        demo: "Start demo"
    }[mode];
}

document.querySelectorAll("[data-mode]").forEach(button => {
    button.addEventListener("click", () =>
        changeMode(button.dataset.mode)
    );
});

$("auth-form").addEventListener("submit", async event => {
    event.preventDefault();

    $("auth-submit").disabled = true;
    $("auth-status").textContent = "Please wait...";

    try {
        let result;

        const credentials = {
            email: $("email").value,
            password: $("password").value
        };

        const profile = {
            city: $("city").value,
            diet: $("diet").value,
            allergens: $("allergens").value
                .split(",")
                .map(value => value.trim())
                .filter(Boolean),
            budget: Number($("budget").value),
            address: $("address").value
        };

        if (mode === "login") {
            result = await api(
                "/api/auth/login",
                "POST",
                credentials
            );

        } else if (mode === "signup") {
            result = await api(
                "/api/auth/signup",
                "POST",
                { ...credentials, ...profile }
            );

        } else {
            result = await api(
                "/api/eval/token",
                "POST",
                profile
            );
        }

        if (result.token) {
            token = result.token;
            sessionStorage.setItem("twiggy_token", token);

            await showWorkspace();
        } else {
            $("auth-status").textContent =
                result.message || "Check your email.";
        }

    } catch (error) {
        $("auth-status").textContent = error.message;
    } finally {
        $("auth-submit").disabled = false;
    }
});

// WORKSPACE

async function showWorkspace() {
    const profile = await api("/api/profile");

    $("auth-screen").classList.add("hidden");
    $("workspace").classList.remove("hidden");
    $("logout").classList.remove("hidden");

    $("profile-details").textContent =
        `📍 ${profile.city}\n` +
        `Diet: ${profile.diet}\n` +
        `Budget: ₹${profile.budget}\n` +
        `Allergens: ${profile.allergens.join(", ") || "None"}`;

    $("messages").replaceChildren();

    addMessage(
        "assistant",
        `Hello! I'm Genie, your AI food assistant in ${profile.city}. What are you craving today?`
    );

    renderCart(await api("/api/cart"));
}

$("logout").addEventListener("click", () => {
    sessionStorage.removeItem("twiggy_token");

    if (trackingTimer) {
        clearInterval(trackingTimer);
    }

    location.reload();
});

// CHAT MESSAGES

function scrollDown() {
    $("messages").scrollTop = $("messages").scrollHeight;
}

function addMessage(role, text) {
    const node = document.createElement("div");

    node.className = `message ${role}`;
    node.textContent = text;

    $("messages").appendChild(node);

    scrollDown();

    return node;
}

// LIVE CART

function renderCart(cart) {
    const container = $("cart-items");

    container.replaceChildren();

    if (!cart.items?.length) {
        const empty = document.createElement("p");
        empty.textContent = "Your cart is empty.";
        empty.style.color = "#777973";

        container.appendChild(empty);
    }

    for (const item of cart.items || []) {
        const row = document.createElement("div");

        row.className = "cart-item";

        const title = document.createElement("strong");
        title.textContent =
            `${item.quantity} × ${item.name}`;

        const details = document.createElement("small");
        details.textContent =
            `${item.restaurant_name || ""} · ₹${item.subtotal}`;

        const eta = document.createElement("small");
        eta.textContent = item.eta_minutes != null
            ? `Delivery estimate: ${item.eta_minutes} min`
            : "";

        row.append(title, details, eta);

        container.appendChild(row);
    }

    $("cart-total").textContent = `₹${cart.total || 0}`;

    $("cart-warning").textContent = cart.budget_exceeded
        ? "Cart exceeds your default budget."
        : "";

    updateConfirmButtons();
}

function updateConfirmButtons() {
    $("confirm").disabled = !pending || busy;

    $("reject").classList.toggle("hidden", !pending);
    $("reject").disabled = busy;
}

// ORDER TRACKING

function renderOrder(order) {
    $("order-panel").classList.remove("hidden");

    $("order-id").textContent =
        `Order #${order.id.slice(0, 8).toUpperCase()}`;

    const steps = [
        "PLACED",
        "ACCEPTED",
        "PREPARING",
        "OUT_FOR_DELIVERY",
        "DELIVERED"
    ];

    $("order-progress").replaceChildren();

    if (order.status === "CANCELLED") {
        const cancelled = document.createElement("p");
        cancelled.textContent = "Order cancelled";
        $("order-progress").appendChild(cancelled);
        return;
    }

    const current = steps.indexOf(order.status);

    steps.forEach((step, index) => {
        const node = document.createElement("div");

        node.className =
            "order-step" + (index <= current ? " done" : "");

        node.textContent =
            `${index <= current ? "✓" : "○"} ${step.replaceAll("_", " ")}`;

        $("order-progress").appendChild(node);
    });
}

function startTracking(order) {
    renderOrder(order);

    clearInterval(trackingTimer);

    trackingTimer = setInterval(async () => {
        try {
            const updated = await api(`/api/orders/${order.id}`);

            renderOrder(updated);

            if (["DELIVERED", "CANCELLED"].includes(updated.status)) {
                clearInterval(trackingTimer);
            }
        } catch (error) {
            console.error(error.message);
        }
    }, 8000);
}

// STREAMING CHAT

async function sendMessage(text) {
    if (!text.trim() || busy) return;

    busy = true;
    pending = false;

    $("send").disabled = true;
    $("message").value = "";

    updateConfirmButtons();

    addMessage("user", text);

    const replyNode = addMessage(
        "assistant",
        "Genie is working..."
    );

    let draft = "";
    let finalReceived = false;

    const traceNodes = new Map();

    try {
        const response = await fetch("/api/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                message: text,
                stream: true
            })
        });

        if (!response.ok) {
            const error = await response.json();

            throw new Error(error.error || "Chat failed");
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();

        let buffer = "";

        function handleEvent(block) {
            const event = block
                .split("\n")
                .find(line => line.startsWith("event:"))
                ?.slice(6)
                .trim();

            const raw = block
                .split("\n")
                .find(line => line.startsWith("data:"))
                ?.slice(5)
                .trim();

            if (!event || !raw) return;

            const data = JSON.parse(raw);

            if (event === "delta") {
                draft += data.text;
                replyNode.textContent = draft;
            }

            if (event === "trace") {
                let node = traceNodes.get(data.tool);

                if (!node || data.status === "running") {
                    node = document.createElement("div");

                    traceNodes.set(data.tool, node);

                    $("messages").insertBefore(node, replyNode);
                }

                node.className = `trace ${data.status}`;

                const symbol = {
                    running: "◷",
                    completed: "✓",
                    failed: "!"
                }[data.status];

                node.textContent =
                    `${symbol} MCP · ${data.tool} · ${data.status}`;
            }

            if (event === "cart") {
                renderCart(data);
            }

            if (event === "final") {
                finalReceived = true;

                replyNode.textContent = data.reply;
                lastReply = data.reply;
                pending = Boolean(data.pending);

                if (data.cart) {
                    renderCart(data.cart);
                }

                $("confirm").textContent =
                    data.preview && !data.preview.ready_to_confirm
                        ? "Approve higher amount"
                        : "Confirm order";

                if (data.order) {
                    startTracking(data.order);
                }
            }

            if (event === "error") {
                throw new Error(data.error);
            }

            scrollDown();
        }

        while (true) {
            const { done, value } = await reader.read();

            if (done) break;

            buffer += decoder.decode(value, {
                stream: true
            });

            const blocks = buffer.split("\n\n");

            buffer = blocks.pop();

            blocks.forEach(handleEvent);
        }

        if (!finalReceived) {
            throw new Error("The chat stream ended unexpectedly.");
        }

    } catch (error) {
        replyNode.textContent = `Sorry, ${error.message}`;
    } finally {
        busy = false;
        $("send").disabled = false;

        updateConfirmButtons();
        scrollDown();
    }
}

$("chat-form").addEventListener("submit", event => {
    event.preventDefault();
    sendMessage($("message").value.trim());
});

$("confirm").addEventListener("click", () => {
    sendMessage("YES");
});

$("reject").addEventListener("click", () => {
    sendMessage("NO");
});

document.querySelectorAll(".suggestion").forEach(button => {
    button.addEventListener("click", () =>
        sendMessage(button.textContent.trim())
    );
});

// VOICE INPUT

$("voice").addEventListener("click", () => {
    const Recognition =
        window.SpeechRecognition ||
        window.webkitSpeechRecognition;

    if (!Recognition) {
        alert("Voice input is not supported by this browser.");
        return;
    }

    const recognition = new Recognition();

    recognition.lang = "en-IN";
    recognition.interimResults = false;

    recognition.onresult = event => {
        $("message").value =
            event.results[0][0].transcript;
    };

    recognition.onerror = () => {
        alert("Could not recognize your voice. Try again.");
    };

    recognition.start();
});

// VOICE OUTPUT

$("speak").addEventListener("click", () => {
    if (lastReply && "speechSynthesis" in window) {
        speechSynthesis.cancel();

        const utterance =
            new SpeechSynthesisUtterance(lastReply);

        utterance.lang = "en-IN";

        speechSynthesis.speak(utterance);
    }
});

// RESTORE SESSION

if (token) {
    showWorkspace().catch(() => {
        sessionStorage.removeItem("twiggy_token");
        token = null;
    });
}
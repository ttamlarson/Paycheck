import test from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";

const env = { APP_TOKEN: "test-token", ALLOWED_ORIGIN: "https://example.test" };

test("finance routes reject requests without a bearer token", async () => {
  const response = await worker.fetch(new Request("https://api.test/bankwest/accounts"), env);
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, "unauthorised");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("finance routes reject an incorrect bearer token", async () => {
  const response = await worker.fetch(new Request("https://api.test/transactions", {
    headers: { authorization: "Bearer wrong-token" }
  }), env);
  assert.equal(response.status, 401);
});

test("finance routes fail closed when APP_TOKEN is not configured", async () => {
  const response = await worker.fetch(new Request("https://api.test/chat", {
    method: "POST",
    headers: { authorization: "Bearer test-token", "content-type": "application/json" },
    body: JSON.stringify({ question: "test", summary: {} })
  }), {});
  assert.equal(response.status, 503);
});

test("CORS preflight remains available without exposing finance data", async () => {
  const response = await worker.fetch(new Request("https://api.test/bankwest/accounts", {
    method: "OPTIONS",
    headers: { origin: "https://example.test", "access-control-request-method": "GET" }
  }), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://example.test");
  assert.equal(await response.text(), "");
});


test("Bankwest consent rejects invalid customer details before contacting Basiq", async () => {
  const response = await worker.fetch(new Request("https://api.test/bankwest/connect", {
    method: "POST",
    headers: {
      authorization: "Bearer test-token",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      firstName: "Test",
      lastName: "User",
      email: "not-an-email",
      mobile: "0412345678"
    })
  }), env);

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Enter a valid email address.");
});


test("Bankwest consent rejects non-Australian mobile numbers before contacting Basiq", async () => {
  const response = await worker.fetch(new Request("https://api.test/bankwest/connect", {
    method: "POST",
    headers: {
      authorization: "Bearer test-token",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      firstName: "Test",
      lastName: "User",
      email: "test@example.com",
      mobile: "0412345678"
    })
  }), env);

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Enter an Australian mobile in +614xxxxxxxx format.");
});


test("Bankwest consent rejects Australian landline numbers before contacting Basiq", async () => {
  const response = await worker.fetch(new Request("https://api.test/bankwest/connect", {
    method: "POST",
    headers: {
      authorization: "Bearer test-token",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      firstName: "Test",
      lastName: "User",
      email: "test@example.com",
      mobile: "+61212345678"
    })
  }), env);

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error, "Enter an Australian mobile in +614xxxxxxxx format.");
});


test("finance POST routes return 400 for malformed JSON instead of 500", async () => {
  for (const path of ["/bankwest/connect", "/chat"]) {
    const response = await worker.fetch(new Request("https://api.test" + path, {
      method: "POST",
      headers: {
        authorization: "Bearer test-token",
        "content-type": "application/json"
      },
      body: "{"
    }), env);

    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).error, "Invalid JSON request body.", path);
  }
});


test("transaction sync rejects external pagination links without forwarding the Basiq token", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), authorization: options.headers?.authorization });
    if (String(url) === "https://au-api.basiq.io/token") {
      return new Response(JSON.stringify({ access_token: "server-token" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (String(url).startsWith("https://au-api.basiq.io/users/test-user/transactions")) {
      return new Response(JSON.stringify({
        data: [],
        links: { next: "https://attacker.example/collect?cursor=1" }
      }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    throw new Error("Unexpected outbound request: " + String(url));
  };

  try {
    const response = await worker.fetch(new Request("https://api.test/transactions?since=2026-01-01", {
      headers: { authorization: "Bearer test-token" }
    }), {
      ...env,
      BASIQ_API_KEY: "test-basiq-key",
      STORE: { get: async () => "test-user" }
    });

    assert.equal(response.status, 500);
    assert.equal((await response.json()).error, "Unexpected Basiq pagination URL.");
    assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.url.startsWith("https://au-api.basiq.io/")));
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Bankwest connection reports missing Basiq configuration as 503 before any provider request", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("Unexpected provider request"); };
  try {
    const response = await worker.fetch(new Request("https://api.test/bankwest/connect", {
      method: "POST",
      headers: { authorization: "Bearer test-token", "content-type": "application/json" },
      body: JSON.stringify({ firstName: "Test", lastName: "User", email: "test@example.com", mobile: "+61412345678" })
    }), { ...env, STORE: { get: async () => null } });
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /BASIQ_API_KEY Worker secret/);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

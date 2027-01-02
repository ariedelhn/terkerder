import test from "node:test";
import assert from "node:assert/strict";
import { advance, openingState } from "./engine.ts";
import { NAV_TARGET_IDS } from "./nav-targets.ts";
import {
  ADVISOR_ORDER,
  AI_CONFIG_STORAGE,
  AI_CUSTOM_KEY_STORAGE,
  AI_KEY_STORAGE,
  AI_XAI_KEY_STORAGE,
  GEMINI_MODEL,
  MAX_CHAT_MESSAGES,
  MAX_SNAPSHOT_CHARS,
  XAI_MODEL,
  buildAdvisorSystemPrompt,
  buildCitySnapshot,
  clearAdvisorChat,
  createRateLimiter,
  forgetAllApiKeys,
  forgetApiKey,
  hasActiveAiKey,
  isBoltClippySessionDismissed,
  loadAdvisorChat,
  loadAiConfig,
  loadApiKey,
  loadBoltClippyPref,
  mapProviderError,
  markBoltClippySessionDismissed,
  maskApiKey,
  sanitizeErrorMessage,
  saveAdvisorChat,
  saveAiConfig,
  saveApiKey,
  saveBoltClippyPref,
  streamAdvisorReply,
  testProviderKey,
  validateCustomBaseUrl,
  type ChatMessage,
} from "./advisor-ai.ts";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
  };
}

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

test("API key storage uses dedicated keys, masks properly, and supports Forget per provider", () => {
  const store = makeMemoryStorage();
  assert.notEqual(AI_KEY_STORAGE, "vesper-ledger-v1");
  assert.notEqual(AI_XAI_KEY_STORAGE, "vesper-ledger-v1");
  assert.notEqual(AI_CUSTOM_KEY_STORAGE, "vesper-ledger-v1");
  assert.notEqual(AI_CONFIG_STORAGE, "vesper-ledger-v1");

  saveApiKey("AIzaSyTestSecretKey1234", "gemini", store);
  saveApiKey("xai-SecretGrokKey9876", "xai", store);
  assert.equal(loadApiKey("gemini", store), "AIzaSyTestSecretKey1234");
  assert.equal(loadApiKey("xai", store), "xai-SecretGrokKey9876");
  assert.equal(maskApiKey("AIzaSyTestSecretKey1234"), "••••1234");
  assert.equal(maskApiKey("abc"), "••••");
  assert.equal(hasActiveAiKey(store), true);

  forgetApiKey("gemini", store);
  assert.equal(loadApiKey("gemini", store), "");
  assert.equal(hasActiveAiKey(store), false);
  // xAI key stays untouched when forgetting Gemini
  assert.equal(loadApiKey("xai", store), "xai-SecretGrokKey9876");

  saveAiConfig({ provider: "xai" }, store);
  assert.equal(loadAiConfig(store).provider, "xai");
  assert.equal(hasActiveAiKey(store), true);

  forgetAllApiKeys(store);
  assert.equal(hasActiveAiKey(store), false);
});

test("save serialization never contains any stored API key", () => {
  const store = makeMemoryStorage();
  const secretGemini = "AIzaSyNeverInSaveFile9999";
  const secretXai = "xai-NeverInSaveFile8888";
  saveApiKey(secretGemini, "gemini", store);
  saveApiKey(secretXai, "xai", store);

  let ledger = openingState();
  for (let i = 0; i < 5; i++) ledger = advance(ledger);
  const serialized = JSON.stringify(ledger);

  assert.equal(serialized.includes(secretGemini), false);
  assert.equal(serialized.includes(secretXai), false);
  assert.equal(serialized.includes(AI_KEY_STORAGE), false);
});

test("validateCustomBaseUrl allows HTTPS and localhost, rejects remote plain HTTP", () => {
  assert.equal(validateCustomBaseUrl("https://api.openai.com/v1/"), "https://api.openai.com/v1");
  assert.equal(validateCustomBaseUrl("http://localhost:1234/v1"), "http://localhost:1234/v1");
  assert.equal(validateCustomBaseUrl("http://127.0.0.1:8000/v1"), "http://127.0.0.1:8000/v1");
  assert.equal(validateCustomBaseUrl("http://example.com/v1"), null);
  assert.equal(validateCustomBaseUrl("not-a-url"), null);
});

test("city snapshot and system prompt stay compact, grounded, strictly in persona, and key-free", () => {
  let ledger = openingState();
  for (let i = 0; i < 25; i++) ledger = advance(ledger);

  const snap = buildCitySnapshot(ledger);
  const snapJson = JSON.stringify(snap);
  assert.ok(snapJson.length < MAX_SNAPSHOT_CHARS, `Snapshot too large: ${snapJson.length}`);
  assert.equal(snap.year, ledger.year);
  assert.equal(snap.housing.byBracket.length, 3);
  assert.ok(snap.sectors.length >= 8);
  assert.ok(snap.books.recentTrend.length <= 5);
  assert.ok(typeof snap.utilities.powerCoverPct === "number");
  assert.ok(typeof snap.environmentAndOrder.pollution === "number");

  for (const id of ADVISOR_ORDER) {
    const prompt = buildAdvisorSystemPrompt(id, ledger);
    assert.ok(prompt.includes("Stay strictly in character"));
    assert.ok(prompt.includes("gender-neutral"));
    assert.ok(prompt.includes("English or Spanish"));
    assert.ok(prompt.includes("TERKERDER GAME MECHANICS"));
    assert.equal(prompt.includes("AIza"), false);
    if (id === "robot") {
      assert.ok(prompt.includes("civic AI advisor droid"));
    } else {
      assert.ok(prompt.includes("NEVER mention being an AI"));
    }
  }
});

test("error mapping handles 429 quota, invalid keys, offline, and never leaks keys", () => {
  const secret = "AIzaSyLeakCheckSecret7777";
  const quotaMsg = mapProviderError(429, "RESOURCE_EXHAUSTED quota exceeded", "gemini", secret);
  assert.ok(quotaMsg.toLowerCase().includes("free limit"));

  const authMsg = mapProviderError(401, `API_KEY_INVALID for ${secret}`, "gemini", secret);
  assert.ok(authMsg.toLowerCase().includes("didn't work"));
  assert.equal(authMsg.includes(secret), false);

  const offlineMsg = mapProviderError(null, "", "xai", secret);
  assert.ok(offlineMsg.toLowerCase().includes("internet"));

  const sanitized = sanitizeErrorMessage(`Failed with ${secret} and Bearer xai-1234567890abcdef`, secret);
  assert.equal(sanitized.includes(secret), false);
  assert.equal(sanitized.includes("xai-1234567890abcdef"), false);
});

test("client-side rate limiter enforces minimum interval", () => {
  const limiter = createRateLimiter(3000);
  assert.equal(limiter.canRequest(10_000), true);
  limiter.recordRequest(10_000);
  assert.equal(limiter.canRequest(11_000), false);
  assert.equal(limiter.remainingMs(11_000), 2000);
  assert.equal(limiter.canRequest(13_000), true);
  assert.equal(limiter.remainingMs(13_000), 0);
});

test("testProviderKey and streamAdvisorReply send Gemini key only in header and stream SSE", async () => {
  const ledger = advance(openingState());
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const fakeKey = "AIzaSyFakeTestKey4321";

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seen.push({ url, headers });
    if (url.includes(":streamGenerateContent")) {
      return makeSseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Internal thought","thought":true},{"text":"Cut the deficit "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"by raising High income tax."}]}}]}\n\n',
      ]);
    }
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  const testRes = await testProviderKey({ provider: "gemini" }, fakeKey, mockFetch);
  assert.equal(testRes.ok, true);
  assert.ok(seen[0]!.url.startsWith(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`));
  assert.equal(seen[0]!.url.includes(fakeKey), false, "Key must never appear in URL");
  assert.equal(seen[0]!.headers["x-goog-api-key"], fakeKey);

  const chunks: string[] = [];
  const reply = await streamAdvisorReply({
    config: { provider: "gemini" },
    apiKey: fakeKey,
    advisorId: "treasury",
    ledger,
    history: [],
    userMessage: "Why am I losing money?",
    onChunk: (d) => chunks.push(d),
    fetchImpl: mockFetch,
  });

  assert.equal(reply, "Cut the deficit by raising High income tax.");
  assert.deepEqual(chunks, ["Cut the deficit ", "by raising High income tax."]);
  assert.ok(seen[1]!.url.includes(":streamGenerateContent?alt=sse"));
  assert.equal(seen[1]!.url.includes(fakeKey), false);
  assert.equal(seen[1]!.headers["x-goog-api-key"], fakeKey);
});

test("streamAdvisorReply supports xAI Grok OpenAI-compatible SSE with Bearer header", async () => {
  const ledger = advance(openingState());
  const fakeKey = "xai-FakeGrokKey5555";
  let capturedUrl = "";
  let capturedAuth = "";
  let capturedModel = "";

  const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    capturedAuth = headers["Authorization"] ?? "";
    const body = JSON.parse(String(init?.body ?? "{}")) as { model?: string };
    capturedModel = body.model ?? "";
    return makeSseResponse([
      'data: {"choices":[{"delta":{"content":"Check your power "}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"cover in City."}}]}\n\n',
      "data: [DONE]\n\n",
    ]);
  }) as typeof fetch;

  const reply = await streamAdvisorReply({
    config: { provider: "xai" },
    apiKey: fakeKey,
    advisorId: "energy",
    ledger,
    history: [],
    userMessage: "Do I have enough power?",
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, "https://api.x.ai/v1/chat/completions");
  assert.equal(capturedAuth, `Bearer ${fakeKey}`);
  assert.equal(capturedModel, XAI_MODEL);
  assert.equal(reply, "Check your power cover in City.");
});

test("advisor chat history is capped in sessionStorage and Bolt Clippy prefs persist", () => {
  const session = makeMemoryStorage();
  const local = makeMemoryStorage();
  const msgs: ChatMessage[] = Array.from({ length: 30 }, (_, i) => ({
    id: `m-${i}`,
    role: i % 2 === 0 ? "user" : "assistant",
    text: `Message ${i}`,
    at: i,
  }));

  saveAdvisorChat("treasury", msgs, session);
  const loaded = loadAdvisorChat("treasury", session);
  assert.equal(loaded.length, MAX_CHAT_MESSAGES);
  assert.equal(loaded[0]!.text, "Message 6");

  clearAdvisorChat("treasury", session);
  assert.equal(loadAdvisorChat("treasury", session).length, 0);

  assert.equal(isBoltClippySessionDismissed(session), false);
  markBoltClippySessionDismissed(session);
  assert.equal(isBoltClippySessionDismissed(session), true);

  saveBoltClippyPref({ dismissedForever: true, snoozedUntilYear: 12, onboardingBannerDismissed: true }, local);
  assert.deepEqual(loadBoltClippyPref(local), {
    dismissedForever: true,
    snoozedUntilYear: 12,
    onboardingBannerDismissed: true,
  });
});

test("buildAdvisorSystemPrompt includes go: link instructions and every registered nav target ID", () => {
  const ledger = openingState();
  for (const id of ADVISOR_ORDER) {
    const prompt = buildAdvisorSystemPrompt(id, ledger);
    assert.match(prompt, /go:<id>/, `Advisor ${id} prompt should explain go:<id> syntax`);
    assert.match(prompt, /IN-GAME NAVIGATION LINKS/, `Advisor ${id} prompt should include registry header`);
    for (const targetId of NAV_TARGET_IDS) {
      assert.ok(prompt.includes(`- ${targetId} (`), `Advisor ${id} prompt missing nav target ${targetId}`);
    }
  }
});

/**
 * Free machine translation providers (MyMemory, LibreTranslate) and how the API behaves when a provider fails.
 * The providers are tested against a fake network, so these tests never call the real services.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { chunkText, LibreTranslateProvider, MyMemoryTranslationProvider, TranslationUnavailableError } from "../src/translation/free-providers";
import type { TranslationProvider } from "../src/translation/provider";
import { setup, type TestCtx } from "./helpers";

type Call = { url: string; init?: RequestInit };
function fakeFetch(reply: (call: Call) => { status?: number; body: unknown } | Error) {
  const calls: Call[] = [];
  const fn = (async (url: string | URL, init?: RequestInit) => {
    const call = { url: String(url), init };
    calls.push(call);
    const r = reply(call);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fn, calls };
}

describe("splitting long text", () => {
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  it("keeps short text whole and splits long text at sentence boundaries under the limit", () => {
    expect(chunkText("Short caption.", 480)).toEqual(["Short caption."]);
    const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} is here.`).join(" ");
    const parts = chunkText(long, 120);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => bytes(p) <= 120)).toBe(true);
    expect(parts.join("")).toBe(long);
    expect(parts.every((p) => /\.\s*$/.test(p))).toBe(true);
  });
  it("counts bytes, so Arabic text stays under the limit", () => {
    const arabic = "مرحبا بكم في المسابقة. ".repeat(40);
    const parts = chunkText(arabic, 100);
    expect(parts.every((p) => bytes(p) <= 100)).toBe(true);
    expect(parts.join("")).toBe(arabic);
  });
  it("falls back to words for one very long sentence", () => {
    const run = "word ".repeat(100).trim();
    const parts = chunkText(run, 50);
    expect(parts.every((p) => bytes(p) <= 50)).toBe(true);
    expect(parts.join("")).toBe(run);
  });
});

describe("MyMemory provider", () => {
  it("auto-detects the source language and sends the operator contact when set", async () => {
    const net = fakeFetch(() => ({ body: { responseStatus: 200, responseData: { translatedText: "مرحبا", detectedLanguage: "en-GB" }, quotaFinished: false } }));
    const p = new MyMemoryTranslationProvider({ email: "ops@example.com", fetch: net.fn });
    expect(await p.translate("Hello", "ar")).toEqual({ text: "مرحبا", sourceLang: "en" });
    const url = new URL(net.calls[0]!.url);
    expect(url.origin + url.pathname).toBe("https://api.mymemory.translated.net/get");
    expect(url.searchParams.get("langpair")).toBe("autodetect|ar");
    expect(url.searchParams.get("q")).toBe("Hello");
    expect(url.searchParams.get("de")).toBe("ops@example.com");
  });
  it("translates long text piece by piece and keeps paragraphs", async () => {
    const net = fakeFetch(({ url }) => ({ body: { responseStatus: 200, responseData: { translatedText: `T(${new URL(url).searchParams.get("q")!.trim()})` } } }));
    const text = `${"First paragraph sentence. ".repeat(12)}\n\n${"Second paragraph sentence. ".repeat(12)}`;
    const out = await new MyMemoryTranslationProvider({ fetch: net.fn }).translate(text, "he");
    expect(net.calls.length).toBeGreaterThan(1);
    expect(net.calls.every((c) => new TextEncoder().encode(new URL(c.url).searchParams.get("q")!).length <= 480)).toBe(true);
    expect(out.text).toContain("\n\n");
  });
  it("reports the daily limit and outages as 'unavailable'", async () => {
    const quota = new MyMemoryTranslationProvider({ fetch: fakeFetch(() => ({ body: { responseStatus: 429, quotaFinished: true, responseData: { translatedText: "MYMEMORY WARNING" } } })).fn });
    await expect(quota.translate("Hi", "ar")).rejects.toThrow(/free translation limit/);
    const down = new MyMemoryTranslationProvider({ fetch: fakeFetch(() => new Error("ECONNREFUSED")).fn });
    await expect(down.translate("Hi", "ar")).rejects.toBeInstanceOf(TranslationUnavailableError);
    const http = new MyMemoryTranslationProvider({ fetch: fakeFetch(() => ({ status: 502, body: {} })).fn });
    await expect(http.translate("Hi", "ar")).rejects.toThrow(/isn't available right now/);
    const bad = new MyMemoryTranslationProvider({ fetch: fakeFetch(() => ({ body: { responseStatus: "403", responseDetails: "INVALID LANGUAGE PAIR" } })).fn });
    await expect(bad.translate("Hi", "ar")).rejects.toThrow(/couldn't translate/);
  });
});

describe("LibreTranslate provider", () => {
  it("posts to your server with automatic source detection and the API key when set", async () => {
    const net = fakeFetch(() => ({ body: { translatedText: "שלום", detectedLanguage: { language: "en", confidence: 90 } } }));
    const p = new LibreTranslateProvider({ url: "http://localhost:5000/", apiKey: "k-123", fetch: net.fn });
    expect(await p.translate("Hello", "he")).toEqual({ text: "שלום", sourceLang: "en" });
    expect(net.calls[0]!.url).toBe("http://localhost:5000/translate");
    expect(net.calls[0]!.init?.method).toBe("POST");
    expect(JSON.parse(String(net.calls[0]!.init?.body))).toEqual({ q: "Hello", source: "auto", target: "he", format: "text", api_key: "k-123" });
  });
  it("turns refusals into 'unavailable'", async () => {
    const p = new LibreTranslateProvider({ url: "http://localhost:5000", fetch: fakeFetch(() => ({ status: 403, body: { error: "Invalid API key" } })).fn });
    await expect(p.translate("Hi", "ar")).rejects.toBeInstanceOf(TranslationUnavailableError);
  });
});

describe("configuration", () => {
  const base = { NODE_ENV: "development" } as NodeJS.ProcessEnv;
  it("chooses the provider from TRANSLATION_PROVIDER", () => {
    expect(loadConfig(base).translationProvider).toBe("mock");
    expect(loadConfig({ ...base, TRANSLATION_PROVIDER: "mymemory", MYMEMORY_EMAIL: "ops@example.com" })).toMatchObject({ translationProvider: "mymemory", translation: { mymemoryEmail: "ops@example.com" } });
    expect(() => loadConfig({ ...base, TRANSLATION_PROVIDER: "libretranslate" })).toThrow(/LIBRETRANSLATE_URL/);
    expect(loadConfig({ ...base, TRANSLATION_PROVIDER: "libretranslate", LIBRETRANSLATE_URL: "http://localhost:5000" })).toMatchObject({ translationProvider: "libretranslate", translation: { libretranslateUrl: "http://localhost:5000" } });
  });
});

describe("translation endpoint with a free provider", () => {
  let ctx: TestCtx;
  let calls = 0;
  let failing = false;
  const provider: TranslationProvider = {
    id: "mymemory", available: true, label: "Machine translation by MyMemory",
    async translate(text) {
      calls++;
      if (failing) throw new TranslationUnavailableError("The free translation limit has been reached. Try again later.");
      return { text: `(ar) ${text}`, sourceLang: "en" };
    },
  };
  beforeAll(async () => { ctx = await setup({ translation: provider }); });
  afterAll(async () => { await ctx.close(); });
  const post = (body: object) => ctx.app.inject({ method: "POST", url: "/api/v1/translations", payload: body });

  it("labels the provider and caches, so each text is sent once", async () => {
    const feed = (await ctx.app.inject({ method: "GET", url: "/api/v1/feed?tab=trending&limit=2" })).json().data as { id: string; caption: string }[];
    const first = await post({ sourceType: "video_caption", sourceId: feed[0]!.id, target: "ar" });
    expect(first.statusCode).toBe(200);
    expect(first.json().translation).toMatchObject({ provider: "mymemory", label: "Machine translation by MyMemory", sourceLang: "en", text: `(ar) ${feed[0]!.caption}` });
    await post({ sourceType: "video_caption", sourceId: feed[0]!.id, target: "ar" });
    expect(calls).toBe(1);

    failing = true;
    const down = await post({ sourceType: "video_caption", sourceId: feed[1]!.id, target: "ar" });
    expect(down.statusCode).toBe(503);
    expect(down.json().error).toMatchObject({ code: "service_unavailable", message: "The free translation limit has been reached. Try again later." });
    // Cached translations keep working while the provider is down.
    expect((await post({ sourceType: "video_caption", sourceId: feed[0]!.id, target: "ar" })).statusCode).toBe(200);
  });
});

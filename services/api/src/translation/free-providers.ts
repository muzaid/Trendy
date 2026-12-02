import type { Locale } from "@vybe/domain";
import type { TranslationProvider, TranslationResult } from "./provider";

/** Thrown when the translation service can't be reached or refuses the request; the API turns it into a 503. */
export class TranslationUnavailableError extends Error {
  constructor(message: string, readonly retryable = true) {
    super(message);
    this.name = "TranslationUnavailableError";
  }
}

type Fetch = typeof fetch;
const TIMEOUT_MS = 8000;

async function call(fetchImpl: Fetch, url: string, init: RequestInit = {}): Promise<unknown> {
  let res: Response;
  try {
    res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new TranslationUnavailableError("The translation service didn't respond. Try again in a moment.");
  }
  if (res.status === 429) throw new TranslationUnavailableError("The free translation limit has been reached. Try again later.");
  if (!res.ok) throw new TranslationUnavailableError("The translation service isn't available right now.");
  try {
    return await res.json();
  } catch {
    throw new TranslationUnavailableError("The translation service sent an unexpected reply.");
  }
}

/** Splits text into pieces of at most `maxBytes` UTF-8 bytes, at paragraph, sentence or word boundaries where possible. */
export function chunkText(text: string, maxBytes: number): string[] {
  const bytes = (s: string) => new TextEncoder().encode(s).length;
  if (bytes(text) <= maxBytes) return [text];
  const out: string[] = [];
  let current = "";
  const push = () => { if (current) out.push(current); current = ""; };
  // Sentences (keeping their trailing punctuation and spaces), including Arabic and Urdu full stops and question marks.
  const pieces = text.match(/[^.!?؟۔\n]+[.!?؟۔]*\s*|\n+/g) ?? [text];
  for (const piece of pieces) {
    if (bytes(current + piece) <= maxBytes) { current += piece; continue; }
    push();
    if (bytes(piece) <= maxBytes) { current = piece; continue; }
    // A single very long sentence: fall back to words, then characters.
    for (const word of piece.split(/(\s+)/)) {
      if (bytes(current + word) <= maxBytes) { current += word; continue; }
      push();
      if (bytes(word) <= maxBytes) { current = word; continue; }
      for (const ch of word) {
        if (bytes(current + ch) > maxBytes) push();
        current += ch;
      }
    }
  }
  push();
  return out;
}

/**
 * MyMemory (api.mymemory.translated.net, run by Translated): free, hosted, no account. Anonymous use allows about
 * 5,000 characters a day; setting MYMEMORY_EMAIL (an operator contact address) raises it to about 50,000.
 * The source language is detected automatically. Text is sent to MyMemory's servers.
 */
export class MyMemoryTranslationProvider implements TranslationProvider {
  readonly id = "mymemory";
  readonly available = true;
  readonly label = "Machine translation by MyMemory";
  constructor(private readonly opts: { email?: string; fetch?: Fetch; baseUrl?: string } = {}) {}

  async translate(text: string, target: Locale): Promise<TranslationResult> {
    const fetchImpl = this.opts.fetch ?? fetch;
    const base = this.opts.baseUrl ?? "https://api.mymemory.translated.net";
    const parts: string[] = [];
    let sourceLang: string | null = null;
    // MyMemory accepts up to 500 bytes per request.
    for (const chunk of chunkText(text, 480)) {
      if (!chunk.trim()) { parts.push(chunk); continue; }
      const q = new URLSearchParams({ q: chunk, langpair: `autodetect|${target}` });
      if (this.opts.email) q.set("de", this.opts.email);
      const body = (await call(fetchImpl, `${base}/get?${q}`)) as {
        responseStatus?: number | string; quotaFinished?: boolean; responseDetails?: string;
        responseData?: { translatedText?: string; detectedLanguage?: string };
      };
      const status = Number(body.responseStatus);
      if (body.quotaFinished || status === 429) throw new TranslationUnavailableError("The free translation limit has been reached. Try again later.");
      const translated = body.responseData?.translatedText;
      if (status !== 200 || typeof translated !== "string") throw new TranslationUnavailableError("The translation service couldn't translate this text.", false);
      sourceLang ??= normaliseLang(body.responseData?.detectedLanguage);
      // Keep the spacing around each piece so paragraphs survive.
      const lead = chunk.match(/^\s*/)![0], trail = chunk.match(/\s*$/)![0];
      parts.push(lead + translated.trim() + trail);
    }
    return { text: parts.join("").trim(), sourceLang };
  }
}

/**
 * LibreTranslate: free and open source, run on your own server so text never leaves it
 * (docker run -p 5000:5000 libretranslate/libretranslate). Hosted instances may need an API key.
 */
export class LibreTranslateProvider implements TranslationProvider {
  readonly id = "libretranslate";
  readonly available = true;
  readonly label = "Machine translation by LibreTranslate";
  constructor(private readonly opts: { url: string; apiKey?: string; fetch?: Fetch }) {}

  async translate(text: string, target: Locale): Promise<TranslationResult> {
    const fetchImpl = this.opts.fetch ?? fetch;
    const body = (await call(fetchImpl, `${this.opts.url.replace(/\/$/, "")}/translate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: text, source: "auto", target, format: "text", ...(this.opts.apiKey ? { api_key: this.opts.apiKey } : {}) }),
    })) as { translatedText?: string; detectedLanguage?: { language?: string }; error?: string };
    if (typeof body.translatedText !== "string") throw new TranslationUnavailableError(body.error ? "The translation service refused this request." : "The translation service sent an unexpected reply.", false);
    return { text: body.translatedText, sourceLang: normaliseLang(body.detectedLanguage?.language) };
  }
}

/** "en-GB" → "en"; anything unusable → null. */
function normaliseLang(v: string | undefined | null): string | null {
  const m = typeof v === "string" ? /^([a-z]{2,3})(?:[-_].*)?$/i.exec(v.trim()) : null;
  return m ? m[1]!.toLowerCase() : null;
}

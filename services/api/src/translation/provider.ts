import type { Locale } from "@vybe/domain";

export interface TranslationResult { text: string; sourceLang: string | null }

/**
 * Machine translation adapter. Real providers (DeepL, Google Cloud Translation) implement this interface;
 * none is connected yet (docs/integrations.md).
 */
export interface TranslationProvider {
  /** Stable id stored with every translation, e.g. "deepl". */
  readonly id: string;
  readonly available: boolean;
  /** Shown next to translations, so nobody mistakes the output for the author's words. */
  readonly label: string;
  translate(text: string, target: Locale): Promise<TranslationResult>;
}

/** Production default until a provider is chosen: translation is unavailable and the UI says so. */
export class NoTranslationProvider implements TranslationProvider {
  readonly id = "none";
  readonly available = false;
  readonly label = "Translation unavailable";
  async translate(): Promise<TranslationResult> { throw new Error("No translation provider configured"); }
}

/**
 * DEVELOPMENT MOCK. It does not translate: it returns the original text marked with the target language,
 * so the end-to-end flow (caching, labels, reports, RTL display) can be built and tested without a provider.
 */
export class MockTranslationProvider implements TranslationProvider {
  readonly id = "mock";
  readonly available = true;
  readonly label = "Mock translation (development only — not a real translation)";
  async translate(text: string, target: Locale): Promise<TranslationResult> {
    return { text: `[${target}] ${text}`, sourceLang: null };
  }
}

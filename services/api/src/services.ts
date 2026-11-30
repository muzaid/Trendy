import { resolve } from "node:path";
import type { AppConfig } from "./config";
import { KeywordModeration } from "./media/moderation";
import { detectProcessor, type MediaProcessor } from "./media/processor";
import { LocalDiskStorage } from "./media/storage";
import type { AppServices } from "./modules/types";
import { MemoryEmailProvider, type EmailProvider } from "./email/provider";
import { MockLiveProvider } from "./live/provider";
import { MockTranslationProvider, NoTranslationProvider } from "./translation/provider";

/** Wire provider adapters. Swap implementations here when production providers are chosen. */
export async function createServices(config: AppConfig, rootDir: string, overrides: { processor?: MediaProcessor; email?: EmailProvider } = {}): Promise<AppServices> {
  return {
    storage: new LocalDiskStorage(resolve(rootDir, config.mediaDir)),
    processor: overrides.processor ?? (await detectProcessor(config.ffmpegPath)),
    moderation: new KeywordModeration(),
    // MOCK until an email provider is chosen (docs/integrations.md). Production logs a warning at startup.
    email: overrides.email ?? new MemoryEmailProvider(),
    // MOCK until a live video provider is chosen (docs/integrations.md).
    live: new MockLiveProvider(),
    // No translation provider is connected; development uses a clearly labelled mock (docs/integrations.md).
    translation: config.translationProvider === "mock" ? new MockTranslationProvider() : new NoTranslationProvider(),
  };
}

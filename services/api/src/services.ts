import { resolve } from "node:path";
import type { AppConfig } from "./config";
import { KeywordModeration } from "./media/moderation";
import { detectProcessor, type MediaProcessor } from "./media/processor";
import { LocalDiskStorage } from "./media/storage";
import type { AppServices } from "./modules/types";
import { MemoryEmailProvider, type EmailProvider } from "./email/provider";
import { MockLiveProvider } from "./live/provider";
import { LibreTranslateProvider, MyMemoryTranslationProvider } from "./translation/free-providers";
import { MockTranslationProvider, NoTranslationProvider, type TranslationProvider } from "./translation/provider";
import { NoPushProvider, WebPushProvider, type PushProvider } from "./push/provider";

/** Wire provider adapters. Swap implementations here when production providers are chosen. */
export async function createServices(config: AppConfig, rootDir: string, overrides: { processor?: MediaProcessor; email?: EmailProvider; push?: PushProvider; translation?: TranslationProvider } = {}): Promise<AppServices> {
  return {
    storage: new LocalDiskStorage(resolve(rootDir, config.mediaDir)),
    processor: overrides.processor ?? (await detectProcessor(config.ffmpegPath)),
    moderation: new KeywordModeration(),
    // MOCK until an email provider is chosen (docs/integrations.md). Production logs a warning at startup.
    email: overrides.email ?? new MemoryEmailProvider(),
    // MOCK until a live video provider is chosen (docs/integrations.md).
    live: new MockLiveProvider(),
    // Free machine translation: MyMemory (hosted) or LibreTranslate (self-hosted). Development defaults to a labelled mock.
    translation: overrides.translation ?? translationProvider(config),
    // Web push needs VAPID keys (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY); without them push is off and the app says so.
    push: overrides.push ?? (config.vapid ? new WebPushProvider(config.vapid.publicKey, config.vapid.privateKey, config.vapid.subject) : new NoPushProvider()),
  };
}

function translationProvider(config: AppConfig): TranslationProvider {
  switch (config.translationProvider) {
    case "mymemory": return new MyMemoryTranslationProvider({ email: config.translation.mymemoryEmail });
    case "libretranslate": return new LibreTranslateProvider({ url: config.translation.libretranslateUrl!, apiKey: config.translation.libretranslateApiKey });
    case "mock": return new MockTranslationProvider();
    default: return new NoTranslationProvider();
  }
}

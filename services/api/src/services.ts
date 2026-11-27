import { resolve } from "node:path";
import type { AppConfig } from "./config";
import { KeywordModeration } from "./media/moderation";
import { detectProcessor, type MediaProcessor } from "./media/processor";
import { LocalDiskStorage } from "./media/storage";
import type { AppServices } from "./modules/types";

/** Wire provider adapters. Swap implementations here when production providers are chosen. */
export async function createServices(config: AppConfig, rootDir: string, overrides: { processor?: MediaProcessor } = {}): Promise<AppServices> {
  return {
    storage: new LocalDiskStorage(resolve(rootDir, config.mediaDir)),
    processor: overrides.processor ?? (await detectProcessor(config.ffmpegPath)),
    moderation: new KeywordModeration(),
  };
}

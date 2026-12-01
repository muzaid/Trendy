import type { Db } from "@vybe/db";
import type { FastifyPluginAsync, RawServerDefault } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { AppConfig } from "../config";
import type { ModerationProvider } from "../media/moderation";
import type { MediaProcessor } from "../media/processor";
import type { MediaStorage } from "../media/storage";
import type { EmailProvider } from "../email/provider";
import type { LiveProvider } from "../live/provider";
import type { PushProvider } from "../push/provider";
import type { TranslationProvider } from "../translation/provider";

export interface AppServices {
  storage: MediaStorage;
  processor: MediaProcessor;
  moderation: ModerationProvider;
  email: EmailProvider;
  live: LiveProvider;
  translation: TranslationProvider;
  push: PushProvider;
}

export interface ModuleOpts {
  db: Db;
  config: AppConfig;
  services: AppServices;
}

export type ModulePlugin = FastifyPluginAsync<ModuleOpts, RawServerDefault, ZodTypeProvider>;

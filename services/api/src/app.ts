import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { Db } from "@vybe/db";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { jsonSchemaTransform, serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import { randomUUID } from "node:crypto";
import type { AppConfig } from "./config";
import { forbidden, registerErrorHandler } from "./lib/errors";
import { registerObservability, requestIdFrom } from "./lib/observability";
import { resolveSession, SESSION_COOKIE } from "./lib/session";
import { authRoutes } from "./modules/auth";
import { businessRoutes } from "./modules/businesses";
import { meRoutes } from "./modules/me";
import { taxonomyRoutes } from "./modules/taxonomy";
import { feedRoutes } from "./modules/feed";
import { mediaRoutes } from "./modules/media";
import { socialRoutes } from "./modules/social";
import type { AppServices } from "./modules/types";
import { videoRoutes } from "./modules/videos/routes";
import { catalogRoutes } from "./modules/catalog/routes";
import { analyticsRoutes } from "./modules/analytics";
import { competitionRoutes } from "./modules/competitions/routes";
import { adminRoutes } from "./modules/admin";
import { fulfillmentRoutes } from "./modules/fulfillment/routes";
import { fulfillmentAdminRoutes } from "./modules/fulfillment/admin";
import { winnerRoutes } from "./modules/winners";
import { notificationRoutes } from "./modules/notifications";
import { accountRoutes } from "./modules/account";
import { mfaRoutes } from "./modules/mfa";
import { trustRoutes } from "./modules/trust/routes";
import { storyRoutes } from "./modules/stories";
import { liveRoutes } from "./modules/live";
import { adRoutes } from "./modules/ads";
import { billingRoutes } from "./modules/billing";
import { foundationRoutes } from "./modules/foundations";
import { pushRoutes } from "./modules/push";
import { soundRoutes } from "./modules/sounds";
import { supportRoutes } from "./modules/support";
import { verificationRoutes } from "./modules/verification";
import { bookingRoutes } from "./modules/bookings";
import { crmRoutes } from "./modules/crm";
import { loyaltyRoutes } from "./modules/loyalty";
import { passportRoutes } from "./modules/passport";
import { discoveryRoutes } from "./modules/discovery";
import { creatorRoutes } from "./modules/creators";
import { affiliateRoutes } from "./modules/affiliates";
import { competitionFormatRoutes } from "./modules/competitions/formats";
import { communityRoutes } from "./modules/community";
import { achievementRoutes } from "./modules/achievements";
import { campaignRoutes } from "./modules/campaigns";
import { privacyRoutes } from "./modules/privacy";
import { liveShoppingRoutes } from "./modules/live-shopping";
import { broadcastRoutes } from "./modules/messaging/broadcasts";
import { inboxRoutes } from "./modules/messaging/inbox";

export interface AppDeps {
  db: Db;
  config: AppConfig;
  services: AppServices;
}

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * `auditSkipValidation` is for the route-security test only (refused outside NODE_ENV=test): requests reach handlers
 * unvalidated, so the test can prove every route checks who is calling before doing anything.
 */
export async function buildApp({ db, config, services }: AppDeps, { auditSkipValidation, ...opts }: FastifyServerOptions & { auditSkipValidation?: boolean } = {}) {
  if (auditSkipValidation && config.env !== "test") throw new Error("auditSkipValidation is for tests only");
  const app = Fastify({
    genReqId: (req) => requestIdFrom(req.headers["x-request-id"], randomUUID),
    // Only trust X-Forwarded-For from known proxies, otherwise clients could spoof their IP and dodge rate limits.
    trustProxy: typeof config.trustProxy === "number" ? ((_addr: string, hop: number) => hop < (config.trustProxy as number)) : config.trustProxy,
    bodyLimit: 1_000_000,
    logger:
      config.env === "test"
        ? false
        : {
            level: config.env === "production" ? "info" : "debug",
            redact: ["req.headers.cookie", "req.headers.authorization", "req.headers['x-vybe-signature']", "res.headers['set-cookie']"],
            ...(config.env === "development" ? { transport: { target: "pino-pretty", options: { singleLine: true } } } : {}),
          },
    ...opts,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(auditSkipValidation ? () => (data: unknown) => ({ value: data }) : validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  registerErrorHandler(app);
  registerObservability(app as unknown as FastifyInstance, db, config);

  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "same-site" } });
  await app.register(cookie);
  await app.register(rateLimit, { max: config.rateLimitGlobalPerMin, timeWindow: "1 minute" });

  await app.register(swagger, {
    openapi: {
      info: { title: "VYBE BUSINESS API", version: "1.0.0", description: "Versioned REST API. All business-scoped routes enforce tenant authorization server-side." },
      servers: [{ url: "/" }],
    },
    transform: jsonSchemaTransform,
  });
  if (config.env !== "production") await app.register(swaggerUi, { routePrefix: "/api/docs" });

  app.decorateRequest("user", null);
  // Read by requireStaff(): whether platform staff must have a verified authenticator on this session.
  app.decorate("requireStaffMfa", config.requireStaffMfa);

  // CSRF defence-in-depth: cookies are SameSite=Lax and bodies must be JSON; additionally reject
  // state-changing requests whose Origin is present and not our web origin.
  app.addHook("onRequest", async (req) => {
    if (!MUTATING.has(req.method)) return;
    const origin = req.headers.origin;
    if (origin && !config.webOrigins.includes(origin)) throw forbidden("Cross-origin request blocked");
  });

  app.addHook("preHandler", async (req) => {
    req.user = await resolveSession(db, config, req.cookies[SESSION_COOKIE]);
  });

  app.get("/api/v1/health", { schema: { tags: ["system"] } }, async () => ({ status: "ok", time: new Date().toISOString() }));

  await app.register(
    async (v1) => {
      const deps = { db, config, services };
      await v1.register(authRoutes, deps);
      await v1.register(meRoutes, deps);
      await v1.register(taxonomyRoutes, deps);
      await v1.register(businessRoutes, deps);
      await v1.register(mediaRoutes, deps);
      await v1.register(videoRoutes, deps);
      await v1.register(socialRoutes, deps);
      await v1.register(feedRoutes, deps);
      await v1.register(catalogRoutes, deps);
      await v1.register(analyticsRoutes, deps);
      await v1.register(competitionRoutes, deps);
      await v1.register(adminRoutes, deps);
      await v1.register(fulfillmentRoutes, deps);
      await v1.register(fulfillmentAdminRoutes, deps);
      await v1.register(winnerRoutes, deps);
      await v1.register(notificationRoutes, deps);
      await v1.register(accountRoutes, deps);
      await v1.register(mfaRoutes, deps);
      await v1.register(trustRoutes, deps);
      await v1.register(storyRoutes, deps);
      await v1.register(liveRoutes, deps);
      await v1.register(adRoutes, deps);
      await v1.register(billingRoutes, deps);
      await v1.register(foundationRoutes, deps);
      await v1.register(pushRoutes, deps);
      await v1.register(soundRoutes, deps);
      await v1.register(supportRoutes, deps);
      await v1.register(verificationRoutes, deps);
      await v1.register(bookingRoutes, deps);
      await v1.register(crmRoutes, deps);
      await v1.register(loyaltyRoutes, deps);
      await v1.register(passportRoutes, deps);
      await v1.register(discoveryRoutes, deps);
      await v1.register(creatorRoutes, deps);
      await v1.register(affiliateRoutes, deps);
      await v1.register(competitionFormatRoutes, deps);
      await v1.register(communityRoutes, deps);
      await v1.register(achievementRoutes, deps);
      await v1.register(campaignRoutes, deps);
      await v1.register(liveShoppingRoutes, deps);
      await v1.register(privacyRoutes, deps);
      await v1.register(broadcastRoutes, deps);
      await v1.register(inboxRoutes, deps);
    },
    { prefix: "/api/v1" },
  );

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;

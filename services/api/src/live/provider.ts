import { randomBytes } from "node:crypto";

/**
 * Live video provider adapter (e.g. Mux, Amazon IVS, Cloudflare Stream in production).
 * The platform stores only the provider's stream id; ingest keys are shown once to the business and never stored.
 */
export interface LiveProvider {
  readonly name: string;
  readonly mock: boolean;
  createStream(eventId: string): Promise<{ streamId: string; ingestUrl: string; streamKey: string }>;
  /** HLS/DASH playback URL for a running stream, or null. */
  playbackUrl(streamId: string, fallbackMediaUrl: string | null): string | null;
  stopStream(streamId: string): Promise<void>;
}

/**
 * ⚠️ MOCK: no video is ingested or transcoded. "Playback" loops one of the business's published videos so the
 * live room, chat and moderation tools can be exercised end to end. The UI labels every mock stream "Simulated stream".
 */
export class MockLiveProvider implements LiveProvider {
  readonly name = "mock-live";
  readonly mock = true;
  async createStream(eventId: string) {
    return { streamId: `mock-${eventId}`, ingestUrl: "rtmp://mock-ingest.invalid/live", streamKey: `mock_${randomBytes(12).toString("hex")}` };
  }
  playbackUrl(_streamId: string, fallbackMediaUrl: string | null) { return fallbackMediaUrl; }
  async stopStream() { /* nothing to stop */ }
}

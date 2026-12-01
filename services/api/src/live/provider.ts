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
  /** X5: ingest health as measured by the provider. A mock provider measures nothing and says so. */
  health(streamId: string): Promise<StreamHealth>;
  /** X5: playback URL of the recording after the stream ends, or null if there is none. */
  recordingUrl(streamId: string, fallbackMediaUrl: string | null): string | null;
}

export interface StreamHealth {
  /** healthy | degraded | offline come from a real provider; simulated means nothing was measured. */
  state: "healthy" | "degraded" | "offline" | "simulated";
  bitrateKbps: number | null;
  framerate: number | null;
  issues: string[];
  measuredAt: string | null;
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
  /** No video reaches the mock, so there is nothing to measure: every value is null and the state says "simulated". */
  async health(): Promise<StreamHealth> { return { state: "simulated", bitrateKbps: null, framerate: null, issues: [], measuredAt: null }; }
  /** The mock records nothing; a replay loops the same business video the live room played (labelled "Simulated replay"). */
  recordingUrl(_streamId: string, fallbackMediaUrl: string | null) { return fallbackMediaUrl; }
}

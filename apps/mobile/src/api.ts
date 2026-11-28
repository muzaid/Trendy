import Constants from "expo-constants";

/**
 * Talks to the same /api/v1 the web app uses. Sessions are the same httpOnly cookie: React Native's networking
 * layer keeps cookies per host on iOS and Android, so no token is ever stored in JS.
 * Set `extra.apiBaseUrl` in app.json to the web origin (it proxies /api to the API service).
 */
export const API_BASE: string = (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ?? "http://localhost:3000";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v1${path}`, {
      method: init.method ?? "GET",
      credentials: "include",
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network_error", "You appear to be offline.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? "unknown", data?.error?.message ?? "Something went wrong");
  return data as T;
}

export interface Me { id: string; email: string; profile: { displayName: string; handle: string } }
export interface FeedItem {
  id: string; caption: string; posterUrl: string | null; playbackUrl: string | null;
  business: { name: string; slug: string } | null; creator: { displayName: string; handle: string };
  sponsored?: { campaignId: string; label: string };
}
export interface Reward { id: string; kind: "prize" | "participant_reward"; label: string; status: string; claimDeadline: string; prize: { title: string } | null; reward: { title: string } | null; competition: { title: string }; business: { name: string } }

import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Me } from "./types";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:4000";

export class ServerApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Server-side fetch to the API, forwarding the visitor's session cookie. */
export async function serverApi<T>(path: string): Promise<T> {
  const jar = await cookies();
  const session = jar.get("vybe_session");
  let res: Response;
  try {
    res = await fetch(`${API_ORIGIN}/api/v1${path}`, {
      headers: session ? { cookie: `vybe_session=${session.value}` } : {},
      cache: "no-store",
    });
  } catch {
    throw new ServerApiError(503, "The VYBE API is not reachable. Is `pnpm dev:api` running?");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ServerApiError(res.status, body?.error?.message ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

/** The signed-in person, fetched once per request (layouts and pages share it). */
export const getMe = cache(async (): Promise<Me | null> => {
  try {
    return (await serverApi<{ user: Me }>("/me")).user;
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 401) return null;
    throw e;
  }
});

export async function requireMe(next: string): Promise<Me> {
  const me = await getMe();
  if (!me) redirect(`/login?next=${encodeURIComponent(next)}`);
  return me;
}

/** Admin pages: the layout shows the MFA gate on 403, so the page renders nothing instead of erroring. */
export async function staffApi<T>(path: string): Promise<T | null> {
  try {
    return await serverApi<T>(path);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 403) return null;
    throw e;
  }
}

/** Where a business account lands: its Studio. The consumer feed, Compete and Create are for personal accounts. */
export function businessHome(me: Me, section = ""): string {
  return me.memberships.length === 1 ? `/studio/${me.memberships[0]!.business.id}${section}` : "/studio";
}

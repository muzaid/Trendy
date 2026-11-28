/** Browser-side API client. Requests go to the same origin and are proxied to the API service. */

export interface FieldError { path: string; message: string }

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: FieldError[],
    public requestId?: string,
  ) {
    super(message);
  }

  /** Map server field errors to { field: message }. */
  fieldErrors(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const d of this.details ?? []) if (d.path && !out[d.path]) out[d.path] = d.message;
    return out;
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method: init.method ?? "GET",
      credentials: "same-origin",
      headers: init.body !== undefined ? { "content-type": "application/json" } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network_error", "You appear to be offline. Check your connection and try again.");
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const e = data?.error;
    if (res.status >= 500 && !e) throw new ApiError(res.status, "unavailable", "VYBE is temporarily unavailable. Please try again shortly.");
    // Two-step verification needed: the global <MfaPrompt> asks for a code (the person then retries).
    if ((e?.code === "step_up_required" || e?.code === "mfa_required") && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("vybe:mfa", { detail: { code: e.code, message: e.message } }));
    }
    throw new ApiError(res.status, e?.code ?? "unknown", e?.message ?? "Something went wrong", e?.details, e?.requestId);
  }
  return data as T;
}

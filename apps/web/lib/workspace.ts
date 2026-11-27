import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { serverApi, ServerApiError } from "./server";
import type { Workspace } from "./types";

/** Loads the Studio workspace once per request. Non-members get a 404 from the API (tenant isolation). */
export const loadWorkspace = cache(async (businessId: string): Promise<Workspace> => {
  if (!/^[0-9a-f-]{36}$/i.test(businessId)) notFound();
  try {
    return await serverApi<Workspace>(`/businesses/${businessId}/workspace`);
  } catch (e) {
    if (e instanceof ServerApiError && e.status === 401) redirect(`/login?next=/studio/${businessId}`);
    if (e instanceof ServerApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
});

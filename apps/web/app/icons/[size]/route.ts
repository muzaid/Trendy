import { appIcon } from "@/lib/app-icon";

const SIZES: Record<string, { size: number; maskable?: boolean }> = { "192": { size: 192 }, "512": { size: 512 }, "maskable-512": { size: 512, maskable: true } };

export async function GET(_req: Request, { params }: { params: Promise<{ size: string }> }) {
  const s = SIZES[(await params).size];
  if (!s) return new Response("Not found", { status: 404 });
  const res = appIcon(s.size, { maskable: s.maskable });
  res.headers.set("cache-control", "public, max-age=86400");
  return res;
}

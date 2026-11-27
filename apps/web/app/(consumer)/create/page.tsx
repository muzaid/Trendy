import type { Metadata } from "next";
import { requireMe } from "@/lib/server";
import { Uploader } from "./uploader";

export const metadata: Metadata = { title: "Create" };

export default async function CreatePage({ searchParams }: { searchParams: Promise<{ business?: string }> }) {
  const me = await requireMe("/create");
  const { business } = await searchParams;
  const identities = [
    { id: null as string | null, name: me.profile.displayName, sub: `@${me.profile.handle} · personal`, logoUrl: me.profile.avatarUrl },
    ...me.memberships
      .filter((m) => m.permissions.includes("content.publish") && m.business.status === "active")
      .map((m) => ({ id: m.business.id as string | null, name: m.business.name, sub: "Business", logoUrl: m.business.logoUrl })),
  ];
  const initial = identities.find((i) => i.id === business)?.id ?? null;
  return (
    <div className="mx-auto max-w-5xl px-5 py-8">
      <h1 className="font-display text-3xl font-bold">Create a video</h1>
      <p className="mt-2 text-ink-300">MP4, WebM or MOV · up to 100 MB · up to 3 minutes · vertical 9:16 looks best.</p>
      <Uploader identities={identities} initialIdentity={initial} />
    </div>
  );
}

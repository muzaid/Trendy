import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ThreadData } from "@/components/inbox/thread";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import { ConsumerThread } from "./consumer-thread";

export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireMe(`/inbox/${id}`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let data: ThreadData;
  try { data = await serverApi<ThreadData>(`/conversations/${id}`); }
  catch (e) { if (e instanceof ServerApiError && e.status === 404) notFound(); throw e; }
  if (data.side !== "user") notFound();
  return <ConsumerThread id={id} initial={data} />;
}

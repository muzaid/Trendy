import { PageHeader, PermissionDenied } from "@/components/studio/page-header";
import type { ThreadData } from "@/components/inbox/thread";
import { requireMe, serverApi, ServerApiError } from "@/lib/server";
import { loadWorkspace } from "@/lib/workspace";
import { StudioInbox, type InboxList } from "./studio-inbox";
import { getTr } from "@/lib/i18n/server";

export const metadata = { title: "Inbox" };

const VIEWS = ["requests", "open", "mine", "escalated", "closed", "blocked"] as const;

export default async function StudioInboxPage({ params, searchParams }: { params: Promise<{ businessId: string }>; searchParams: Promise<{ view?: string; c?: string }> }) {
  const tr = await getTr();
  const { businessId } = await params;
  const sp = await searchParams;
  const ws = await loadWorkspace(businessId);
  const me = await requireMe(`/studio/${businessId}/inbox`);
  const header = <PageHeader title={tr("Inbox")} description="Conversations customers start with your business. Reply as the team — customers see your business name, not yours." />;
  if (!ws.membership.permissions.includes("inbox.reply")) return <>{header}<PermissionDenied what="the inbox" /></>;
  const view = (VIEWS as readonly string[]).includes(sp.view ?? "") ? sp.view! : "requests";
  const [list, replies] = await Promise.all([
    serverApi<InboxList>(`/businesses/${businessId}/inbox?view=${view}`),
    serverApi<{ data: { id: string; title: string; body: string }[] }>(`/businesses/${businessId}/saved-replies`),
  ]);
  const selectedId = sp.c && /^[0-9a-f-]{36}$/i.test(sp.c) ? sp.c : list.data[0]?.id;
  let thread: ThreadData | null = null;
  if (selectedId) {
    try { thread = await serverApi<ThreadData>(`/conversations/${selectedId}`); }
    catch (e) { if (!(e instanceof ServerApiError && e.status === 404)) throw e; }
  }
  return (
    <>
      {header}
      <StudioInbox businessId={businessId} view={view} list={list} thread={thread} savedReplies={replies.data} meId={me.id} />
    </>
  );
}

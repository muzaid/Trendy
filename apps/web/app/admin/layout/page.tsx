import { getMe, staffApi } from "@/lib/server";
import { OrderEditor, type OrderList } from "./editor";

export const metadata = { title: "Layout" };

export default async function LayoutSettingsPage() {
  const [r, me] = await Promise.all([staffApi<{ data: OrderList[] }>("/admin/layout"), getMe()]);
  if (!r) return null;
  return (
    <>
      <h1 className="font-display text-3xl font-bold text-ink-950">Layout</h1>
      <p className="mt-2 max-w-2xl text-ink-600">
        Choose the order of the app&apos;s tabs. Changes apply to everyone right away. Every change needs a reason and is audited.
        {me?.platformRole !== "admin" && " Only admins can change the order."}
      </p>
      <div className="mt-6 grid max-w-5xl grid-cols-1 gap-6 lg:grid-cols-2">
        {r.data.map((l) => <OrderEditor key={l.key} list={l} canEdit={me?.platformRole === "admin"} />)}
      </div>
    </>
  );
}

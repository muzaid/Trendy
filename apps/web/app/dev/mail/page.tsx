import { notFound } from "next/navigation";
import { Mailbox } from "./mailbox";

export const metadata = { title: "Mock mailbox (development)" };

/** ⚠️ DEVELOPMENT ONLY — shows emails captured by the mock email provider. 404 in production. */
export default function DevMailPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <Mailbox />;
}

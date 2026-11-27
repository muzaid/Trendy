import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getMe } from "@/lib/server";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Log in" };

function safeNext(next: string | undefined) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/feed";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const target = safeNext(next);
  if (await getMe().catch(() => null)) redirect(target);
  return <LoginForm next={target} showDemo={process.env.NODE_ENV !== "production"} />;
}

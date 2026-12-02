import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getMe, serverApi } from "@/lib/server";
import type { Category, Country } from "@/lib/types";
import { SignupForm } from "./signup-form";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ next?: string; type?: string }> }) {
  const { next, type } = await searchParams;
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/feed";
  if (await getMe().catch(() => null)) redirect(target);
  const [{ data: categories }, { data: countries }] = await Promise.all([
    serverApi<{ data: Category[] }>("/categories"),
    serverApi<{ data: Country[] }>("/countries"),
  ]);
  return <SignupForm categories={categories} countries={countries} next={target} accountType={type === "business" ? "business" : "personal"} />;
}

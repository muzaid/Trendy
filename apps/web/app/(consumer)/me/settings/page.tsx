import type { Metadata } from "next";
import { requireMe, serverApi } from "@/lib/server";
import type { Category } from "@/lib/types";
import { LanguageSettings } from "@/components/i18n/language-settings";
import { ProfileForm } from "./profile-form";
import { YourData } from "./privacy";
import { AccountSecurity } from "./security";
import { Tr } from "@/components/i18n/tr";
import { AccountTypeSwitch } from "@/components/account/account-type-switch";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const me = await requireMe("/me/settings");
  const { data: categories } = await serverApi<{ data: Category[] }>("/categories");
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <h1 className="font-display text-3xl font-bold"><Tr>{"Settings"}</Tr></h1>
      <p className="mt-2 text-ink-300"><Tr>{"Signed in as"}</Tr>{" "}{me.email}</p>
      <ProfileForm me={me} categories={categories.filter((c) => !c.restricted)} />
      <LanguageSettings initialTimeZone={me.timeZone} />
      <AccountTypeSwitch current={me.accountType} />
      <AccountSecurity email={me.email} emailVerified={me.emailVerified} />
      <YourData />
    </div>
  );
}

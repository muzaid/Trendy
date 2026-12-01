import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Bricolage_Grotesque, Inter, Noto_Sans_Arabic, Noto_Sans_Hebrew } from "next/font/google";
import { I18nProvider } from "@/components/i18n/provider";
import { ToastProvider } from "@/components/ui/toast";
import { MfaPrompt } from "@/components/account/mfa-prompt";
import { NoZoom } from "@/components/shell/no-zoom";
import { dirOf, messagesFor } from "@/lib/i18n";
import { getFlags, getLocale } from "@/lib/i18n/server";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap", weight: ["500", "600", "700", "800"] });
// Arabic script (Arabic and Urdu). Only downloaded by pages that use it.
const arabic = Noto_Sans_Arabic({ subsets: ["arabic"], variable: "--font-arabic", display: "swap", weight: ["400", "500", "600", "700"], preload: false });
// Hebrew script. Only downloaded by pages that use it.
const hebrew = Noto_Sans_Hebrew({ subsets: ["hebrew"], variable: "--font-hebrew", display: "swap", weight: ["400", "500", "600", "700"], preload: false });

const DESCRIPTION = "Watch short videos, join challenges from real businesses, and win real prizes. Every eligible entrant gets a reward.";

/** Link previews need absolute URLs: use PUBLIC_WEB_URL in production, otherwise the host this page was requested on. */
async function siteUrl() {
  if (process.env.PUBLIC_WEB_URL) return new URL(process.env.PUBLIC_WEB_URL);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3100";
  return new URL(`${h.get("x-forwarded-proto") ?? "http"}://${host}`);
}

export async function generateMetadata(): Promise<Metadata> {
  return {
    metadataBase: await siteUrl(),
    title: { default: "VYBE BUSINESS — Video commerce & competitions that reward everyone", template: "%s · VYBE BUSINESS" },
    description: DESCRIPTION,
    applicationName: "VYBE",
    appleWebApp: { capable: true, title: "VYBE", statusBarStyle: "black-translucent" },
    openGraph: { siteName: "VYBE", type: "website", title: "VYBE — Watch. Join a challenge. Win real prizes.", description: DESCRIPTION },
    twitter: { card: "summary_large_image" },
  };
}

export const viewport: Viewport = { themeColor: "#080915", width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, flags] = await Promise.all([getLocale(), getFlags()]);
  const messages = messagesFor(locale);
  return (
    <html lang={locale} dir={dirOf(locale)} className={`${inter.variable} ${bricolage.variable} ${arabic.variable} ${hebrew.variable}`}>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-volt-400 focus:px-4 focus:py-2 focus:text-ink-950">
          {messages["a11y.skip"]}
        </a>
        <I18nProvider locale={locale} messages={messages} flags={flags}>
          <ToastProvider>{children}<MfaPrompt /></ToastProvider>
        <NoZoom />
        </I18nProvider>
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import { ToastProvider } from "@/components/ui/toast";
import { MfaPrompt } from "@/components/account/mfa-prompt";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap", weight: ["500", "600", "700", "800"] });

export const metadata: Metadata = {
  title: { default: "VYBE BUSINESS — Video commerce & competitions that reward everyone", template: "%s · VYBE BUSINESS" },
  description:
    "A global video-commerce platform where businesses publish, sell, and run competitions with transparent prizes and a guaranteed reward for every eligible participant.",
};

export const viewport: Viewport = { themeColor: "#080915", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${bricolage.variable}`}>
      <body className="min-h-dvh">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-volt-400 focus:px-4 focus:py-2 focus:text-ink-950">
          Skip to content
        </a>
        <ToastProvider>{children}<MfaPrompt /></ToastProvider>
      </body>
    </html>
  );
}

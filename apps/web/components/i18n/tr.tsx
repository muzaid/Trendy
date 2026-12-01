"use client";

import type { ReactNode } from "react";
import { useTr } from "./provider";

/**
 * Translate a piece of interface text. English is the key: without a translation for the current language the text
 * shows as written. Usable from server and client components alike. Non-text children render unchanged.
 */
export function Tr({ children }: { children?: ReactNode }) {
  const tr = useTr();
  return <>{typeof children === "string" ? tr(children) : children}</>;
}

import type { Locale } from "@vybe/domain";
import ar from "./ar.json";
import he from "./he.json";
import ur from "./ur.json";

/**
 * Translations of interface text, keyed by the English text itself (see scripts/i18n-extract.mjs and <Tr>).
 * DRAFT machine-assisted translations pending native review (the language picker labels them as drafts).
 * Anything missing shows in English.
 */
export const PHRASES: Partial<Record<Locale, Record<string, string>>> = { ar, he, ur };

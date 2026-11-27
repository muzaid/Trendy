export function slugify(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
}

export const RESERVED_SLUGS = new Set([
  "admin", "api", "studio", "login", "signup", "settings", "winners", "competitions",
  "discover", "feed", "inbox", "me", "help", "support", "vybe", "business", "new",
]);

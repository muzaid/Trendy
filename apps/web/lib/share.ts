import { copyText } from "./clipboard";

export type ShareResult = "shared" | "copied" | "dismissed" | "failed";

/** Open the phone's share sheet (WhatsApp, Instagram, Messages…) or, where there isn't one, copy the link. */
export async function shareLink({ path, title, text }: { path: string; title: string; text: string }): Promise<ShareResult> {
  const url = path.startsWith("http") ? path : `${window.location.origin}${path}`;
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return "shared";
    } catch (e) {
      if ((e as DOMException)?.name === "AbortError") return "dismissed";
      /* share sheet unavailable for this payload: fall through to copying */
    }
  }
  return (await copyText(`${text} ${url}`)) ? "copied" : "failed";
}

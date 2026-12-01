/**
 * Copy text to the clipboard. The async Clipboard API only exists on secure origins (https or localhost),
 * so on other origins (e.g. testing from a phone over the local network) fall back to a hidden textarea + execCommand.
 * Returns whether the copy worked.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* permission denied or not focused: try the fallback */
    }
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    // Off-screen, and 16px so iOS doesn't zoom when it selects the text.
    el.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0;font-size:16px";
    document.body.appendChild(el);
    const active = document.activeElement as HTMLElement | null;
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    el.remove();
    active?.focus?.({ preventScroll: true });
    return ok;
  } catch {
    return false;
  }
}

import webpush from "web-push";

export interface PushTarget { endpoint: string; p256dh: string; auth: string }
export interface PushMessage { title: string; body: string; url: string; tag: string }
/** "gone": the browser unsubscribed or the subscription expired; delete it. */
export type PushResult = "sent" | "gone";

export interface PushProvider {
  readonly available: boolean;
  readonly publicKey: string | null;
  send(target: PushTarget, message: PushMessage): Promise<PushResult>;
}

/** Real web push (VAPID) to the browser's push service: FCM, Mozilla, Apple. */
export class WebPushProvider implements PushProvider {
  readonly available = true;
  constructor(readonly publicKey: string, private privateKey: string, private subject: string) {}
  async send(target: PushTarget, message: PushMessage): Promise<PushResult> {
    try {
      await webpush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, JSON.stringify(message), {
        vapidDetails: { subject: this.subject.startsWith("http") || this.subject.startsWith("mailto:") ? this.subject : `mailto:${this.subject}`, publicKey: this.publicKey, privateKey: this.privateKey },
        TTL: 24 * 3600,
        urgency: "normal",
      });
      return "sent";
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return "gone";
      throw e;
    }
  }
}

/** No VAPID keys configured: push is switched off (the app tells people it isn't available). */
export class NoPushProvider implements PushProvider {
  readonly available = false;
  readonly publicKey = null;
  async send(): Promise<PushResult> { throw new Error("Push notifications aren't configured on this server"); }
}

/** Tests: records what would have been sent. */
export class MemoryPushProvider implements PushProvider {
  readonly available = true;
  readonly publicKey = "BMemoryPushProviderTestKey";
  sent: { target: PushTarget; message: PushMessage }[] = [];
  gone = new Set<string>();
  async send(target: PushTarget, message: PushMessage): Promise<PushResult> {
    if (this.gone.has(target.endpoint)) return "gone";
    this.sent.push({ target, message });
    return "sent";
  }
}

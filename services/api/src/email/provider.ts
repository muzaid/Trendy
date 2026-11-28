import { randomUUID } from "node:crypto";

export interface EmailMessage { to: string; subject: string; text: string; html: string; headers?: Record<string, string>; tag: string }
export interface SentEmail extends EmailMessage { id: string; sentAt: string }

/** Email delivery adapter. Production plugs in a real provider (e.g. Postmark, SES, Resend) — see docs/integrations.md. */
export interface EmailProvider {
  readonly name: string;
  send(msg: EmailMessage): Promise<{ id: string }>;
}

/**
 * ⚠️ MOCK: keeps sent emails in memory (newest first, last 200) so the development mailbox at /dev/mail can show
 * them. Nothing leaves the machine. Restarting the API clears it.
 */
export class MemoryEmailProvider implements EmailProvider {
  readonly name = "mock-memory";
  readonly sent: SentEmail[] = [];
  /** Test hook: make the next N sends fail. */
  failNext = 0;

  async send(msg: EmailMessage) {
    if (this.failNext > 0) { this.failNext--; throw new Error("Mock provider: simulated failure"); }
    const id = `mock-${randomUUID()}`;
    this.sent.unshift({ ...msg, id, sentAt: new Date().toISOString() });
    if (this.sent.length > 200) this.sent.length = 200;
    return { id };
  }
}

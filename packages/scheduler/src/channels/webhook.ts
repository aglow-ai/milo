import type { NotificationChannel, NotificationPayload } from './types.js';

export class WebhookNotificationChannel implements NotificationChannel {
  public readonly type = 'webhook' as const;

  constructor(private readonly getWebhookUrl: () => string) {}

  async send(payload: NotificationPayload): Promise<void> {
    const url = this.getWebhookUrl().trim();
    if (!url) return;
    try {
      await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'milo',
          title: payload.title,
          body: payload.body,
          trigger: payload.trigger,
          timestamp: Date.now(),
        }),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      // Non-fatal delivery failure
    }
  }
}

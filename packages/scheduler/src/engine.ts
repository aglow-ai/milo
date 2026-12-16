import { EventEmitter } from 'node:events';
import rrulePkg from 'rrule';
import type { MiloDb } from '@milo/db';
import {
  type AppSettings,
  type Trigger,
  type TriggerAction,
  formatLocalDateTime,
} from '@milo/shared';
import { MacOSNotificationChannel } from './channels/macos.js';
import type { NotificationChannel, NotificationPayload } from './channels/types.js';
import { WebhookNotificationChannel } from './channels/webhook.js';

const { rrulestr } = rrulePkg;

export interface SchedulerEvents {
  reminder_fired: (trigger: Trigger) => void;
  reminder_catchup: (triggers: Trigger[]) => void;
  sleep_tick: () => void;
}

export class SchedulerEngine extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private sleepTimer: NodeJS.Timeout | null = null;
  private lastTickAt = 0;
  private readonly channels = new Map<string, NotificationChannel>();

  constructor(
    private readonly db: MiloDb,
    private readonly getSettings: () => AppSettings,
    options?: { customChannels?: NotificationChannel[] },
  ) {
    super();
    this.registerChannel(new MacOSNotificationChannel());
    this.registerChannel(
      new WebhookNotificationChannel(() => this.getSettings().notifications.webhookUrl),
    );
    for (const ch of options?.customChannels ?? []) {
      this.registerChannel(ch);
    }
  }

  registerChannel(channel: NotificationChannel): void {
    this.channels.set(channel.type, channel);
  }

  start(tickIntervalMs = 15_000): void {
    if (this.timer) return;
    this.lastTickAt = Date.now();
    // Run catch-up immediately on startup
    void this.tick(Date.now(), true);
    this.timer = setInterval(() => {
      void this.tick(Date.now(), false);
    }, tickIntervalMs);
    this.timer.unref?.();

    // Sleep-Time consolidation check every 2 minutes
    this.sleepTimer = setInterval(() => {
      this.emit('sleep_tick');
    }, 120_000);
    this.sleepTimer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.sleepTimer) {
      clearInterval(this.sleepTimer);
      this.sleepTimer = null;
    }
  }

  private isInDndWindow(nowMs: number, settings: AppSettings): boolean {
    if (!settings.notifications.dndEnabled) return false;
    const { dndStart, dndEnd } = settings.notifications;
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: settings.timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(nowMs));
    if (dndStart <= dndEnd) {
      return parts >= dndStart && parts <= dndEnd;
    }
    // Overnight window e.g. 23:00 -> 07:30
    return parts >= dndStart || parts <= dndEnd;
  }

  computeNextOccurrence(trigger: Trigger, afterMs: number): number | null {
    if (!trigger.rrule) return null;
    try {
      const ruleText = trigger.rrule.startsWith('RRULE:')
        ? trigger.rrule
        : `RRULE:${trigger.rrule}`;
      const rule = rrulestr(ruleText, { dtstart: new Date(trigger.trigger_at) });
      const next = rule.after(new Date(afterMs), false);
      return next ? next.getTime() : null;
    } catch {
      return null;
    }
  }

  async tick(nowMs = Date.now(), isStartup = false): Promise<Trigger[]> {
    const gapMs = this.lastTickAt > 0 ? nowMs - this.lastTickAt : 0;
    const isWakeCatchup = isStartup || gapMs > 2 * 60 * 1000;
    this.lastTickAt = nowMs;

    const claimed = this.db.triggers.claimDueTriggers(nowMs);
    if (claimed.length === 0) return [];

    // Schedule next recurring instances atomically
    for (const trg of claimed) {
      if (trg.rrule) {
        const nextAt = this.computeNextOccurrence(trg, nowMs);
        if (nextAt) {
          this.db.triggers.create({
            item_id: trg.item_id,
            kind: trg.kind,
            title: trg.title,
            trigger_at: nextAt,
            rrule: trg.rrule,
            channels: trg.channels,
            payload: trg.payload,
          });
        }
      }
    }

    const reminders = claimed.filter((t) => t.kind === 'reminder');
    if (reminders.length === 0) return claimed;

    const settings = this.getSettings();
    const suppressOs = this.isInDndWindow(nowMs, settings);

    // Aggregate missed reminders on wake/startup if more than 1 to prevent notification storms
    if (isWakeCatchup && reminders.length > 1) {
      this.emit('reminder_catchup', reminders);
      if (!suppressOs) {
        await this.dispatchExternalChannels(
          {
            title: `Milo：你有 ${reminders.length} 条错过的提醒`,
            body: reminders.map((r) => `• ${r.title}`).join(' '),
            catchupTriggers: reminders,
          },
          settings,
        );
      }
    } else {
      for (const trg of reminders) {
        this.emit('reminder_fired', trg);
        if (!suppressOs) {
          await this.dispatchExternalChannels(
            {
              title: 'Milo 提醒',
              body: `${trg.title} (${formatLocalDateTime(trg.trigger_at, settings.timezone)})`,
              trigger: trg,
            },
            settings,
          );
        }
      }
    }

    return claimed;
  }

  private async dispatchExternalChannels(
    payload: NotificationPayload,
    settings: AppSettings,
  ): Promise<void> {
    const tasks: Promise<void>[] = [];
    if (settings.notifications.macos) {
      const mac = this.channels.get('macos');
      if (mac) tasks.push(mac.send(payload));
    }
    if (settings.notifications.webhookUrl) {
      const wh = this.channels.get('webhook');
      if (wh) tasks.push(wh.send(payload));
    }
    await Promise.allSettled(tasks);
  }

  applyAction(triggerId: string, action: TriggerAction): Trigger | null {
    return this.db.triggers.applyAction(triggerId, action);
  }

  async sendTestNotification(): Promise<{ ok: boolean; channels: string[] }> {
    const settings = this.getSettings();
    const sent: string[] = [];
    const payload: NotificationPayload = {
      title: 'Milo 测试提醒',
      body: `通知通道正常工作 (${formatLocalDateTime(Date.now(), settings.timezone)})`,
    };
    if (settings.notifications.inApp) {
      sent.push('in_app');
    }
    if (settings.notifications.macos) {
      await this.channels.get('macos')?.send(payload);
      sent.push('macos');
    }
    if (settings.notifications.webhookUrl) {
      await this.channels.get('webhook')?.send(payload);
      sent.push('webhook');
    }
    return { ok: true, channels: sent };
  }
}

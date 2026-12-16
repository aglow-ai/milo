import type { NotificationChannelType, Trigger } from '@milo/shared';

export interface NotificationPayload {
  title: string;
  body: string;
  trigger?: Trigger;
  catchupTriggers?: Trigger[];
}

export interface NotificationChannel {
  readonly type: NotificationChannelType;
  send(payload: NotificationPayload): Promise<void>;
}

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { NotificationChannel, NotificationPayload } from './types.js';

const execFileAsync = promisify(execFile);

function escapeAppleScript(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
}

export class MacOSNotificationChannel implements NotificationChannel {
  public readonly type = 'macos' as const;

  async send(payload: NotificationPayload): Promise<void> {
    if (process.platform !== 'darwin') return;
    const title = escapeAppleScript(payload.title || 'Milo 提醒');
    const body = escapeAppleScript(payload.body || '');
    const script = `display notification "${body}" with title "${title}" sound name "Glass"`;
    try {
      await execFileAsync('osascript', ['-e', script], { timeout: 5000 });
    } catch {
      // Non-fatal if OS notification permissions are restricted in headless environments
    }
  }
}

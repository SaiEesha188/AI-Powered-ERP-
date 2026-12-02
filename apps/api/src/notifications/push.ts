import { and, type Db, eq, pushSubscriptions } from '@erp/db';
import { AppError, type PushSubscribeInput } from '@erp/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { sendNotification, setVapidDetails } from 'web-push';
import { currentUserId } from '../common/request-context.js';
import { CONFIG, type Config } from '../config.js';
import { SYSTEM_DB } from '../core/core.module.js';
import { SendError } from './whatsapp.js';

export interface PushPayload {
  title: string;
  body: string;
  /** Path inside the web app to open on tap. */
  url: string;
  tag?: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Sends one push to one subscription. Throws a permanent SendError when the subscription is gone. */
export abstract class PushSender {
  abstract send(target: PushTarget, payload: PushPayload): Promise<void>;
}

export class ConsolePushSender extends PushSender {
  private readonly logger = new Logger('Push');

  async send(target: PushTarget, payload: PushPayload) {
    this.logger.log(`Push to ${target.endpoint.slice(0, 40)}…: ${payload.title} — ${payload.body}`);
  }
}

export class WebPushSender extends PushSender {
  constructor(config: Config) {
    super();
    setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY!, config.VAPID_PRIVATE_KEY!);
  }

  async send(target: PushTarget, payload: PushPayload) {
    try {
      await sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, JSON.stringify(payload), { TTL: 24 * 60 * 60 });
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      // 404/410: the browser dropped the subscription; forget it rather than retry forever.
      throw new SendError((e as Error).message, status === 404 || status === 410);
    }
  }
}

/** Subscriptions per user, and the fan-out the notification engine calls after each message. */
@Injectable()
export class PushService {
  private readonly logger = new Logger('Push');
  readonly enabled: boolean;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(SYSTEM_DB) private readonly db: Db,
    private readonly sender: PushSender,
  ) {
    this.enabled = Boolean(config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY);
  }

  publicKey() {
    return { enabled: this.enabled, publicKey: this.enabled ? this.config.VAPID_PUBLIC_KEY! : null };
  }

  async subscribe(input: PushSubscribeInput) {
    if (!this.enabled) throw new AppError('conflict', 'Push notifications are not set up on this server');
    const userId = currentUserId();
    await this.db
      .insert(pushSubscriptions)
      .values({ userId, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: input.userAgent })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: input.userAgent, lastSeenAt: new Date() } });
    return { ok: true };
  }

  async unsubscribe(endpoint: string) {
    await this.db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, currentUserId()), eq(pushSubscriptions.endpoint, endpoint)));
    return { ok: true };
  }

  /** Best effort to every device of the user; failures never block the WhatsApp/SMS delivery. */
  async notifyUser(userId: string, payload: PushPayload) {
    if (!this.enabled) return 0;
    const targets = await this.db.select({ id: pushSubscriptions.id, endpoint: pushSubscriptions.endpoint, p256dh: pushSubscriptions.p256dh, auth: pushSubscriptions.auth }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    let sent = 0;
    for (const t of targets) {
      try {
        await this.sender.send(t, payload);
        sent += 1;
      } catch (e) {
        if (e instanceof SendError && e.permanent) await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, t.id));
        else this.logger.warn(`push to user ${userId} failed: ${(e as Error).message}`);
      }
    }
    return sent;
  }
}

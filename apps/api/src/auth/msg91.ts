import { Injectable, Logger } from '@nestjs/common';
import type { Config } from '../config.js';
import { SmsSender } from './sms.js';

/**
 * MSG91, a DLT-registered Indian SMS provider. OTPs go through its OTP API; other texts through
 * a DLT-approved flow template whose single variable carries the message.
 */
@Injectable()
export class Msg91SmsSender extends SmsSender {
  private readonly logger = new Logger('MSG91');

  constructor(private readonly config: Config) {
    super();
  }

  private get headers() {
    return { authkey: this.config.MSG91_AUTH_KEY!, 'content-type': 'application/json' };
  }

  async sendOtp(phone: string, code: string) {
    const res = await fetch(`https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(this.config.MSG91_OTP_TEMPLATE_ID!)}&mobile=${encodeURIComponent(phone.replace(/^\+/, ''))}&otp=${code}`, { method: 'POST', headers: this.headers, body: '{}' });
    const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
    if (!res.ok || body.type === 'error') {
      this.logger.error(`OTP to ${phone} failed: ${body.message ?? res.status}`);
      throw new Error('Could not send the login code');
    }
  }

  async sendText(phone: string, text: string) {
    const res = await fetch('https://control.msg91.com/api/v5/flow/', {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ template_id: this.config.MSG91_TEXT_TEMPLATE_ID, sender: this.config.MSG91_SENDER_ID, recipients: [{ mobiles: phone.replace(/^\+/, ''), message: text }] }),
    });
    const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string };
    if (!res.ok || body.type === 'error') throw new Error(`MSG91 rejected the message: ${body.message ?? res.status}`);
    return body.message ?? `msg91-${Date.now()}`;
  }
}

// Payment gateways for online fee payment. The console gateway stands in during development and
// tests; Razorpay is the real one (orders API, checkout signature, webhook signature).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '@erp/shared';
import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from '../config.js';

export interface GatewayOrder {
  providerOrderId: string;
  /** Public key the browser checkout needs (null for the console gateway). */
  keyId: string | null;
}

function safeEqual(a: string, b: string) {
  return a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

@Injectable()
export class PaymentGateway {
  readonly name: 'console' | 'razorpay';

  constructor(@Inject(CONFIG) private readonly config: Config) {
    this.name = config.PAYMENT_PROVIDER;
  }

  /** Opens an order for `amount` rupees; `receipt` is our order id, echoed back by the gateway. */
  async createOrder(amount: number, receipt: string, notes: Record<string, string>): Promise<GatewayOrder> {
    if (this.name === 'console') return { providerOrderId: `order_console_${randomBytes(6).toString('hex')}`, keyId: null };
    const auth = Buffer.from(`${this.config.RAZORPAY_KEY_ID}:${this.config.RAZORPAY_KEY_SECRET}`).toString('base64');
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: { authorization: `Basic ${auth}`, 'content-type': 'application/json' },
      body: JSON.stringify({ amount: Math.round(amount * 100), currency: 'INR', receipt, notes }),
    });
    if (!res.ok) throw new AppError('conflict', `The payment gateway refused to open an order (${res.status})`);
    const order = (await res.json()) as { id: string };
    return { providerOrderId: order.id, keyId: this.config.RAZORPAY_KEY_ID ?? null };
  }

  /** The signature the checkout page hands back after a successful payment. */
  verifyCheckout(providerOrderId: string, providerPaymentId: string, signature: string): boolean {
    if (this.name === 'console') return signature === 'console' && this.config.NODE_ENV !== 'production';
    const expected = createHmac('sha256', this.config.RAZORPAY_KEY_SECRET!).update(`${providerOrderId}|${providerPaymentId}`).digest('hex');
    return safeEqual(expected, signature);
  }

  /** Webhook bodies are signed with a separate secret. */
  verifyWebhook(rawBody: Buffer, signature: string): boolean {
    const secret = this.config.RAZORPAY_WEBHOOK_SECRET;
    if (this.name !== 'razorpay' || !secret) return false;
    return safeEqual(createHmac('sha256', secret).update(rawBody).digest('hex'), signature);
  }
}

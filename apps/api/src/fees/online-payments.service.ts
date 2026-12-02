import { and, type Db, eq, invoices, paymentOrders, students, type Tx, withTenant } from '@erp/db';
import { AppError, type ConfirmOrderInput, type PayOnlineInput } from '@erp/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { loadInstitute, localDate } from '../common/institute.js';
import { currentTenant } from '../common/request-context.js';
import { APP_DB, AuditService, SYSTEM_DB, TenantDb } from '../core/core.module.js';
import { BillingService } from './billing.service.js';
import { num } from './fees.service.js';
import { PaymentGateway } from './gateway.js';

/** Online fee payment from the family app: open an order, confirm it, or settle it from a webhook. */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger('OnlinePayments');

  constructor(
    @Inject(SYSTEM_DB) private readonly systemDb: Db,
    @Inject(APP_DB) private readonly appDb: Db,
    private readonly tenantDb: TenantDb,
    private readonly gateway: PaymentGateway,
    private readonly billing: BillingService,
    private readonly audit: AuditService,
  ) {}

  /** Opens an order for the invoice balance (or a smaller part of it) and returns what the checkout needs. */
  createOrder(child: { id: string; name: string }, invoiceId: string, input: PayOnlineInput) {
    return this.tenantDb.run(async (tx) => {
      const { instituteId, userId } = currentTenant();
      const institute = await loadInstitute(tx);
      const inv = await this.billing.detail(tx, invoiceId);
      if (inv.studentId !== child.id) throw new AppError('not_found', 'Invoice not found');
      if (inv.status !== 'open' || inv.balance <= 0) throw new AppError('conflict', 'Nothing is due on this invoice');
      const amount = Math.round((input.amount ?? inv.balance) * 100) / 100;
      if (amount > inv.balance + 0.005) throw new AppError('invalid', `Amount exceeds the balance of Rs ${inv.balance}`);
      const [row] = await tx.insert(paymentOrders).values({ instituteId, invoiceId, studentId: child.id, amount: String(amount), provider: this.gateway.name, createdBy: userId }).returning({ id: paymentOrders.id });
      const order = await this.gateway.createOrder(amount, row!.id, { invoice: inv.number, student: child.name, institute: institute.name });
      await tx.update(paymentOrders).set({ providerOrderId: order.providerOrderId }).where(eq(paymentOrders.id, row!.id));
      await this.audit.record(tx, { action: 'fees.online.order', entity: 'invoice', entityId: invoiceId, after: { orderId: row!.id, amount, provider: this.gateway.name } });
      return {
        orderId: row!.id,
        provider: this.gateway.name,
        providerOrderId: order.providerOrderId,
        keyId: order.keyId,
        amount,
        currency: 'INR',
        description: `${inv.title} · ${inv.number}`,
        instituteName: institute.name,
        studentName: child.name,
      };
    });
  }

  /** The checkout page reports success; the signature proves it came from the gateway. */
  confirm(child: { id: string }, orderId: string, input: ConfirmOrderInput) {
    return this.tenantDb.run(async (tx) => {
      const { userId } = currentTenant();
      const [order] = await tx.select().from(paymentOrders).where(eq(paymentOrders.id, orderId));
      if (!order || order.studentId !== child.id) throw new AppError('not_found', 'Order not found');
      if (order.status === 'paid' && order.paymentId) return this.receiptOf(tx, order.paymentId);
      if (order.status !== 'created' || !order.providerOrderId) throw new AppError('conflict', `This order is ${order.status}`);
      if (!this.gateway.verifyCheckout(order.providerOrderId, input.providerPaymentId, input.signature)) throw new AppError('forbidden', 'The payment could not be verified');
      const paymentId = await this.settle(tx, order, input.providerPaymentId, userId);
      return this.receiptOf(tx, paymentId);
    });
  }

  /** Razorpay calls this when a payment is captured, even if the family closed the page. */
  async webhook(rawBody: Buffer, signature: string) {
    if (!this.gateway.verifyWebhook(rawBody, signature)) throw new AppError('forbidden', 'Bad signature');
    const body = JSON.parse(rawBody.toString('utf8')) as { event?: string; payload?: { payment?: { entity?: { id: string; order_id: string } } } };
    if (body.event !== 'payment.captured') return { handled: false };
    const entity = body.payload?.payment?.entity;
    if (!entity?.order_id) return { handled: false };
    const [order] = await this.systemDb.select({ id: paymentOrders.id, instituteId: paymentOrders.instituteId, status: paymentOrders.status }).from(paymentOrders).where(and(eq(paymentOrders.provider, 'razorpay'), eq(paymentOrders.providerOrderId, entity.order_id)));
    if (!order) {
      this.logger.warn(`webhook for unknown order ${entity.order_id}`);
      return { handled: false };
    }
    if (order.status === 'paid') return { handled: true };
    await withTenant(this.appDb, { instituteId: order.instituteId, userId: '' }, async (tx) => {
      const [fresh] = await tx.select().from(paymentOrders).where(eq(paymentOrders.id, order.id));
      if (fresh && fresh.status === 'created') await this.settle(tx, fresh, entity.id, null);
    });
    return { handled: true };
  }

  /** Records the payment against the invoice and closes the order; idempotent per order. */
  private async settle(tx: Tx, order: typeof paymentOrders.$inferSelect, providerPaymentId: string, userId: string | null) {
    const institute = await loadInstitute(tx, order.instituteId);
    const paid = await this.billing.recordPaymentIn(tx, order.invoiceId, { amount: num(order.amount), method: 'online', reference: providerPaymentId, paidOn: localDate(institute.timezone), note: null }, { instituteId: order.instituteId, userId });
    await tx.update(paymentOrders).set({ status: 'paid', providerPaymentId, paymentId: paid.paymentId }).where(eq(paymentOrders.id, order.id));
    return paid.paymentId;
  }

  private async receiptOf(tx: Tx, paymentId: string) {
    const receipt = await this.billing.receipt(tx, paymentId);
    return { paymentId, receiptNo: receipt.receiptNo, amount: receipt.amount, balance: receipt.balance };
  }

  /** For the office: recent online orders and their state. */
  orders(limit = 50) {
    return this.tenantDb.run((tx) =>
      tx
        .select({ id: paymentOrders.id, invoiceId: paymentOrders.invoiceId, invoiceNumber: invoices.number, studentName: students.name, amount: paymentOrders.amount, provider: paymentOrders.provider, providerOrderId: paymentOrders.providerOrderId, status: paymentOrders.status, createdAt: paymentOrders.createdAt })
        .from(paymentOrders)
        .innerJoin(invoices, eq(invoices.id, paymentOrders.invoiceId))
        .innerJoin(students, eq(students.id, paymentOrders.studentId))
        .orderBy(paymentOrders.createdAt)
        .limit(limit),
    );
  }
}

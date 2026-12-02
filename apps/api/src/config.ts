import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().startsWith('postgres'),
    SYSTEM_DATABASE_URL: z.string().startsWith('postgres'),
    JWT_SECRET: z.string().min(32),
    SMS_PROVIDER: z.enum(['console', 'msg91']).default('console'),
    MSG91_AUTH_KEY: z.string().optional(),
    MSG91_SENDER_ID: z.string().optional(),
    MSG91_OTP_TEMPLATE_ID: z.string().optional(),
    MSG91_TEXT_TEMPLATE_ID: z.string().optional(),
    /** Login codes a number may request per hour; keep the default in production. */
    OTP_MAX_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(5),
    /** console = log messages (development); meta = WhatsApp Cloud API. */
    WHATSAPP_PROVIDER: z.enum(['console', 'meta']).default('console'),
    WHATSAPP_TOKEN: z.string().optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    WHATSAPP_GRAPH_VERSION: z.string().default('v23.0'),
    /** Verifies status webhooks (X-Hub-Signature-256). Webhooks are refused while unset. */
    WHATSAPP_APP_SECRET: z.string().optional(),
    WHATSAPP_VERIFY_TOKEN: z.string().optional(),
    /** off in tests, which drive the worker by hand. */
    NOTIFICATIONS_WORKER: z.enum(['on', 'off']).default('on'),
    /** Base URL for links sent to families (report cards, files, circulars). */
    PUBLIC_APP_URL: z.url().default('http://localhost:3000'),
    /** Local folder for uploaded files (development). Production swaps FileStorage for S3. */
    FILE_STORAGE_DIR: z.string().optional(),
    /** 'local' keeps files on disk; 's3' uses any S3-compatible bucket (AWS, R2, MinIO). */
    FILE_STORAGE: z.enum(['local', 's3']).default('local'),
    S3_BUCKET: z.string().optional(),
    S3_REGION: z.string().optional(),
    S3_ENDPOINT: z.url().optional(),
    S3_ACCESS_KEY_ID: z.string().optional(),
    S3_SECRET_ACCESS_KEY: z.string().optional(),
    S3_FORCE_PATH_STYLE: z.coerce.boolean().default(false),
    /** Requests per minute per IP: all routes, and the stricter limit for sign-in routes. 0 turns a limit off. */
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).default(600),
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(0).default(30),
    /** Set when a reverse proxy (nginx, a load balancer) sits in front, so client IPs are read from X-Forwarded-For. */
    TRUST_PROXY: z.coerce.boolean().default(false),
    /** Web Push for the installed apps; generate with node apps/api/scripts/vapid-keys.mjs. Off when unset. */
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
    /** Turns on the AI assistant (office copilot, remark and circular drafts). Off when unset. */
    ANTHROPIC_API_KEY: z.string().optional(),
    /** Online fee payments: 'console' simulates a gateway for development; 'razorpay' needs the keys below. */
    PAYMENT_PROVIDER: z.enum(['console', 'razorpay']).default('console'),
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    AI_MODEL: z.string().default('claude-opus-5-5'),
  })
  .refine((env) => env.WHATSAPP_PROVIDER !== 'meta' || (env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID), {
    message: 'WHATSAPP_PROVIDER=meta needs WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID',
  })
  .refine((env) => env.PAYMENT_PROVIDER !== 'razorpay' || (env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET), {
    message: 'PAYMENT_PROVIDER=razorpay needs RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET',
  })
  .refine((env) => env.SMS_PROVIDER !== 'msg91' || (env.MSG91_AUTH_KEY && env.MSG91_OTP_TEMPLATE_ID && env.MSG91_TEXT_TEMPLATE_ID && env.MSG91_SENDER_ID), {
    message: 'SMS_PROVIDER=msg91 needs MSG91_AUTH_KEY, MSG91_SENDER_ID, MSG91_OTP_TEMPLATE_ID and MSG91_TEXT_TEMPLATE_ID',
  })
  .refine((env) => env.FILE_STORAGE !== 's3' || env.S3_BUCKET, { message: 'FILE_STORAGE=s3 needs S3_BUCKET' })
  .refine((env) => !(env.NODE_ENV === 'production' && env.SMS_PROVIDER === 'console'), {
    message: 'SMS_PROVIDER=console prints OTPs to the log and must not be used in production',
  });

export type Config = z.infer<typeof envSchema>;

export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join('.') || 'env'}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  return parsed.data;
}

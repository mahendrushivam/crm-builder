import 'dotenv/config';

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

/**
 * Express `trust proxy` setting. Needed behind a load balancer / reverse proxy so `req.ip`
 * (used for rate limiting) is the client's IP, not the proxy's. Accepts true/false, a hop
 * count, or a comma-separated list of trusted addresses/subnets.
 */
function parseTrustProxy(value: string | undefined): boolean | number | string {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

export const env = {
  databaseUrl: required('DATABASE_URL'),
  jwtSecret: required('JWT_SECRET'),
  port: Number(process.env.PORT ?? 4000),
  uploadDir: process.env.UPLOAD_DIR ?? './uploads',
  clientOrigin: process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
};

export const MAIL_TRANSPORTS = ['console', 'memory', 'mailpit', 'brevo'] as const;
export type MailTransportName = (typeof MAIL_TRANSPORTS)[number];

/**
 * Email settings (docs/roadmap/README.md §3.5). Read on each call rather than at startup, so tests
 * and operators can switch transports without touching module state.
 */
export function mailConfig() {
  const transport = (process.env.MAIL_TRANSPORT ?? 'console') as MailTransportName;
  if (!MAIL_TRANSPORTS.includes(transport)) {
    throw new Error(`MAIL_TRANSPORT must be one of ${MAIL_TRANSPORTS.join(', ')}`);
  }
  return {
    transport,
    from: process.env.MAIL_FROM ?? 'no-reply@crmbuilder.local',
    fromName: process.env.MAIL_FROM_NAME ?? 'CRM Builder',
    replyTo: process.env.MAIL_REPLY_TO || null,
    brevoApiKey: process.env.BREVO_API_KEY ?? '',
    brevoWebhookSecret: process.env.BREVO_WEBHOOK_SECRET ?? '',
    mailpitUrl: (process.env.MAILPIT_URL ?? 'http://localhost:8025').replace(/\/$/, ''),
    /** Public URL of the web app, used for links in emails. */
    appBaseUrl: (process.env.APP_BASE_URL ?? env.clientOrigin).replace(/\/$/, ''),
  };
}

/** The pre-invitation "add user with a password" endpoint. Off unless explicitly enabled (M4 retirement). */
export function legacyUserCreateEnabled(): boolean {
  return process.env.LEGACY_USER_CREATE === 'true';
}

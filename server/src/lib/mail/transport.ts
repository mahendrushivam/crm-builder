import { mailConfig, type MailTransportName } from '../../env.js';

/**
 * Where email goes (docs/roadmap/README.md §3.5). Everything above this interface (outbox, templates)
 * is provider-agnostic: `console` for local dev without Mailpit, `memory` for tests, `mailpit` for
 * dev/CI (its HTTP send API, so no SMTP dependency), and `brevo` for staging/production.
 */

export interface OutgoingEmail {
  to: string;
  toName?: string | null;
  subject: string;
  html: string;
  text: string;
  replyTo?: string | null;
  /** Display name for the sender, e.g. "Acme Inc via CRM Builder". */
  fromName?: string | null;
  /** Provider tags, e.g. ["invitation"]. */
  tags?: string[];
}

export interface SendResult {
  /** The provider's id for the message; Brevo webhooks refer to it. */
  messageId: string | null;
}

export interface MailTransport {
  readonly name: MailTransportName;
  send(email: OutgoingEmail): Promise<SendResult>;
}

/** The provider rejected the message itself (e.g. invalid address); retrying won't help. */
export class PermanentMailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentMailError';
  }
}

type FetchLike = typeof fetch;

/** Brevo message ids look like "<202612…@smtp-relay.mailin.fr>"; store and match them without brackets. */
export function normalizeMessageId(id: string | null | undefined): string | null {
  if (!id) return null;
  const trimmed = id.trim().replace(/^<|>$/g, '');
  return trimmed === '' ? null : trimmed;
}

async function failure(provider: string, response: Response): Promise<Error> {
  let detail = '';
  try {
    detail = (await response.text()).slice(0, 300);
  } catch {
    // ignore unreadable bodies
  }
  const message = `${provider} returned ${response.status}${detail ? `: ${detail}` : ''}`;
  // 4xx means the request itself is wrong, except rate limits and auth/config problems (fixable by ops).
  const permanent =
    response.status >= 400 &&
    response.status < 500 &&
    ![401, 403, 408, 429].includes(response.status);
  return permanent ? new PermanentMailError(message) : new Error(message);
}

export class ConsoleTransport implements MailTransport {
  readonly name = 'console' as const;
  async send(email: OutgoingEmail): Promise<SendResult> {
    console.log(
      `[mail] To: ${email.to}\n[mail] Subject: ${email.subject}\n${email.text}\n[mail] ---`,
    );
    return { messageId: null };
  }
}

/** Keeps sent email in memory. Tests inspect `sent` and queue failures with `failNext`. */
export class MemoryTransport implements MailTransport {
  readonly name = 'memory' as const;
  readonly sent: OutgoingEmail[] = [];
  private failures: Error[] = [];
  private counter = 0;

  failNext(error: Error = new Error('Simulated provider outage')) {
    this.failures.push(error);
  }

  reset() {
    this.sent.length = 0;
    this.failures = [];
  }

  async send(email: OutgoingEmail): Promise<SendResult> {
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.sent.push(email);
    this.counter += 1;
    return { messageId: `memory-${this.counter}@test` };
  }
}

/** Mailpit's HTTP API (POST /api/v1/send): catches all mail locally and shows it in a web UI. */
export class MailpitTransport implements MailTransport {
  readonly name = 'mailpit' as const;
  constructor(
    private readonly baseUrl: string,
    private readonly from: { email: string; name: string },
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async send(email: OutgoingEmail): Promise<SendResult> {
    const response = await this.fetchImpl(`${this.baseUrl}/api/v1/send`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        From: { Email: this.from.email, Name: email.fromName ?? this.from.name },
        To: [{ Email: email.to, Name: email.toName ?? '' }],
        ReplyTo: email.replyTo ? [{ Email: email.replyTo }] : [],
        Subject: email.subject,
        Text: email.text,
        HTML: email.html,
        Tags: email.tags ?? [],
      }),
    });
    if (!response.ok) throw await failure('Mailpit', response);
    const body = (await response.json().catch(() => ({}))) as { ID?: string };
    return { messageId: normalizeMessageId(body.ID) };
  }
}

/** Brevo transactional email API. Plain fetch, no SDK. */
export class BrevoTransport implements MailTransport {
  readonly name = 'brevo' as const;
  static readonly ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async send(email: OutgoingEmail): Promise<SendResult> {
    if (!this.apiKey) throw new Error('BREVO_API_KEY is not set');
    const response = await this.fetchImpl(BrevoTransport.ENDPOINT, {
      method: 'POST',
      headers: {
        'api-key': this.apiKey,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { email: this.from.email, name: email.fromName ?? this.from.name },
        to: [email.toName ? { email: email.to, name: email.toName } : { email: email.to }],
        ...(email.replyTo ? { replyTo: { email: email.replyTo } } : {}),
        subject: email.subject,
        htmlContent: email.html,
        textContent: email.text,
        ...(email.tags?.length ? { tags: email.tags } : {}),
      }),
    });
    if (!response.ok) throw await failure('Brevo', response);
    const body = (await response.json().catch(() => ({}))) as { messageId?: string };
    return { messageId: normalizeMessageId(body.messageId) };
  }
}

let override: MailTransport | null = null;
const cache = new Map<string, MailTransport>();

/** The transport configured by MAIL_TRANSPORT (or a test override). */
export function getMailTransport(): MailTransport {
  if (override) return override;
  const config = mailConfig();
  const from = { email: config.from, name: config.fromName };
  const key = `${config.transport}|${config.mailpitUrl}|${config.brevoApiKey}|${config.from}|${config.fromName}`;
  let transport = cache.get(key);
  if (!transport) {
    switch (config.transport) {
      case 'memory':
        transport = new MemoryTransport();
        break;
      case 'mailpit':
        transport = new MailpitTransport(config.mailpitUrl, from);
        break;
      case 'brevo':
        transport = new BrevoTransport(config.brevoApiKey, from);
        break;
      default:
        transport = new ConsoleTransport();
    }
    cache.set(key, transport);
  }
  return transport;
}

/** Tests: route all mail through the given transport (null restores the configured one). */
export function setMailTransport(transport: MailTransport | null) {
  override = transport;
}

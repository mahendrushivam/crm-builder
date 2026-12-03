import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { companies, passwordResetTokens, type users } from '../../db/schema.js';
import { mailConfig } from '../../env.js';
import { displayName } from '../../lib/displayName.js';
import { enqueueEmail } from '../../lib/mail/outbox.js';
import { passwordResetEmail } from '../../lib/mail/templates.js';
import { RESET_TOKEN_TTL_MS, generateResetToken, hashResetToken } from '../../lib/resetToken.js';

export function resetPasswordUrl(token: string): string {
  return `${mailConfig().appBaseUrl}/reset-password?token=${encodeURIComponent(token)}`;
}

/**
 * Creates a single-use reset token and queues the reset email in one transaction.
 * Returns the raw token (only ever shown outside production, for local testing).
 */
export async function sendPasswordReset(
  user: Pick<typeof users.$inferSelect, 'id' | 'email' | 'name' | 'companyId'>,
  requestedBy?: string | null,
): Promise<string> {
  const token = generateResetToken();
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  await db.transaction(async (tx) => {
    const [company] = await tx
      .select({ name: companies.name })
      .from(companies)
      .where(eq(companies.id, user.companyId));
    await tx
      .insert(passwordResetTokens)
      .values({ userId: user.id, tokenHash: hashResetToken(token), expiresAt });
    await enqueueEmail(tx, {
      companyId: user.companyId,
      kind: 'password_reset',
      to: user.email,
      related: { type: 'user', id: user.id },
      message: passwordResetEmail({
        companyName: company?.name ?? 'your company',
        name: displayName(user),
        resetUrl: resetPasswordUrl(token),
        expiresInMinutes: Math.round(RESET_TOKEN_TTL_MS / 60_000),
        requestedBy,
      }),
    });
  });
  return token;
}

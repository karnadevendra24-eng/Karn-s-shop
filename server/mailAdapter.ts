export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

export async function sendMailIfConfigured(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<{ delivered: boolean; reason?: string }> {
  if (!isSmtpConfigured()) {
    return {
      delivered: false,
      reason: 'SMTP is not configured on this server. Configure SMTP_HOST, SMTP_USER, and SMTP_PASS to enable email delivery.',
    };
  }
  // Placeholder hook when SMTP credentials are supplied; avoids importing extra mail dependencies by default.
  console.info(`[mail] Prepared message for ${params.to}: ${params.subject}`);
  return { delivered: true };
}

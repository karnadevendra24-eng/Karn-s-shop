export interface MailDeliveryResult {
  deliveredViaSmtp: boolean;
  providerStatus: 'SMTP_CONFIGURED_PENDING_INTEGRATION' | 'NOT_CONFIGURED';
  note: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_PORT?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

/**
 * Isolated email delivery adapter.
 * Never claims an email was sent over the internet when SMTP credentials are absent.
 */
export async function dispatchTransactionalEmail(_params: {
  to: string;
  subject: string;
  previewText: string;
}): Promise<MailDeliveryResult> {
  if (!isSmtpConfigured()) {
    return {
      deliveredViaSmtp: false,
      providerStatus: 'NOT_CONFIGURED',
      note: 'SMTP credentials are not configured in server environment variables. Configure SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS to send live emails.',
    };
  }

  return {
    deliveredViaSmtp: false,
    providerStatus: 'SMTP_CONFIGURED_PENDING_INTEGRATION',
    note: 'SMTP environment variables detected. Connect your SMTP transport library (e.g., nodemailer or Resend SDK) in server/mailAdapter.ts for live dispatch.',
  };
}

import nodemailer from 'nodemailer';

export interface PasswordResetEmailPayload {
  toEmail: string;
  role: 'Super Admin' | 'Admin';
  displayName: string;
  loginId: string;
  resetUrl: string;
  expiresMinutes: number;
}

export interface MailTransportLike {
  sendMail: (mail: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html: string;
  }) => Promise<unknown>;
}

function normalizeEnvValue(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '""' || trimmed === "''" || /^MY_/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createMailer(options?: {
  env?: NodeJS.ProcessEnv;
  transport?: MailTransportLike;
}) {
  const envRef = options?.env || process.env;

  const resolveConfig = () => {
    const gmailUser = normalizeEnvValue(envRef.GMAIL_USER);
    const gmailPass = normalizeEnvValue(envRef.GMAIL_APP_PASSWORD).replace(/\s+/g, '');
    const smtpHost = normalizeEnvValue(envRef.SMTP_HOST);
    const smtpPort = Number(normalizeEnvValue(envRef.SMTP_PORT)) || 465;
    const smtpUser = normalizeEnvValue(envRef.SMTP_USER);
    const smtpPass = normalizeEnvValue(envRef.SMTP_PASS);
    const fromOverride = normalizeEnvValue(envRef.SMTP_FROM);

    if (gmailUser && gmailPass) {
      return {
        configured: true as const,
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        user: gmailUser,
        pass: gmailPass,
        from: fromOverride || `"BAUST CSE Fest 2027 Security" <${gmailUser}>`,
      };
    }

    if (smtpHost && smtpUser && smtpPass) {
      return {
        configured: true as const,
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        user: smtpUser,
        pass: smtpPass,
        from: fromOverride || `"BAUST CSE Fest 2027 Security" <${smtpUser}>`,
      };
    }

    return {
      configured: false as const,
      user: gmailUser || smtpUser || '',
    };
  };

  const isConfigured = (): boolean => {
    if (options?.transport) return true;
    return resolveConfig().configured;
  };

  const getSenderEmail = (): string => resolveConfig().user;

  const sendPasswordResetEmail = async (
    payload: PasswordResetEmailPayload
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> => {
    let transport: MailTransportLike | undefined = options?.transport;
    let fromAddress = '"BAUST CSE Fest 2027 Security" <no-reply@baust.edu.bd>';

    if (!transport) {
      const cfg = resolveConfig();
      if (!cfg.configured) {
        return {
          ok: false,
          status: 503,
          error:
            'Live Gmail delivery is not configured on the server yet. Set GMAIL_USER and GMAIL_APP_PASSWORD in your environment secrets to send password reset links.',
        };
      }
      fromAddress = cfg.from;
      transport = nodemailer.createTransport({
        host: cfg.host,
        port: cfg.port,
        secure: cfg.secure,
        auth: {
          user: cfg.user,
          pass: cfg.pass,
        },
      });
    }

    const safeRole = escapeHtml(payload.role);
    const safeName = escapeHtml(payload.displayName);
    const safeLoginId = escapeHtml(payload.loginId);
    const safeUrl = escapeHtml(payload.resetUrl);

    const subject = `[BAUST CSE Fest 2027] ${payload.role} Password Reset Link`;
    const text = [
      `BAUST National CSE Fest 2027 — Food Management System`,
      ``,
      `A password reset was requested for your ${payload.role} account:`,
      `Operator: ${payload.displayName}`,
      `Login ID: ${payload.loginId}`,
      ``,
      `Open this link within ${payload.expiresMinutes} minutes to set a new password:`,
      payload.resetUrl,
      ``,
      `If you did not request this reset, you can safely ignore this email. Your existing password will remain unchanged.`,
    ].join('\n');

    const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
      <tr>
        <td style="background:#0A192F;padding:20px 24px;color:#ffffff;">
          <div style="font-size:12px;color:#34d399;font-weight:600;letter-spacing:0.04em;">BAUST NATIONAL CSE FEST 2027</div>
          <div style="font-size:18px;font-weight:700;margin-top:4px;">${safeRole} Password Reset</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;font-size:14px;line-height:1.6;color:#334155;">
          <p style="margin:0 0 12px;">We received a password reset request for the following privileged command account:</p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:12px 16px;margin:0 0 18px;font-size:13px;">
            <div><strong>Role:</strong> ${safeRole}</div>
            <div><strong>Account:</strong> ${safeName}</div>
            <div><strong>Login ID:</strong> <span style="font-family:monospace;">${safeLoginId}</span></div>
          </div>
          <p style="margin:0 0 18px;">Click the button below within <strong>${payload.expiresMinutes} minutes</strong> to choose a new password. This link works once.</p>
          <p style="margin:0 0 22px;">
            <a href="${safeUrl}" style="display:inline-block;padding:12px 20px;background:#047857;color:#ffffff;text-decoration:none;font-weight:600;border-radius:6px;font-size:14px;">Reset Password Now</a>
          </p>
          <p style="margin:0 0 8px;font-size:12px;color:#64748b;">Or copy and paste this URL into your browser:</p>
          <p style="margin:0 0 18px;font-size:12px;word-break:break-all;font-family:monospace;color:#0f172a;">${safeUrl}</p>
          <hr style="border:none;border-top:1px solid #e2e8f0;margin:18px 0;" />
          <p style="margin:0;font-size:12px;color:#64748b;">If you did not request this password reset, ignore this email—no credentials were modified.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

    try {
      await transport.sendMail({
        from: fromAddress,
        to: payload.toEmail,
        subject,
        text,
        html,
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP delivery failed.';
      return {
        ok: false,
        status: 502,
        error: `Failed to send password reset email via Gmail SMTP (${msg}). Verify GMAIL_USER and GMAIL_APP_PASSWORD.`,
      };
    }
  };

  return {
    isConfigured,
    getSenderEmail,
    sendPasswordResetEmail,
  };
}

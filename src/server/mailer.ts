import nodemailer from 'nodemailer';

export type EmailDeliveryProvider = 'smtp' | 'resend' | 'not_configured';
export type SmsDeliveryProvider = 'not_configured' | 'twilio_env_present_unwired';

export interface MessagingDeliveryStatus {
  email: {
    configured: boolean;
    provider: EmailDeliveryProvider;
    isProductionDelivery: boolean;
    modeLabel: string;
    requiredEnvVars: string[];
    note: string;
  };
  sms: {
    configured: boolean;
    provider: SmsDeliveryProvider;
    isProductionDelivery: boolean;
    modeLabel: string;
    requiredEnvVars: string[];
    note: string;
  };
}

export interface SendOtpEmailParams {
  to: string;
  code: string;
  purpose: 'email_verify' | 'mfa' | 'password_reset';
  expiresInMinutes: number;
  displayName?: string;
}

export interface SendOtpEmailResult {
  sent: boolean;
  provider: EmailDeliveryProvider;
  isProductionDelivery: boolean;
  error?: string;
}

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getMessagingDeliveryStatus(env: NodeJS.ProcessEnv = process.env): MessagingDeliveryStatus {
  const hasSmtp = Boolean(
    env.SMTP_HOST?.trim() &&
      env.SMTP_USER?.trim() &&
      env.SMTP_PASS?.trim(),
  );
  const hasResend = Boolean(env.RESEND_API_KEY?.trim() && env.SMTP_FROM?.trim());
  const emailProvider: EmailDeliveryProvider = hasSmtp ? 'smtp' : hasResend ? 'resend' : 'not_configured';

  const hasTwilioEnv = Boolean(
    env.TWILIO_ACCOUNT_SID?.trim() &&
      env.TWILIO_AUTH_TOKEN?.trim() &&
      env.TWILIO_FROM_NUMBER?.trim(),
  );

  return {
    email: {
      configured: emailProvider !== 'not_configured',
      provider: emailProvider,
      isProductionDelivery: emailProvider !== 'not_configured',
      modeLabel:
        emailProvider === 'smtp'
          ? 'SMTP Email Delivery Active'
          : emailProvider === 'resend'
            ? 'Resend Email API Active'
            : 'Preview Mode (Not Production Email Delivery)',
      requiredEnvVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'],
      note:
        emailProvider !== 'not_configured'
          ? 'Six-digit verification codes are delivered directly to the recipient email inbox.'
          : 'Configure SMTP credentials (or RESEND_API_KEY + SMTP_FROM) in server Secrets to enable real email OTP delivery.',
    },
    sms: {
      configured: false,
      provider: hasTwilioEnv ? 'twilio_env_present_unwired' : 'not_configured',
      isProductionDelivery: false,
      modeLabel: hasTwilioEnv ? 'SMS Credentials Present (Gateway Verification Pending)' : 'SMS Not Configured',
      requiredEnvVars: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_FROM_NUMBER'],
      note: 'SMS OTP requires a separate verified SMS carrier integration and is not active.',
    },
  };
}

export function buildOtpEmailContent(params: SendOtpEmailParams): {
  subject: string;
  text: string;
  html: string;
} {
  const safeCode = escapeHtml(params.code);
  const safeName = escapeHtml(params.displayName || 'ONE JUNUBI Member');
  const mins = Math.max(1, Math.floor(params.expiresInMinutes));

  const label =
    params.purpose === 'password_reset'
      ? 'Password Reset Verification Code'
      : params.purpose === 'mfa'
        ? 'Two-Factor Security Code'
        : 'Email Verification Code';

  const subject = `ONE JUNUBI — Your ${label}: ${params.code}`;
  const text = [
    `Hello ${params.displayName || 'ONE JUNUBI Member'},`,
    '',
    `Your 6-digit ONE JUNUBI ${label.toLowerCase()} is: ${params.code}`,
    '',
    `This code expires in ${mins} minutes. Do not share it with anyone.`,
    'If you did not request this code, you can safely ignore this message.',
    '',
    'ONE JUNUBI — ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
    'Cairo, Egypt · onejunubi.2020@gmail.com',
  ].join('\n');

  const html = `<!doctype html>
<html>
  <body style="font-family:Arial,Helvetica,sans-serif;background:#0a0b0e;color:#f8fafc;padding:24px;margin:0;">
    <div style="max-width:480px;margin:0 auto;background:#13151c;border:1px solid #262b38;border-radius:16px;padding:28px;">
      <p style="margin:0 0 8px;color:#f59e0b;font-weight:700;letter-spacing:0.08em;font-size:12px;">ONE JUNUBI</p>
      <h1 style="margin:0 0 12px;font-size:20px;color:#ffffff;">${escapeHtml(label)}</h1>
      <p style="margin:0 0 20px;font-size:14px;color:#cbd5e1;line-height:1.5;">
        Hello ${safeName}, enter this 6-digit code in ONE JUNUBI to continue:
      </p>
      <div style="background:#0a0b0e;border:1px solid #f59e0b;border-radius:12px;padding:16px;text-align:center;margin:0 0 20px;">
        <span style="font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:0.25em;color:#f59e0b;">${safeCode}</span>
      </div>
      <p style="margin:0 0 8px;font-size:12px;color:#94a3b8;">
        Expires in ${mins} minutes. Never share this code with anyone.
      </p>
      <p style="margin:0;font-size:12px;color:#64748b;">
        If you did not request this verification code, please ignore this email.
      </p>
      <hr style="border:none;border-top:1px solid #262b38;margin:20px 0;" />
      <p style="margin:0;font-size:11px;color:#64748b;">
        ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME · Cairo, Egypt
      </p>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

export async function sendOtpEmail(
  params: SendOtpEmailParams,
  env: NodeJS.ProcessEnv = process.env,
): Promise<SendOtpEmailResult> {
  const status = getMessagingDeliveryStatus(env);
  if (!status.email.configured) {
    return {
      sent: false,
      provider: 'not_configured',
      isProductionDelivery: false,
      error: 'Email provider is not configured on this server.',
    };
  }

  const fromAddress = (env.SMTP_FROM || env.SMTP_USER || 'onejunubi.2020@gmail.com').trim();
  const { subject, text, html } = buildOtpEmailContent(params);

  if (status.email.provider === 'smtp') {
    const port = Number(env.SMTP_PORT || 587);
    const secure = env.SMTP_SECURE === 'true' || port === 465;
    try {
      const transporter = nodemailer.createTransport({
        host: env.SMTP_HOST!.trim(),
        port,
        secure,
        auth: {
          user: env.SMTP_USER!.trim(),
          pass: env.SMTP_PASS!.trim(),
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 12000,
      });
      await transporter.sendMail({
        from: fromAddress,
        to: params.to,
        subject,
        text,
        html,
      });
      return {
        sent: true,
        provider: 'smtp',
        isProductionDelivery: true,
      };
    } catch (err) {
      return {
        sent: false,
        provider: 'smtp',
        isProductionDelivery: true,
        error: err instanceof Error ? err.message : 'SMTP delivery failed.',
      };
    }
  }

  // Resend HTTPS API path
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY!.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [params.to],
        subject,
        text,
        html,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      return {
        sent: false,
        provider: 'resend',
        isProductionDelivery: true,
        error: `Email API rejected request (HTTP ${response.status}).`,
      };
    }
    return {
      sent: true,
      provider: 'resend',
      isProductionDelivery: true,
    };
  } catch (err) {
    return {
      sent: false,
      provider: 'resend',
      isProductionDelivery: true,
      error: err instanceof Error ? err.message : 'Email API delivery failed.',
    };
  }
}

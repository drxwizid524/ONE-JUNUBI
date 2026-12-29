import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOtpEmailContent,
  escapeHtml,
  getMessagingDeliveryStatus,
  sendOtpEmail,
} from './mailer.ts';

test('getMessagingDeliveryStatus reports preview mode honestly when no SMTP/Resend env vars exist', () => {
  const status = getMessagingDeliveryStatus({});
  assert.equal(status.email.configured, false);
  assert.equal(status.email.provider, 'not_configured');
  assert.equal(status.email.isProductionDelivery, false);
  assert.match(status.email.modeLabel, /Not Production/i);
  assert.equal(status.sms.configured, false);
  assert.equal(status.sms.isProductionDelivery, false);
});

test('getMessagingDeliveryStatus detects SMTP when host, user, and pass are all present', () => {
  const status = getMessagingDeliveryStatus({
    SMTP_HOST: 'smtp.example.org',
    SMTP_PORT: '587',
    SMTP_USER: 'mailer',
    SMTP_PASS: 'secret-placeholder',
  });
  assert.equal(status.email.configured, true);
  assert.equal(status.email.provider, 'smtp');
  assert.equal(status.email.isProductionDelivery, true);
});

test('getMessagingDeliveryStatus requires SMTP_PASS before enabling SMTP mode', () => {
  const status = getMessagingDeliveryStatus({
    SMTP_HOST: 'smtp.example.org',
    SMTP_USER: 'mailer',
  });
  assert.equal(status.email.configured, false);
  assert.equal(status.email.provider, 'not_configured');
});

test('getMessagingDeliveryStatus detects Resend HTTPS provider when key and sender exist', () => {
  const status = getMessagingDeliveryStatus({
    RESEND_API_KEY: 're_test_placeholder',
    SMTP_FROM: 'noreply@onejunubi.example',
  });
  assert.equal(status.email.configured, true);
  assert.equal(status.email.provider, 'resend');
  assert.equal(status.email.isProductionDelivery, true);
});

test('escapeHtml and buildOtpEmailContent neutralize HTML injection in display names', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  const mail = buildOtpEmailContent({
    to: 'user@example.org',
    code: '482910',
    purpose: 'password_reset',
    expiresInMinutes: 10,
    displayName: '<img src=x onerror=alert(1)>',
  });
  assert.match(mail.subject, /482910/);
  assert.doesNotMatch(mail.html, /<img src=x/);
  assert.match(mail.html, /&lt;img src=x/);
  assert.match(mail.text, /10 minutes/);
});

test('sendOtpEmail never claims delivery succeeded when email transport is unconfigured', async () => {
  const result = await sendOtpEmail(
    {
      to: 'user@example.org',
      code: '123456',
      purpose: 'email_verify',
      expiresInMinutes: 10,
    },
    {},
  );
  assert.equal(result.sent, false);
  assert.equal(result.isProductionDelivery, false);
  assert.equal(result.provider, 'not_configured');
});

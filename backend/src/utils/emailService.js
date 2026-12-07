const nodemailer = require('nodemailer');

function getEmailConfig() {
  const user = process.env.GMAIL_USER ? String(process.env.GMAIL_USER).trim() : '';
  const pass = process.env.GMAIL_APP_PASSWORD
    ? String(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, '').trim()
    : '';
  const from = process.env.EMAIL_FROM ? String(process.env.EMAIL_FROM).trim() : '';

  const isPlaceholder = (val) =>
    !val ||
    val.toLowerCase().startsWith('your_') ||
    val.toLowerCase().startsWith('replace_') ||
    val.toLowerCase().includes('example.com');

  const configured = Boolean(user && pass && !isPlaceholder(user) && !isPlaceholder(pass));

  return {
    configured,
    user,
    pass,
    from: from && !isPlaceholder(from) ? from : `"SM BRAND Admin" <${user}>`
  };
}

function isEmailConfigured() {
  return getEmailConfig().configured;
}

function escapeHtml(str) {
  return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[c]);
}

function buildOtpEmailHtml({ name, otp, expiresMinutes }) {
  const safeName = escapeHtml(name || 'Administrator');
  const safeOtp = escapeHtml(otp);

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>SM BRAND Password Reset Code</title>
</head>
<body style="margin:0;padding:0;background-color:#0a0a0b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f4f4f5;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0a0a0b;padding:36px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#111113;border:1px solid #26262a;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:32px 32px 24px;border-bottom:1px solid #26262a;text-align:center;">
              <div style="display:inline-block;width:44px;height:44px;line-height:44px;border-radius:10px;background-color:#f4f4f5;color:#0a0a0b;font-weight:800;font-size:18px;letter-spacing:-0.04em;">SM</div>
              <div style="margin-top:14px;font-size:18px;font-weight:700;color:#f4f4f5;letter-spacing:-0.02em;">SM BRAND Admin Portal</div>
              <div style="margin-top:4px;font-size:13px;color:#8e8e96;">Password Recovery Verification</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#f4f4f5;">Hello ${safeName},</p>
              <p style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#a1a1aa;">
                We received a request to reset the password for your SM BRAND administrator account. Enter the 6-digit verification code below to proceed:
              </p>
              <div style="background-color:#161618;border:1px solid #323238;border-radius:12px;padding:22px;text-align:center;margin:0 0 24px;">
                <div style="font-size:32px;font-weight:800;letter-spacing:0.28em;color:#f4f4f5;font-family:'Courier New',Courier,monospace;padding-left:0.28em;">${safeOtp}</div>
              </div>
              <p style="margin:0 0 12px;font-size:13.5px;line-height:1.6;color:#a1a1aa;">
                This code expires in <strong style="color:#f4f4f5;">${expiresMinutes} minutes</strong> and can only be used once.
              </p>
              <p style="margin:0;font-size:13px;line-height:1.6;color:#71717a;">
                If you did not request a password reset, you can safely ignore this email. Your existing password remains unchanged.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;border-top:1px solid #26262a;background-color:#0d0d0f;text-align:center;">
              <div style="font-size:12px;color:#71717a;">SM BRAND Industrial Packaging Systems &bull; Security Notification</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendOtpEmail({ to, name, otp, expiresMinutes = 10 }) {
  const cfg = getEmailConfig();
  if (!cfg.configured) {
    const err = new Error('Gmail SMTP credentials are not configured.');
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: cfg.user,
      pass: cfg.pass
    }
  });

  await transporter.sendMail({
    from: cfg.from,
    to,
    subject: 'SM BRAND Admin — Password Reset Verification Code',
    text: `Hello ${name || 'Administrator'},\n\nYour SM BRAND Admin password reset verification code is: ${otp}\n\nThis code expires in ${expiresMinutes} minutes.\n\nIf you did not request this reset, please ignore this email.`,
    html: buildOtpEmailHtml({ name, otp, expiresMinutes })
  });
}

module.exports = {
  isEmailConfigured,
  sendOtpEmail
};

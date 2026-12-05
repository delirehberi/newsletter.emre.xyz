/**
 * Double Opt-In Confirmation Email Template
 * Production-ready transactional email for confirming newsletter subscriptions.
 */

import { inlineCss } from '../compiler/inliner';
import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';

export interface OptInEmailContext {
  newsletterTitle?: string;
  creatorName?: string;
  confirmationUrl: string;
  recipientEmail: string;
  expiresInHours?: number;
}

export interface RenderedOptInEmail {
  html: string;
  text: string;
  subject: string;
}

const OPT_IN_CSS = `
  body, table, td, p, a, li, blockquote {
    -webkit-text-size-adjust: 100%;
    -ms-text-size-adjust: 100%;
  }
  body {
    margin: 0;
    padding: 0;
    width: 100% !important;
    background-color: #0b0f19;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    color: #e2e8f0;
  }
  .wrapper {
    width: 100%;
    max-width: 580px;
    margin: 0 auto;
    background-color: #111827;
    border-radius: 12px;
    border: 1px solid #1f2937;
    overflow: hidden;
  }
  .header {
    padding: 36px 32px 24px;
    text-align: center;
    border-bottom: 1px solid #1f2937;
    background: linear-gradient(180deg, #1e1e38 0%, #111827 100%);
  }
  .badge {
    display: inline-block;
    padding: 4px 12px;
    background-color: #312e81;
    color: #a5b4fc;
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    border-radius: 9999px;
    margin-bottom: 16px;
  }
  .title {
    margin: 0 0 8px;
    font-size: 24px;
    font-weight: 700;
    color: #f8fafc;
    line-height: 1.3;
  }
  .subtitle {
    margin: 0;
    font-size: 15px;
    color: #94a3b8;
  }
  .content {
    padding: 32px;
    line-height: 1.6;
    font-size: 15px;
    color: #cbd5e1;
  }
  .cta-container {
    text-align: center;
    padding: 24px 0;
  }
  .btn {
    display: inline-block;
    padding: 14px 32px;
    background-color: #6366f1;
    color: #ffffff !important;
    text-decoration: none;
    font-weight: 600;
    font-size: 15px;
    border-radius: 8px;
    box-shadow: 0 4px 14px rgba(99, 102, 241, 0.4);
  }
  .url-fallback {
    margin-top: 24px;
    padding: 16px;
    background-color: #0f172a;
    border-radius: 8px;
    border: 1px solid #1e293b;
    font-size: 12px;
    color: #94a3b8;
    word-break: break-all;
  }
  .footer {
    padding: 24px 32px;
    text-align: center;
    font-size: 12px;
    color: #64748b;
    border-top: 1px solid #1f2937;
    background-color: #0a0e1a;
  }
`;

/**
 * Renders an accessible, responsive double opt-in confirmation email.
 */
export function renderOptInEmail(context: OptInEmailContext): RenderedOptInEmail {
  const newsletterName = context.newsletterTitle
    ? escapeHtml(context.newsletterTitle)
    : context.creatorName
      ? `${escapeHtml(context.creatorName)}'s Newsletter`
      : 'Our Newsletter';

  const safeConfirmationUrl = sanitizeUrl(context.confirmationUrl);
  const expiryText = context.expiresInHours
    ? ` This confirmation link will expire in ${context.expiresInHours} hours.`
    : '';

  const subject = `Confirm your subscription to ${context.newsletterTitle || context.creatorName || 'our newsletter'}`;

  const rawHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="background-color: #0b0f19; margin: 0; padding: 24px 12px;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation">
    <tr>
      <td align="center">
        <table class="wrapper" width="100%" border="0" cellpadding="0" cellspacing="0" role="presentation" style="max-width: 580px; background-color: #111827; border: 1px solid #1f2937; border-radius: 12px; overflow: hidden;">
          <tr>
            <td class="header" align="center" style="padding: 36px 32px 24px; text-align: center; border-bottom: 1px solid #1f2937; background-color: #171d30;">
              <span class="badge" style="display: inline-block; padding: 4px 12px; background-color: #312e81; color: #a5b4fc; font-size: 12px; font-weight: 600; border-radius: 9999px; text-transform: uppercase;">Subscription Confirmation</span>
              <h1 class="title" style="margin: 12px 0 8px; font-size: 24px; font-weight: 700; color: #f8fafc;">${newsletterName}</h1>
              <p class="subtitle" style="margin: 0; font-size: 15px; color: #94a3b8;">Please verify your email address to complete your subscription.</p>
            </td>
          </tr>
          <tr>
            <td class="content" style="padding: 32px; font-size: 15px; line-height: 1.6; color: #cbd5e1;">
              <p style="margin: 0 0 16px;">Hello,</p>
              <p style="margin: 0 0 24px;">Thank you for requesting to join <strong>${newsletterName}</strong>. Please click the button below to confirm that you want to receive our newsletter updates.</p>
              
              <div class="cta-container" style="text-align: center; padding: 16px 0 24px;">
                <a href="${safeConfirmationUrl}" class="btn" style="display: inline-block; padding: 14px 32px; background-color: #6366f1; color: #ffffff !important; text-decoration: none; font-weight: 600; font-size: 15px; border-radius: 8px;">Confirm Subscription</a>
              </div>

              <div class="url-fallback" style="padding: 16px; background-color: #0f172a; border-radius: 8px; border: 1px solid #1e293b; font-size: 12px; color: #94a3b8;">
                <p style="margin: 0 0 8px; font-weight: 600;">Button not working? Copy and paste this URL into your browser:</p>
                <p style="margin: 0; word-break: break-all;"><a href="${safeConfirmationUrl}" style="color: #818cf8; text-decoration: underline;">${safeConfirmationUrl}</a></p>
              </div>
            </td>
          </tr>
          <tr>
            <td class="footer" style="padding: 24px 32px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #1f2937; background-color: #0a0e1a;">
              <p style="margin: 0 0 8px;">${expiryText} If you did not sign up for this newsletter, please ignore this email and you will not be subscribed.</p>
              <p style="margin: 0;">Sent to ${escapeHtml(context.recipientEmail)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const inlinedHtml = inlineCss(rawHtml, OPT_IN_CSS);

  const plainText = `Confirm your subscription to ${context.newsletterTitle || context.creatorName || 'our newsletter'}

Hello,

Thank you for requesting to join ${context.newsletterTitle || context.creatorName || 'our newsletter'}. Please confirm your subscription by clicking the link below:

${context.confirmationUrl}
${expiryText}

If you did not request to subscribe, you can safely ignore this email.`;

  return {
    html: inlinedHtml,
    text: plainText,
    subject,
  };
}

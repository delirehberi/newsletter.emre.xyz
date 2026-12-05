/**
 * Email Base Layout Component
 * Provides rock-solid Outlook (MSO) conditionals, fluid 600px wrapper table,
 * viewport meta tags, dark mode hints, and preheader preview text spacing hack.
 */

import { escapeHtml } from '../compiler/sanitizer';
import { resolveTemplateLocale } from '../compiler/i18n';

export interface BaseLayoutOptions {
  title: string;
  preheader?: string;
  bodyContent: string;
  cssStyles?: string;
  customHead?: string;
  bgColor?: string;
  language?: string;
}

export function renderBaseLayout(options: BaseLayoutOptions): string {
  const safeTitle = escapeHtml(options.title);
  const safePreheader = escapeHtml(options.preheader || '');
  const bgColor = options.bgColor || '#f8fafc';
  const langAttr = resolveTemplateLocale(options.language);

  // The preheader whitespace hack prevents inbox clients from pulling text from the footer
  const preheaderSpacing =
    safePreheader.length > 0
      ? `\n<div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
${safePreheader}
${'&#847; &zwnj; &nbsp; '.repeat(30)}
</div>\n`
      : '';

  return `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="${langAttr}">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>${safeTitle}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  ${options.customHead || ''}
  <style type="text/css">
    /* Reset & Client-Specific Styles */
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }
    a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
    div[style*="margin: 16px 0;"] { margin: 0 !important; }
    ${options.cssStyles || ''}
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: ${bgColor}; -webkit-font-smoothing: antialiased;">
  ${preheaderSpacing}
  <!-- Centering Outer Table -->
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: ${bgColor};" role="presentation">
    <tr>
      <td align="center" style="padding: 24px 12px;">
        <!--[if (gte mso 9)|(IE)]>
        <table align="center" border="0" cellspacing="0" cellpadding="0" width="600" style="width:600px;">
        <tr>
        <td align="center" valign="top" width="600" style="width:600px;">
        <![endif]-->
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; width: 100%;" class="container-table" role="presentation">
          <tr>
            <td align="left" valign="top">
              ${options.bodyContent}
            </td>
          </tr>
        </table>
        <!--[if (gte mso 9)|(IE)]>
        </td>
        </tr>
        </table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

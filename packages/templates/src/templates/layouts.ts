/**
 * Predefined Full HTML Email Template Layouts (Hallmark Design System)
 *
 * 4 Distinct Production-Grade Email Layouts:
 * 1. Atelier Magazine — Editorial luxury, warm ivory paper, literary serif typography, drop-caps
 * 2. Terminal Signal — Atmospheric dark mode, monospace typography, phosphor green & cyber cyan
 * 3. Bento Workbench — Modern-minimal modular bento cards, clean sans-serif, high-density radar
 * 4. Riso Indie — Playful tactile zine, risograph cream canvas, duotone electric cobalt & coral
 *
 * Adheres strictly to universal email client standards (Microsoft Outlook MSO conditionals,
 * fluid 600px container, CSS reset, preheader spacing hack, and standardized slot tags).
 */

/**
 * 1. Atelier Magazine HTML Layout (Editorial Luxury Serif)
 */
export const atelierMagazineHtmlLayout = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>{{issueTitle}}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }
    a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
    div[style*="margin: 16px 0;"] { margin: 0 !important; }

    /* Typography & Theme */
    body { font-family: Georgia, 'Times New Roman', serif; color: #1c1917; background-color: #f8f6f0; }
    h1, h2, h3, h4 { font-family: Georgia, 'Times New Roman', serif; color: #1c1917; }
    p, div, td { font-family: Georgia, 'Times New Roman', serif; font-size: 16px; line-height: 1.7; color: #44403c; }
    a { color: #c2410c; text-decoration: underline; }
    .editorial-intro { font-size: 17px; line-height: 1.75; color: #1c1917; margin-bottom: 28px; }
    .closing-thought { font-style: italic; font-size: 16px; line-height: 1.7; color: #57534e; padding: 20px 0; border-top: 1px solid #e7e5e4; }
    @media (max-width: 600px) {
      .container-table { width: 100% !important; }
      h1 { font-size: 26px !important; }
      h2 { font-size: 20px !important; }
      p, div, td { font-size: 15px !important; }
    }
    {{customCss}}
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: #f8f6f0; -webkit-font-smoothing: antialiased;">
  <!-- Preheader text -->
  <div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
    {{preheader}}
    &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp;
  </div>

  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8f6f0;" role="presentation">
    <tr>
      <td align="center" style="padding: 28px 12px;">
        <!--[if (gte mso 9)|(IE)]>
        <table align="center" border="0" cellspacing="0" cellpadding="0" width="600" style="width:600px;">
        <tr>
        <td align="center" valign="top" width="600" style="width:600px;">
        <![endif]-->
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; width: 100%;" class="container-table" role="presentation">
          <tr>
            <td align="left" valign="top">
              <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e7e5e4; border-radius: 4px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);" role="presentation">
                <tr>
                  <td style="padding: 36px 32px;">
                    {{header}}

                    <!-- Editorial Intro with Literary Pacing -->
                    <!-- IF:HAS_INTRO -->
                    <div style="margin-bottom: 32px; padding-bottom: 20px; border-bottom: 1px solid #e7e5e4;">
                      {{editorialIntro}}
                    </div>
                    <!-- /IF:HAS_INTRO -->

                    <!-- Featured Articles -->
                    <!-- IF:HAS_ARTICLES -->
                    <div class="articles-section" style="margin-bottom: 24px;">
                      {{featuredArticles}}
                    </div>
                    <!-- /IF:HAS_ARTICLES -->

                    <!-- Quick Takes -->
                    <!-- IF:HAS_QUICK_TAKES -->
                    <div class="quick-takes-section" style="margin-bottom: 24px;">
                      {{quickTakes}}
                    </div>
                    <!-- /IF:HAS_QUICK_TAKES -->

                    <!-- Highlights & Quotes -->
                    <!-- IF:HAS_HIGHLIGHTS -->
                    <div class="highlights-section" style="margin-bottom: 24px;">
                      {{highlights}}
                    </div>
                    <!-- /IF:HAS_HIGHLIGHTS -->

                    <!-- Curated Feed & Events -->
                    <!-- IF:HAS_CURATED_FEED -->
                    <div class="curated-feed-section" style="margin-bottom: 24px;">
                      {{curatedFeed}}
                    </div>
                    <!-- /IF:HAS_CURATED_FEED -->

                    <!-- Media Highlights -->
                    <!-- IF:HAS_MEDIA -->
                    <div class="media-section" style="margin-bottom: 24px;">
                      {{mediaHighlights}}
                    </div>
                    <!-- /IF:HAS_MEDIA -->

                    <!-- Top Supporters & Zaps -->
                    <!-- IF:HAS_SUPPORTERS -->
                    <div class="supporters-section" style="margin-bottom: 24px;">
                      {{topSupporters}}
                    </div>
                    <!-- /IF:HAS_SUPPORTERS -->

                    <!-- Closing Thought -->
                    <!-- IF:HAS_CLOSING -->
                    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin: 28px 0;" role="presentation">
                      <tr>
                        <td style="padding: 20px 0; border-top: 1px solid #e7e5e4; border-bottom: 1px solid #e7e5e4; font-family: Georgia, 'Times New Roman', serif; font-size: 16px; line-height: 1.7; font-style: italic; color: #57534e;">
                          &ldquo;{{closingThought}}&rdquo;
                        </td>
                      </tr>
                    </table>
                    <!-- /IF:HAS_CLOSING -->

                    <!-- Raw HTML fallback if present -->
                    <!-- IF:HAS_RAW_CONTENT -->
                    <div style="margin: 24px 0;">
                      {{rawHtmlContent}}
                    </div>
                    <!-- /IF:HAS_RAW_CONTENT -->

                    {{footer}}
                  </td>
                </tr>
              </table>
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

/**
 * 2. Terminal Signal HTML Layout (Atmospheric Sovereign Monospace)
 */
export const terminalSignalHtmlLayout = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="dark" />
  <meta name="supported-color-schemes" content="dark" />
  <title>{{issueTitle}}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }
    a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
    div[style*="margin: 16px 0;"] { margin: 0 !important; }

    /* Typography & Theme */
    body { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #e2e8f0; background-color: #090d16; }
    h1, h2, h3, h4 { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #f8fafc; }
    p, div, td { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 13px; line-height: 1.6; color: #94a3b8; }
    a { color: #38bdf8; text-decoration: none; }
    @media (max-width: 600px) {
      .container-table { width: 100% !important; }
      h1 { font-size: 22px !important; }
      h2 { font-size: 17px !important; }
    }
    {{customCss}}
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: #090d16; -webkit-font-smoothing: antialiased;">
  <!-- Preheader text -->
  <div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
    {{preheader}}
    &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp;
  </div>

  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #090d16;" role="presentation">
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
              <div>
                {{header}}

                <!-- Intro / Mission Telemetry -->
                <!-- IF:HAS_INTRO -->
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0f172a; border: 1px solid #1e293b; border-radius: 8px; margin-bottom: 20px;" role="presentation">
                  <tr>
                    <td style="padding: 18px 20px;">
                      <div style="font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: #10b981; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 8px;">
                        // TRANSMISSION_OVERVIEW
                      </div>
                      <div style="font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.6; color: #cbd5e1;">
                        {{editorialIntro}}
                      </div>
                    </td>
                  </tr>
                </table>
                <!-- /IF:HAS_INTRO -->

                <!-- Featured Articles -->
                <!-- IF:HAS_ARTICLES -->
                <div class="articles-section" style="margin-bottom: 20px;">
                  {{featuredArticles}}
                </div>
                <!-- /IF:HAS_ARTICLES -->

                <!-- Quick Takes -->
                <!-- IF:HAS_QUICK_TAKES -->
                <div class="quick-takes-section" style="margin-bottom: 20px;">
                  {{quickTakes}}
                </div>
                <!-- /IF:HAS_QUICK_TAKES -->

                <!-- Highlights & Quotes -->
                <!-- IF:HAS_HIGHLIGHTS -->
                <div class="highlights-section" style="margin-bottom: 20px;">
                  {{highlights}}
                </div>
                <!-- /IF:HAS_HIGHLIGHTS -->

                <!-- Curated Feed & Events -->
                <!-- IF:HAS_CURATED_FEED -->
                <div class="curated-feed-section" style="margin-bottom: 20px;">
                  {{curatedFeed}}
                </div>
                <!-- /IF:HAS_CURATED_FEED -->

                <!-- Media Highlights -->
                <!-- IF:HAS_MEDIA -->
                <div class="media-section" style="margin-bottom: 20px;">
                  {{mediaHighlights}}
                </div>
                <!-- /IF:HAS_MEDIA -->

                <!-- Supporters -->
                <!-- IF:HAS_SUPPORTERS -->
                <div class="supporters-section" style="margin-bottom: 20px;">
                  {{topSupporters}}
                </div>
                <!-- /IF:HAS_SUPPORTERS -->

                <!-- Closing Thought -->
                <!-- IF:HAS_CLOSING -->
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0f172a; border: 1px solid #1e293b; border-radius: 8px; margin: 20px 0;" role="presentation">
                  <tr>
                    <td style="padding: 18px 20px;">
                      <div style="font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: #64748b; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 6px;">
                        // SYSTEM_LOG_FINAL
                      </div>
                      <div style="font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.6; color: #cbd5e1;">
                        &gt; {{closingThought}}
                      </div>
                    </td>
                  </tr>
                </table>
                <!-- /IF:HAS_CLOSING -->

                <!-- Raw HTML fallback if present -->
                <!-- IF:HAS_RAW_CONTENT -->
                <div style="margin: 20px 0;">
                  {{rawHtmlContent}}
                </div>
                <!-- /IF:HAS_RAW_CONTENT -->

                {{footer}}
              </div>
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

/**
 * 3. Bento Workbench HTML Layout (Modern-Minimal Modular Digest)
 */
export const bentoWorkbenchHtmlLayout = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light dark" />
  <meta name="supported-color-schemes" content="light dark" />
  <title>{{issueTitle}}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }
    a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
    div[style*="margin: 16px 0;"] { margin: 0 !important; }

    /* Typography & Theme */
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; background-color: #f8fafc; }
    h1, h2, h3, h4 { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a; }
    p, div, td { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 15px; line-height: 1.6; color: #334155; }
    a { color: #6366f1; text-decoration: none; font-weight: 500; }
    @media (max-width: 600px) {
      .container-table { width: 100% !important; }
      h1 { font-size: 24px !important; }
      h2 { font-size: 18px !important; }
    }
    {{customCss}}
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: #f8fafc; -webkit-font-smoothing: antialiased;">
  <!-- Preheader text -->
  <div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
    {{preheader}}
    &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp;
  </div>

  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc;" role="presentation">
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
              <div>
                {{header}}

                <!-- Bento Lead Summary Card -->
                <!-- IF:HAS_INTRO -->
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(0,0,0,0.03);" role="presentation">
                  <tr>
                    <td style="padding: 20px 22px;">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #6366f1; margin-bottom: 8px;">
                        ✦ Executive Summary
                      </div>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.65; color: #1e293b;">
                        {{editorialIntro}}
                      </div>
                    </td>
                  </tr>
                </table>
                <!-- /IF:HAS_INTRO -->

                <!-- Featured Articles -->
                <!-- IF:HAS_ARTICLES -->
                <div class="articles-section" style="margin-bottom: 20px;">
                  {{featuredArticles}}
                </div>
                <!-- /IF:HAS_ARTICLES -->

                <!-- Quick Takes -->
                <!-- IF:HAS_QUICK_TAKES -->
                <div class="quick-takes-section" style="margin-bottom: 20px;">
                  {{quickTakes}}
                </div>
                <!-- /IF:HAS_QUICK_TAKES -->

                <!-- Highlights & Quotes -->
                <!-- IF:HAS_HIGHLIGHTS -->
                <div class="highlights-section" style="margin-bottom: 20px;">
                  {{highlights}}
                </div>
                <!-- /IF:HAS_HIGHLIGHTS -->

                <!-- Curated Feed & Events -->
                <!-- IF:HAS_CURATED_FEED -->
                <div class="curated-feed-section" style="margin-bottom: 20px;">
                  {{curatedFeed}}
                </div>
                <!-- /IF:HAS_CURATED_FEED -->

                <!-- Media Highlights -->
                <!-- IF:HAS_MEDIA -->
                <div class="media-section" style="margin-bottom: 20px;">
                  {{mediaHighlights}}
                </div>
                <!-- /IF:HAS_MEDIA -->

                <!-- Supporters & Lightning Box -->
                <!-- IF:HAS_SUPPORTERS -->
                <div class="supporters-section" style="margin-bottom: 20px;">
                  {{topSupporters}}
                </div>
                <!-- /IF:HAS_SUPPORTERS -->

                <!-- Closing Thought -->
                <!-- IF:HAS_CLOSING -->
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; margin: 20px 0; box-shadow: 0 1px 2px rgba(0,0,0,0.03);" role="presentation">
                  <tr>
                    <td style="padding: 20px 22px;">
                      <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px;">
                        Closing Note
                      </div>
                      <div style="font-size: 14px; line-height: 1.6; color: #334155;">
                        {{closingThought}}
                      </div>
                    </td>
                  </tr>
                </table>
                <!-- /IF:HAS_CLOSING -->

                <!-- Raw HTML fallback if present -->
                <!-- IF:HAS_RAW_CONTENT -->
                <div style="margin: 20px 0;">
                  {{rawHtmlContent}}
                </div>
                <!-- /IF:HAS_RAW_CONTENT -->

                {{footer}}
              </div>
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

/**
 * 4. Riso Indie HTML Layout (Playful Tactile Print Zine)
 */
export const risoIndieHtmlLayout = `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" lang="en">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="color-scheme" content="light" />
  <meta name="supported-color-schemes" content="light" />
  <title>{{issueTitle}}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    table { border-collapse: collapse !important; }
    body { height: 100% !important; margin: 0 !important; padding: 0 !important; width: 100% !important; }
    a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; font-size: inherit !important; font-family: inherit !important; font-weight: inherit !important; line-height: inherit !important; }
    div[style*="margin: 16px 0;"] { margin: 0 !important; }

    /* Typography & Theme */
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e1b4b; background-color: #fffdf5; }
    h1, h2, h3, h4 { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #1e1b4b; }
    p, div, td { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.65; color: #334155; }
    a { color: #2563eb; text-decoration: underline; font-weight: 700; }
    @media (max-width: 600px) {
      .container-table { width: 100% !important; }
      h1 { font-size: 24px !important; }
      h2 { font-size: 18px !important; }
    }
    {{customCss}}
  </style>
</head>
<body style="margin: 0; padding: 0; width: 100%; background-color: #fffdf5; -webkit-font-smoothing: antialiased;">
  <!-- Preheader text -->
  <div style="display:none;font-size:1px;color:#ffffff;line-height:1px;max-height:0px;max-width:0px;opacity:0;overflow:hidden;mso-hide:all;">
    {{preheader}}
    &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp; &#847; &zwnj; &nbsp;
  </div>

  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #fffdf5;" role="presentation">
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
              <div>
                {{header}}

                <!-- Zine Opening Letter -->
                <!-- IF:HAS_INTRO -->
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 14px; margin-bottom: 24px;" role="presentation">
                  <tr>
                    <td style="padding: 22px 24px;">
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: #f97316; margin-bottom: 8px;">
                        ★ From the Desk ★
                      </div>
                      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; line-height: 1.7; color: #1e1b4b;">
                        {{editorialIntro}}
                      </div>
                    </td>
                  </tr>
                </table>
                <!-- /IF:HAS_INTRO -->

                <!-- Featured Articles -->
                <!-- IF:HAS_ARTICLES -->
                <div class="articles-section" style="margin-bottom: 24px;">
                  {{featuredArticles}}
                </div>
                <!-- /IF:HAS_ARTICLES -->

                <!-- Quick Takes -->
                <!-- IF:HAS_QUICK_TAKES -->
                <div class="quick-takes-section" style="margin-bottom: 24px;">
                  {{quickTakes}}
                </div>
                <!-- /IF:HAS_QUICK_TAKES -->

                <!-- Highlights & Quotes -->
                <!-- IF:HAS_HIGHLIGHTS -->
                <div class="highlights-section" style="margin-bottom: 24px;">
                  {{highlights}}
                </div>
                <!-- /IF:HAS_HIGHLIGHTS -->

                <!-- Curated Feed & Events -->
                <!-- IF:HAS_CURATED_FEED -->
                <div class="curated-feed-section" style="margin-bottom: 24px;">
                  {{curatedFeed}}
                </div>
                <!-- /IF:HAS_CURATED_FEED -->

                <!-- Media Highlights -->
                <!-- IF:HAS_MEDIA -->
                <div class="media-section" style="margin-bottom: 24px;">
                  {{mediaHighlights}}
                </div>
                <!-- /IF:HAS_MEDIA -->

                <!-- Supporters -->
                <!-- IF:HAS_SUPPORTERS -->
                <div class="supporters-section" style="margin-bottom: 24px;">
                  {{topSupporters}}
                </div>
                <!-- /IF:HAS_SUPPORTERS -->

                <!-- Closing Thought -->
                <!-- IF:HAS_CLOSING -->
                <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 14px; margin: 24px 0;" role="presentation">
                  <tr>
                    <td style="padding: 20px 22px;">
                      <div style="font-size: 11px; font-weight: 800; color: #f97316; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 6px;">
                        ★ Parting Words
                      </div>
                      <div style="font-size: 15px; line-height: 1.6; color: #1e1b4b;">
                        {{closingThought}}
                      </div>
                    </td>
                  </tr>
                </table>
                <!-- /IF:HAS_CLOSING -->

                <!-- Raw HTML fallback if present -->
                <!-- IF:HAS_RAW_CONTENT -->
                <div style="margin: 20px 0;">
                  {{rawHtmlContent}}
                </div>
                <!-- /IF:HAS_RAW_CONTENT -->

                {{footer}}
              </div>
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

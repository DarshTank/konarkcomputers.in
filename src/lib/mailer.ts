import tls from "tls";
import type { Quote } from "./db/types";
import { formatPaise } from "./pricing/calculator";
import { EMAIL_LOGO } from "./email-logo";
import { CHARGES_NOTICE, CHARGES_NOTICE_TITLE, PRICE_NOTICE, PRICE_NOTICE_TITLE } from "./quote-notice";
import { formatShopDate } from "./shop-date";

interface SendEmailParams {
  name: string;
  email: string;
  subject?: string;
  message: string;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Header values built from visitor input must never contain CR/LF: a line
 * break would let the visitor add their own headers (Bcc:, extra recipients).
 */
function stripLineBreaks(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

/** `"Name" <email>` with the display name encoded, so quotes or non-ASCII in it cannot break the header. */
function formatAddress(name: string, email: string): string {
  const encodedName = `=?UTF-8?B?${Buffer.from(stripLineBreaks(name), "utf8").toString("base64")}?=`;
  return `${encodedName} <${stripLineBreaks(email).replace(/[<>"]/g, "")}>`;
}

function sendRawSmtpEmail({
  to,
  replyTo,
  subject,
  htmlBody,
  pdfAttachment,
  inlineImages = [],
}: {
  to: string;
  replyTo?: string;
  subject: string;
  htmlBody: string;
  pdfAttachment?: { filename: string; content: Uint8Array };
  /** Images the HTML shows with src="cid:<cid>", carried inside the message. */
  inlineImages?: { cid: string; filename: string; contentType: string; base64: string }[];
}): Promise<boolean> {
  const user = process.env.GMAIL_USER;
  const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");

  if (!user || !pass) {
    console.warn("GMAIL_USER or GMAIL_APP_PASSWORD is not configured. Email skipped.");
    return Promise.resolve(false);
  }

  const boundary = `----=_Part_${Date.now()}_${Math.random().toString(36).substring(2)}`;
  const relatedBoundary = `${boundary}_rel`;

  // SMTP forbids lines longer than 1000 octets, and Buffer's base64 comes back as one
  // unbroken line. A PDF attachment runs to tens of thousands of characters, so without
  // wrapping the server rejects or mangles the message.
  const wrapBase64 = (value: string) => value.replace(/.{1,76}/g, "$&\r\n").trimEnd();
  const encodeBody = (value: string) => wrapBase64(Buffer.from(value, "utf8").toString("base64"));

  // Every header entry has to be non-empty: a blank one ends the header block early, and
  // everything after it (Subject, MIME-Version, the whole multipart structure) is then
  // delivered as literal body text. That is why quote mails arrived with no PDF.
  const headers = [
    `From: "Konark Computers" <${user}>`,
    `To: ${stripLineBreaks(to)}`,
    ...(replyTo ? [`Reply-To: ${stripLineBreaks(replyTo)}`] : []),
    `Subject: =?UTF-8?B?${Buffer.from(subject, "utf8").toString("base64")}?=`,
    `Date: ${new Date().toUTCString()}`,
    `MIME-Version: 1.0`,
  ];

  // Bodies go out base64-encoded: the HTML carries rupee signs and other non-ASCII that
  // 7bit cannot represent, and base64 lines never start with "." so dot-stuffing is moot.
  // The HTML, plus any inline images it references, as one MIME entity:
  // multipart/related keeps the images out of the attachment list.
  const htmlPart = [
    `Content-Type: text/html; charset=utf-8`,
    `Content-Transfer-Encoding: base64`,
    ``,
    encodeBody(htmlBody),
  ];
  const bodyPart = inlineImages.length
    ? [
        `Content-Type: multipart/related; boundary="${relatedBoundary}"`,
        ``,
        `--${relatedBoundary}`,
        ...htmlPart,
        ``,
        ...inlineImages.flatMap((image) => [
          `--${relatedBoundary}`,
          `Content-Type: ${image.contentType}; name="${image.filename}"`,
          `Content-Transfer-Encoding: base64`,
          `Content-ID: <${image.cid}>`,
          `Content-Disposition: inline; filename="${image.filename}"`,
          ``,
          wrapBase64(image.base64),
          ``,
        ]),
        `--${relatedBoundary}--`,
      ]
    : htmlPart;

  let rawMessage = "";
  if (pdfAttachment) {
    rawMessage = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      ...bodyPart,
      ``,
      `--${boundary}`,
      `Content-Type: application/pdf; name="${pdfAttachment.filename}"`,
      `Content-Transfer-Encoding: base64`,
      `Content-Disposition: attachment; filename="${pdfAttachment.filename}"`,
      ``,
      wrapBase64(Buffer.from(pdfAttachment.content).toString("base64")),
      ``,
      `--${boundary}--`,
      ``,
    ].join("\r\n");
  } else {
    rawMessage = [...headers, ...bodyPart, ``].join("\r\n");
  }

  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host: "smtp.gmail.com", port: 465 }, () => {
      // TLS connection established
    });

    let step = 0;
    let buffer = "";
    let settled = false;

    // Without these the promise can hang forever when the connection drops mid-handshake,
    // and the caller awaits it inside a fire-and-forget block where nothing would notice.
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(true);
    };

    socket.setEncoding("utf8");
    socket.setTimeout(30000, () => finish(new Error("SMTP timed out after 30s")));
    socket.on("close", () => finish(new Error("SMTP connection closed before the message was accepted")));

    const send = (cmd: string) => {
      socket.write(cmd + "\r\n");
    };

    socket.on("data", (data: string) => {
      buffer += data;
      const lines = buffer.split("\r\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line) continue;
        const code = parseInt(line.substring(0, 3), 10);
        // "250-" marks a continuation line (Gmail's EHLO reply is a dozen of them).
        // Only the final "250 " line means the command actually completed.
        if (line.charAt(3) === "-") continue;

        if (step === 0 && code === 220) {
          step = 1;
          send("EHLO localhost");
        } else if (step === 1 && code === 250) {
          step = 2;
          send("AUTH LOGIN");
        } else if (step === 2 && code === 334) {
          step = 3;
          send(Buffer.from(user).toString("base64"));
        } else if (step === 3 && code === 334) {
          step = 4;
          send(Buffer.from(pass).toString("base64"));
        } else if (step === 4 && code === 235) {
          step = 5;
          send(`MAIL FROM:<${user}>`);
        } else if (step === 5 && code === 250) {
          step = 6;
          send(`RCPT TO:<${stripLineBreaks(to.split(",")[0]).trim()}>`);
        } else if (step === 6 && code === 250) {
          step = 7;
          send("DATA");
        } else if (step === 7 && code === 354) {
          step = 8;
          socket.write(rawMessage + "\r\n.\r\n");
        } else if (step === 8 && code === 250) {
          step = 9;
          send("QUIT");
          finish();
        } else if (code >= 400) {
          finish(new Error(`SMTP Error ${code}: ${line}`));
        }
      }
    });

    socket.on("error", (err) => finish(err));
  });
}

export async function sendContactEmail({
  name,
  email,
  subject,
  message,
}: SendEmailParams): Promise<boolean> {
  const user = process.env.GMAIL_USER;
  const recipient = process.env.CONTACT_RECIPIENT_EMAIL || user;

  if (!recipient) {
    throw new Error("Recipient email is not configured.");
  }

  const mailSubject =
    subject && subject.trim()
      ? subject.trim()
      : `New Inquiry from ${name} via Konark Computers Website`;

  const htmlBody = `
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <style>
      body { font-family: Arial, sans-serif; background-color: #f5f0e8; color: #1a1a2e; margin: 0; padding: 20px; }
      .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; padding: 30px; border: 1px solid #d4a574; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
      .header { font-size: 20px; font-weight: bold; color: #1a1a2e; border-bottom: 2px solid #d4a574; padding-bottom: 12px; margin-bottom: 20px; }
      .field { margin-bottom: 16px; }
      .label { font-weight: bold; color: #0f969c; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; display: block; margin-bottom: 4px; }
      .value { font-size: 15px; color: #1a1a2e; line-height: 1.6; }
      .message-box { background: #faf6f0; padding: 16px; border-radius: 8px; border-left: 4px solid #0f969c; font-size: 15px; white-space: pre-wrap; margin-top: 8px; }
      .footer { margin-top: 24px; font-size: 12px; color: #7a7a8a; border-top: 1px solid #eee9e0; padding-top: 12px; }
    </style>
  </head>
  <body>
    <div class="card">
      <div class="header">Konark Computers — New Customer Inquiry</div>
      <div class="field">
        <span class="label">Customer Name</span>
        <div class="value">${escapeHtml(name)}</div>
      </div>
      <div class="field">
        <span class="label">Customer Email</span>
        <div class="value"><a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a></div>
      </div>
      <div class="field">
        <span class="label">Subject</span>
        <div class="value">${escapeHtml(mailSubject)}</div>
      </div>
      <div class="field">
        <span class="label">Message</span>
        <div class="message-box">${escapeHtml(message)}</div>
      </div>
      <div class="footer">
        Sent via Konark Computers Website Contact Form.
      </div>
    </div>
  </body>
</html>
  `;

  return sendRawSmtpEmail({
    to: recipient,
    replyTo: formatAddress(name, email),
    subject: mailSubject,
    htmlBody,
  });
}

/**
 * Send quotation email to customer and shop owner with quotation details and PDF attached
 */
export async function sendQuoteEmail({
  quote,
  pdfBuffer,
  recipientEmail,
}: {
  quote: Quote;
  pdfBuffer?: Uint8Array;
  recipientEmail: string;
}): Promise<boolean> {
  const shopOwner = process.env.CONTACT_RECIPIENT_EMAIL || process.env.GMAIL_USER;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://www.konarkcomputers.in";
  const quoteUrl = `${siteUrl}/quote/${quote.publicToken}`;

  const subject = `Your Quotation from Konark Computers: ${quote.quoteNumber}`;

  // Hardware only, before GST: the same figures as the quotation page and PDF.
  const itemsHtml = quote.items
    .map(
      (item, i) => `
      <tr>
        <td style="padding: 10px; border-bottom: 1px solid #eee;">${i + 1}</td>
        <td style="padding: 10px; border-bottom: 1px solid #eee;">
          <strong>${escapeHtml(item.name)}</strong>
          ${item.specsSummary ? `<br><small style="color: #666;">${escapeHtml(item.specsSummary)}</small>` : ""}
        </td>
        <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: center;">${item.qty}</td>
        <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right;">${formatPaise(item.unitPricePaise)}</td>
        <td style="padding: 10px; border-bottom: 1px solid #eee; text-align: right;"><strong>${formatPaise(item.lineTotalPaise)}</strong></td>
      </tr>
    `
    )
    .join("");

  const htmlBody = `
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <style>
      body { font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; background-color: #f5f0e8; color: #1a1a2e; margin: 0; padding: 20px; }
      .container { max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; }
      .header { background: #1a1a2e; color: #ffffff; padding: 28px; text-align: center; }
      .header h1 { margin: 0 0 6px 0; font-size: 24px; color: #ffffff; }
      .logo-tile { display: inline-block; background: #ffffff; border-radius: 14px; padding: 10px; margin-bottom: 14px; }
      .header p { margin: 0; color: #d4a574; font-size: 13px; text-transform: uppercase; letter-spacing: 0.1em; }
      .content { padding: 30px; }
      .quote-meta { background: #faf6f0; border-radius: 8px; margin-bottom: 24px; border-left: 4px solid #0f969c; }
      .quote-meta td { padding: 16px; vertical-align: top; font-size: 14px; line-height: 1.6; }
      table { width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px; }
      th { background: #faf6f0; color: #1a1a2e; text-align: left; padding: 10px; border-bottom: 2px solid #d4a574; font-size: 12px; text-transform: uppercase; }
      .total-row { background: #1a1a2e; color: #ffffff; font-size: 16px; font-weight: bold; }
      .total-row td { padding: 14px 10px; color: #ffffff; }
      .cta-btn { display: inline-block; background: #0f969c; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 9999px; font-weight: bold; text-align: center; margin: 20px 0; }
      .footer { background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
    </style>
  </head>
  <body>
    <div class="container">
      <div class="header">
        <div class="logo-tile" style="display: inline-block; background: #ffffff; border-radius: 14px; padding: 10px; margin-bottom: 14px;">
          <img src="cid:${EMAIL_LOGO.cid}" width="${EMAIL_LOGO.width / 2}" height="${EMAIL_LOGO.height / 2}" alt="Konark Computers" style="display: block; border: 0;">
        </div>
        <h1>Konark Computers</h1>
        <p>Official Price Estimate &amp; Quotation</p>
      </div>
      <div class="content">
        <p>Dear <strong>${escapeHtml(quote.customer.name)}</strong>,</p>
        <p>Thank you for inquiring with Konark Computers. Here is your requested quotation <strong>${quote.quoteNumber}</strong>.</p>

        <!-- A table, not flex: Gmail drops display:flex and the columns run together. -->
        <table class="quote-meta" role="presentation" style="width: 100%; margin: 0 0 24px 0; border-collapse: separate;">
          <tr>
            <td style="padding: 16px; vertical-align: top;">
              <strong>Quote Number:</strong> ${quote.quoteNumber}<br>
              <strong>Date:</strong> ${formatShopDate(quote.createdAt.seconds)}<br>
              <strong>Valid For:</strong> ${quote.taxSnapshot.quoteValidityDays || 7} days
            </td>
            <td style="padding: 16px; vertical-align: top;">
              <strong>Phone:</strong> ${escapeHtml(quote.customer.phone)}<br>
              <strong>State:</strong> ${escapeHtml(quote.customer.stateName)}
            </td>
          </tr>
        </table>

        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Item</th>
              <th style="text-align: center;">Qty</th>
              <th style="text-align: right;">Unit Price</th>
              <th style="text-align: right;">Total</th>
            </tr>
          </thead>
          <tbody>
            ${itemsHtml}
            <tr class="total-row">
              <td colspan="4" style="text-align: right;">Hardware Estimate (GST extra):</td>
              <td style="text-align: right;">${formatPaise(quote.totals.grandTotalPaise)}</td>
            </tr>
          </tbody>
        </table>

        <p style="margin: 0 0 20px 0; padding: 12px 14px; background: #fff7e6; border-left: 4px solid #ff9400; border-radius: 4px; font-size: 13px; line-height: 1.5; color: #1f2937;">
          <strong>${escapeHtml(CHARGES_NOTICE_TITLE)}:</strong> ${escapeHtml(CHARGES_NOTICE)}<br><br>
          <strong>${PRICE_NOTICE_TITLE}:</strong> ${escapeHtml(PRICE_NOTICE)}
        </p>

        <div style="text-align: center;">
          <a href="${quoteUrl}" class="cta-btn" target="_blank" style="color: #ffffff;">View Online Quotation &amp; Download PDF</a>
        </div>

        <p style="font-size: 13px; color: #666; margin-top: 20px;">
          Have questions or need doorstep installation in Rajkot? Call us at <strong>+91 942 642 9416</strong> or visit our workshop at 234-Vitt Bhavan, Near Gondal Road Flyover, Rajkot.
        </p>
      </div>
      <div class="footer">
        Konark Computers — Trusted Computer &amp; Laptop Solutions Since 1999.<br>
        234-Vitt Bhavan, Near Gondal Road Flyover, Rajkot, Gujarat 360002
      </div>
    </div>
  </body>
</html>
  `;

  const p1 = sendRawSmtpEmail({
    to: recipientEmail,
    subject,
    htmlBody,
    inlineImages: [EMAIL_LOGO],
    pdfAttachment: pdfBuffer
      ? {
          filename: `${quote.quoteNumber}.pdf`,
          content: pdfBuffer,
        }
      : undefined,
  }).catch((err) => {
    console.error("Failed to send customer quote email:", err);
    return false;
  });

  // Awaited alongside the customer mail for the same reason the route awaits this
  // function: a detached send does not survive the response.
  if (shopOwner && shopOwner.toLowerCase() !== recipientEmail.toLowerCase()) {
    await sendRawSmtpEmail({
      to: shopOwner,
      subject: `[New Quote Generated] ${quote.quoteNumber} — ${quote.customer.name} (${formatPaise(quote.totals.grandTotalPaise)})`,
      htmlBody: `<p>A new quotation was just generated on the website:</p>
        <p><strong>Customer:</strong> ${escapeHtml(quote.customer.name)} (${escapeHtml(quote.customer.phone)})</p>
        <p><strong>Hardware estimate (shown to customer):</strong> ${formatPaise(quote.totals.grandTotalPaise)}</p>
        ${quote.adminPricing ? `<p><strong>Final price incl. GST${quote.adminPricing.services.length ? " and service charges" : ""} (shop reference):</strong> ${formatPaise(quote.adminPricing.finalTotalPaise)}</p>` : ""}
        <p><a href="${quoteUrl}">View Quote Online</a></p>`,
    }).catch((e) => console.error("Failed to alert shop owner:", e));
  }

  return p1;
}

export interface IssueReport {
  category: string;
  description: string;
  name?: string;
  email?: string;
  phone?: string;
  /** Page the report was sent from, e.g. /quote?category=ssd-sata */
  pagePath?: string;
  userAgent?: string;
  /** Items in the visitor's quote when they reported, for context. */
  quoteItems?: string[];
}

/**
 * Send a "Report a problem" submission from the quote page to the developer
 * (BUG_REPORT_EMAIL) and the shop owner (CONTACT_RECIPIENT_EMAIL). Each gets
 * their own copy; succeeds if at least one copy was accepted.
 */
export async function sendIssueReportEmail(report: IssueReport): Promise<boolean> {
  const recipients = Array.from(
    new Set(
      [process.env.BUG_REPORT_EMAIL, process.env.CONTACT_RECIPIENT_EMAIL || process.env.GMAIL_USER]
        .map((value) => (value || "").trim().toLowerCase())
        .filter(Boolean)
    )
  );
  if (recipients.length === 0) throw new Error("No recipient is configured for issue reports.");

  const row = (label: string, value?: string) =>
    value
      ? `<tr><td style="padding: 8px 12px; color: #0f969c; font-size: 12px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em; white-space: nowrap; vertical-align: top;">${label}</td><td style="padding: 8px 12px; font-size: 14px; color: #1a1a2e;">${value}</td></tr>`
      : "";

  const items = (report.quoteItems ?? []).slice(0, 30);
  const htmlBody = `
<!DOCTYPE html>
<html>
  <head><meta charset="utf-8"></head>
  <body style="font-family: Arial, sans-serif; background-color: #f5f0e8; color: #1a1a2e; margin: 0; padding: 20px;">
    <div style="max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
      <div style="background: #1a1a2e; padding: 20px 24px;">
        <div style="color: #d4a574; font-size: 12px; letter-spacing: 0.12em; text-transform: uppercase;">Quote page · Problem report</div>
        <div style="color: #ffffff; font-size: 20px; font-weight: bold; margin-top: 4px;">${escapeHtml(report.category)}</div>
      </div>
      <div style="padding: 24px;">
        <div style="background: #faf6f0; border-left: 4px solid #0f969c; border-radius: 8px; padding: 16px; font-size: 15px; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(report.description)}</div>
        <table role="presentation" style="width: 100%; border-collapse: collapse; margin-top: 20px;">
          ${row("Name", report.name && escapeHtml(report.name))}
          ${row("Email", report.email && `<a href="mailto:${escapeHtml(report.email)}">${escapeHtml(report.email)}</a>`)}
          ${row("Phone", report.phone && escapeHtml(report.phone))}
          ${row("Page", report.pagePath && escapeHtml(report.pagePath))}
          ${row("Browser", report.userAgent && `<span style="color: #64748b; font-size: 12px;">${escapeHtml(report.userAgent)}</span>`)}
          ${row("In quote", items.length ? items.map((item) => escapeHtml(item)).join("<br>") : undefined)}
          ${row("Sent", escapeHtml(new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })) + " IST")}
        </table>
        ${report.email ? "" : `<p style="margin-top: 16px; font-size: 12px; color: #7a7a8a;">The visitor left no email address, so this report cannot be answered directly.</p>`}
      </div>
    </div>
  </body>
</html>`;

  const subject = `[Quote page problem] ${report.category}${report.name ? ` from ${report.name}` : ""}`;
  const results = await Promise.all(
    recipients.map((to) =>
      sendRawSmtpEmail({ to, replyTo: report.email || undefined, subject, htmlBody }).catch((error) => {
        console.error("Failed to send issue report email:", error);
        return false;
      })
    )
  );
  return results.some(Boolean);
}

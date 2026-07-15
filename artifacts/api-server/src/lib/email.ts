import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";

let _transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (_transporter) return _transporter;

  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "587", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!host || !user || !pass) {
    throw new Error(
      "SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_PASS environment variables.",
    );
  }

  _transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,   // true for 465 (SSL), false for 587 (STARTTLS)
    auth: { user, pass },
  });

  return _transporter;
}

export function isEmailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function fromAddress(): string {
  // SMTP_FROM is the verified sender address (e.g. deffizzygymcenter@gmail.com).
  // SMTP_USER is the Brevo login username — NOT a valid From address.
  const addr = process.env.SMTP_FROM || process.env.SMTP_USER || "notifications@deffizzygym.com";
  const name = process.env.SMTP_FROM_NAME || "Deffizzy Gym";
  return `"${name}" <${addr}>`;
}

function htmlWrap(text: string): string {
  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#0a0a0f;font-family:Arial,sans-serif">
<div style="max-width:560px;margin:auto;padding:32px 24px">
  <div style="border-bottom:2px solid #dc2626;padding-bottom:16px;margin-bottom:20px">
    <h1 style="color:#dc2626;font-size:18px;letter-spacing:.2em;text-transform:uppercase;margin:0">
      DEFFIZZY GYM &amp; FITNESS CENTER
    </h1>
    <p style="color:#64748b;font-size:11px;margin:4px 0 0">Automated Notification</p>
  </div>
  <div style="white-space:pre-wrap;line-height:1.8;color:#cbd5e1;font-size:14px">${text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</div>
  <div style="border-top:1px solid #1e293b;margin-top:28px;padding-top:12px;font-size:10px;color:#475569">
    Deffizzy Gym Management System · This is an automated notification.
  </div>
</div>
</body>
</html>`;
}

export async function sendEmail(to: string, subject: string, text: string): Promise<void> {
  if (!to || !to.includes("@")) throw new Error("Invalid email address");
  const transporter = getTransporter();
  await transporter.sendMail({
    from: fromAddress(),
    to,
    subject,
    text,
    html: htmlWrap(text),
  });
}

export async function sendTermsAcceptedEmail(member: {
  name: string;
  email: string;
  pdfBuffer: Buffer;
}): Promise<void> {
  if (!member.email || !member.email.includes("@")) return;
  const transporter = getTransporter();
  const subject = `Your Signed Deffizzy Gym Terms & Conditions`;
  const text = `Hi ${member.name}!

Thank you for registering with Deffizzy Gym & Fitness Center.

Attached is a copy of the Terms, Conditions & Gym Rules you agreed to, along with the details you submitted. Please keep this for your records.

Our front desk team will review your application shortly and get you set up.

— The Deffizzy Gym Team`;
  await transporter.sendMail({
    from: fromAddress(),
    to: member.email,
    subject,
    text,
    html: htmlWrap(text),
    attachments: [
      {
        filename: "Deffizzy-Gym-Terms-and-Conditions.pdf",
        content: member.pdfBuffer,
        contentType: "application/pdf",
      },
    ],
  });
}

export async function sendApprovalEmail(member: {
  name: string;
  email: string;
  employeeNo: string;
  packageName: string;
  startDate: string;
  endDate: string;
  termsImageBuffer: Buffer | null;
}): Promise<void> {
  if (!member.email || !member.email.includes("@")) return;
  const transporter = getTransporter();
  const subject = `🎉 Welcome to Deffizzy Gym, ${member.name}!`;
  const text = `Hi ${member.name}!

Congratulations — your membership at Deffizzy Gym & Fitness Center has been approved!

Membership Details:
• Member No: ${member.employeeNo}
• Package: ${member.packageName}
• Start Date: ${member.startDate}
• Expiry Date: ${member.endDate}

${member.termsImageBuffer ? "Attached are the Deffizzy Gym Rules & Regulations. Please review them carefully and abide by them at all times.\n\n" : ""}Please visit the front desk to collect your access credential (QR code / card / biometric).

We look forward to seeing you reach your fitness goals! 💪

— The Deffizzy Gym Team`;
  await transporter.sendMail({
    from: fromAddress(),
    to: member.email,
    subject,
    text,
    html: htmlWrap(text),
    ...(member.termsImageBuffer
      ? {
          attachments: [
            {
              filename: "Deffizzy-Gym-Rules-and-Regulations.png",
              content: member.termsImageBuffer,
              contentType: "image/png",
            },
          ],
        }
      : {}),
  });
}

export async function sendWelcomeEmail(member: {
  name: string;
  email: string;
  employeeNo: string;
  packageName: string;
  startDate: string;
  endDate: string;
}): Promise<void> {
  if (!member.email || !member.email.includes("@")) return;
  const subject = `Welcome to Deffizzy Gym, ${member.name}!`;
  const text = `Hi ${member.name}! 🎉

Welcome to Deffizzy Gym & Fitness Center! We're excited to have you as a member.

Membership Details:
• Member No: ${member.employeeNo}
• Package: ${member.packageName}
• Start Date: ${member.startDate}
• Expiry Date: ${member.endDate}

Please keep this email for your records. Bring your membership QR code or ID when visiting the gym.

If you have any questions, don't hesitate to speak to our staff at the front desk.

Let's get started — we can't wait to see you reach your fitness goals! 💪

— The Deffizzy Gym Team`;
  await sendEmail(member.email, subject, text);
}

export async function sendRenewalEmail(member: {
  name: string;
  email: string;
  packageName: string;
  endDate: string;
}): Promise<void> {
  if (!member.email || !member.email.includes("@")) return;
  const expDate = new Date(member.endDate).toLocaleDateString("en-GH", {
    year: "numeric", month: "long", day: "numeric",
  });
  const daysLeft = Math.ceil((new Date(member.endDate).getTime() - Date.now()) / 86400000);
  const subject = `Membership Renewal Reminder — ${member.name}`;
  const text = `Hi ${member.name}! 👋

This is a friendly reminder from Deffizzy Gym & Fitness Center.

Your ${member.packageName} membership expires on ${expDate} — only ${Math.max(daysLeft, 0)} day(s) left!

Please visit us or contact our staff to renew and avoid losing access.

Thank you for being part of the Deffizzy family! 💪

— The Deffizzy Gym Team`;
  await sendEmail(member.email, subject, text);
}

export async function sendPaymentReceiptEmail(member: {
  name: string;
  email: string;
  packageName: string;
  paymentAmount: number | string;
  paymentMethod: string;
  paymentRef: string;
  paymentDate: string;
  endDate: string;
}): Promise<void> {
  if (!member.email || !member.email.includes("@")) return;
  const subject = `Payment Receipt — Deffizzy Gym`;
  const text = `Hi ${member.name},

Thank you for your payment! Here is your receipt:

• Package: ${member.packageName}
• Amount Paid: GHS ${Number(member.paymentAmount).toLocaleString("en-GH", { minimumFractionDigits: 2 })}
• Payment Method: ${member.paymentMethod}
• Reference: ${member.paymentRef || "N/A"}
• Payment Date: ${member.paymentDate}
• Membership Valid Until: ${member.endDate}

Keep this email as proof of payment.

Thank you for choosing Deffizzy Gym & Fitness Center! 🏋️

— The Deffizzy Gym Team`;
  await sendEmail(member.email, subject, text);
}

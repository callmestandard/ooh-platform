import nodemailer, { type Transporter } from 'nodemailer';
import { TEAM_WHATSAPP } from './public-links';

// Email goes out through a normal mailbox over SMTP (Gmail / Google Workspace
// by default). Vercel env:
//   SMTP_USER  the mailbox address, e.g. bookings@yourcompany.com
//   SMTP_PASS  a Google "app password" for that mailbox (not its normal password)
//   EMAIL_FROM optional display name + address; defaults to "OOH Platform <SMTP_USER>"
//   SMTP_HOST / SMTP_PORT optional; default smtp.gmail.com:465
const SMTP_USER = process.env.SMTP_USER ?? '';
const SMTP_PASS = (process.env.SMTP_PASS ?? '').replace(/\s+/g, '');   // app passwords are shown with spaces
const FROM      = process.env.EMAIL_FROM || `OOH Platform <${SMTP_USER}>`;
// Links in emails. oohplatform.ng isn't live yet, so fall back to the address that works.
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://ooh-platform-xi.vercel.app').replace(/\/$/, '');

let transport: Transporter | null = null;
function mailer(): Transporter {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 465);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    });
  }
  return transport;
}

/** Whether email sending is set up at all. */
export const emailConfigured = () => !!(SMTP_USER && SMTP_PASS);

/** Sends one email. Never throws; returns whether it was accepted. */
export type EmailAttachment = { filename: string; content: Buffer; contentType?: string };

export async function sendEmail(to: string, subject: string, html: string, attachments?: EmailAttachment[]): Promise<boolean> {
  if (!emailConfigured() || !to) return false;
  try {
    await mailer().sendMail({ from: FROM, to, subject, html, attachments });
    return true;
  } catch (err) {
    console.error('[email] send failed:', err);
    return false;
  }
}

// ── HTML shell ────────────────────────────────────────────────────────────────

function emailWrap(preheader: string, body: string, footerNote = 'You&apos;re receiving this because you have an account on OOH Platform.'): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>OOH Platform</title>
</head>
<body style="margin:0;padding:0;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
<span style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${preheader}&nbsp;‌&nbsp;‌&nbsp;‌&nbsp;‌&nbsp;‌&nbsp;‌</span>
<table width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;padding:32px 16px;">
  <tr><td align="center">
    <table width="100%" style="max-width:560px;" cellpadding="0" cellspacing="0">

      <!-- Logo bar -->
      <tr><td style="padding:0 0 20px;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="background:#0F172A;border-radius:12px 12px 0 0;padding:18px 28px;">
              <span style="font-size:18px;font-weight:800;color:#F8FAFC;letter-spacing:-0.5px;">OOH <span style="color:#1B4F8A;">Platform</span></span>
            </td>
          </tr>
        </table>
      </td></tr>

      <!-- Card -->
      <tr><td style="background:#fff;border-radius:0 0 12px 12px;padding:32px 28px 28px;box-shadow:0 2px 12px rgba(0,0,0,0.06);">
        ${body}
      </td></tr>

      <!-- Footer -->
      <tr><td style="padding:20px 0 0;text-align:center;">
        <p style="font-size:11px;color:#94A3B8;margin:0;">${process.env.NEXT_PUBLIC_MVP_MODE !== 'false' ? 'Nigeria&apos;s billboard marketplace' : 'Nigeria&apos;s OOH Advertising Operating System'} · <a href="${APP_URL}" style="color:#1B4F8A;text-decoration:none;">${APP_URL.replace(/^https?:\/\//, '')}</a></p>
        <p style="font-size:11px;color:#CBD5E1;margin:4px 0 0;">${footerNote}</p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

function btn(label: string, href: string, color = '#1B4F8A'): string {
  return `<table cellpadding="0" cellspacing="0" style="margin:24px 0 0;">
    <tr><td style="background:${color};border-radius:9px;">
      <a href="${href}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#fff;text-decoration:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">${label}</a>
    </td></tr>
  </table>`;
}

function metaRow(label: string, value: string): string {
  return `<tr>
    <td style="padding:6px 0;font-size:12px;color:#94A3B8;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;width:120px;">${label}</td>
    <td style="padding:6px 0;font-size:13px;color:#0F172A;font-weight:600;">${value}</td>
  </tr>`;
}

// ── Email builders ────────────────────────────────────────────────────────────

export async function emailInvoiceSent(params: {
  to: string;
  invoiceNumber: string;
  totalAmount: number;
  agencyName: string;
  dueDate?: string | null;
  invoiceId: string;
}) {
  const amount = '₦' + Number(params.totalAmount).toLocaleString('en-NG');
  const due    = params.dueDate ? new Date(params.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  const link   = `${APP_URL}/invoice/${params.invoiceId}`;

  const html = emailWrap(
    `Invoice ${params.invoiceNumber} — ${amount} due${due ? ' ' + due : ''}`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">You have a new invoice</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">${params.agencyName} has sent you an invoice for payment.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:16px 20px;margin:0 0 8px;">
       <tbody>
         ${metaRow('Invoice', params.invoiceNumber)}
         ${metaRow('Amount', `<span style="font-size:20px;font-family:monospace;color:#0F172A;font-weight:800;">${amount}</span>`)}
         ${metaRow('From', params.agencyName)}
         ${due ? metaRow('Due date', `<span style="color:${new Date(params.dueDate!) < new Date() ? '#DC2626' : '#0F172A'}">${due}</span>`) : ''}
       </tbody>
     </table>
     ${btn('View &amp; Pay Invoice', link)}
     <p style="font-size:12px;color:#94A3B8;margin:16px 0 0;">Or copy this link: <a href="${link}" style="color:#1B4F8A;">${link}</a></p>`
  );

  await sendEmail(params.to, `Invoice ${params.invoiceNumber} — ${amount} from ${params.agencyName}`, html);
}

export async function emailPaymentReceived(params: {
  to: string;
  invoiceNumber: string;
  totalAmount: number;
  clientName: string;
  invoiceId: string;
}) {
  const amount = '₦' + Number(params.totalAmount).toLocaleString('en-NG');
  const link   = `${APP_URL}/dashboard/agency/invoices/${params.invoiceId}`;

  const html = emailWrap(
    `Payment received — ${amount} from ${params.clientName}`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">Payment received</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">${params.clientName} has paid invoice ${params.invoiceNumber}.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#ECFDF5;border-radius:10px;padding:16px 20px;margin:0 0 8px;border:1px solid #A7F3D0;">
       <tbody>
         ${metaRow('Invoice', params.invoiceNumber)}
         ${metaRow('Amount', `<span style="font-size:20px;font-family:monospace;color:#065F46;font-weight:800;">${amount}</span>`)}
         ${metaRow('Paid by', params.clientName)}
         ${metaRow('Status', '<span style="color:#065F46;font-weight:700;">✓ SETTLED</span>')}
       </tbody>
     </table>
     ${btn('View Invoice', link, '#059669')}`
  );

  await sendEmail(params.to, `Payment received — ${amount} from ${params.clientName}`, html);
}

export async function emailMPISent(params: {
  to: string;
  invoiceNumber: string;
  totalAmount: number;
  ownerName: string;
  invoiceId: string;
}) {
  const amount = '₦' + Number(params.totalAmount).toLocaleString('en-NG');
  const link   = `${APP_URL}/dashboard/agency/invoices`;

  const html = emailWrap(
    `Media partner invoice ${params.invoiceNumber} — ${amount}`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">New media partner invoice</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">${params.ownerName} has raised an invoice for board placement fees. Review it in your invoices dashboard.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:16px 20px;margin:0 0 8px;">
       <tbody>
         ${metaRow('Invoice', params.invoiceNumber)}
         ${metaRow('Amount', `<span style="font-size:20px;font-family:monospace;font-weight:800;">${amount}</span>`)}
         ${metaRow('From', params.ownerName)}
       </tbody>
     </table>
     ${btn('Review Invoice', link)}`
  );

  await sendEmail(params.to, `Media partner invoice from ${params.ownerName} — ${amount}`, html);
}

export async function emailPlanSentForApproval(params: {
  to: string;
  clientName: string;
  agencyName: string;
  campaignName: string;
  boardCount: number;
}) {
  const link = `${APP_URL}/dashboard/client?tab=plan`;

  const html = emailWrap(
    `${params.agencyName} has sent a media plan for your review`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">Media plan ready for review</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">Hi ${params.clientName}, <strong>${params.agencyName}</strong> has sent you a media plan for your approval. Please review and approve or decline each board.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:16px 20px;margin:0 0 8px;">
       <tbody>
         ${metaRow('Campaign', params.campaignName)}
         ${metaRow('Boards', `${params.boardCount} board${params.boardCount !== 1 ? 's' : ''} proposed`)}
         ${metaRow('Agency', params.agencyName)}
       </tbody>
     </table>
     ${btn('Review Media Plan', link, '#7C3AED')}`
  );

  await sendEmail(params.to, `Media plan from ${params.agencyName} — ${params.boardCount} boards ready for approval`, html);
}

export async function emailPlanApproved(params: {
  to: string;
  agencyName: string;
  clientName: string;
  campaignName: string;
  boardCount: number;
  campaignId: string;
}) {
  const link = `${APP_URL}/dashboard/agency/campaigns/${params.campaignId}`;

  const html = emailWrap(
    `${params.clientName} approved the media plan`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">Media plan approved!</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;"><strong>${params.clientName}</strong> has approved the media plan. All ${params.boardCount} board${params.boardCount !== 1 ? 's' : ''} are confirmed — you can proceed to production.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#ECFDF5;border-radius:10px;padding:16px 20px;margin:0 0 8px;border:1px solid #A7F3D0;">
       <tbody>
         ${metaRow('Campaign', params.campaignName)}
         ${metaRow('Boards', `${params.boardCount} approved`)}
         ${metaRow('Client', params.clientName)}
         ${metaRow('Status', '<span style="color:#065F46;font-weight:700;">✓ APPROVED</span>')}
       </tbody>
     </table>
     ${btn('View Campaign', link, '#059669')}`
  );

  await sendEmail(params.to, `${params.clientName} approved the media plan — ${params.campaignName}`, html);
}

export async function emailNewBookingRequest(params: {
  to: string;
  ownerName: string;
  boardName: string;
  agencyName: string;
  campaignName: string;
  /** null = a quote request: no amount was offered. */
  rate: number | null;
  bookingId: string;
}) {
  const amount = params.rate ? '₦' + Number(params.rate).toLocaleString('en-NG') : null;
  const link   = `${APP_URL}/dashboard/owner/negotiations`;

  const html = emailWrap(
    `New booking request for ${params.boardName}`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">New booking request</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">Hi ${params.ownerName}, <strong>${params.agencyName}</strong> wants to book one of your boards.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:16px 20px;margin:0 0 8px;">
       <tbody>
         ${metaRow('Board', params.boardName)}
         ${metaRow('Campaign', params.campaignName)}
         ${metaRow('Agency', params.agencyName)}
         ${amount ? metaRow('Offered rate', `<span style="font-family:monospace;font-weight:700;">${amount}/mo</span>`) : metaRow('Offer', 'Quote requested — please reply with your rate')}
       </tbody>
     </table>
     ${btn('Review &amp; Respond', link)}`
  );

  await sendEmail(params.to, `Booking request from ${params.agencyName} — ${params.boardName}`, html);
}

export async function emailBookingAccepted(params: {
  to: string;
  agencyName: string;
  ownerName: string;
  boardName: string;
  agreedRate: number;
  bookingId: string;
}) {
  const amount = '₦' + Number(params.agreedRate).toLocaleString('en-NG');
  const link   = `${APP_URL}/dashboard/agency/negotiations/${params.bookingId}`;

  const html = emailWrap(
    `Your booking for ${params.boardName} has been accepted`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">Booking accepted!</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">Hi ${params.agencyName}, <strong>${params.ownerName}</strong> has accepted your booking request. The deal is agreed.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#ECFDF5;border-radius:10px;padding:16px 20px;margin:0 0 8px;border:1px solid #A7F3D0;">
       <tbody>
         ${metaRow('Board', params.boardName)}
         ${metaRow('Owner', params.ownerName)}
         ${metaRow('Agreed rate', `<span style="font-family:monospace;font-weight:700;">${amount}/mo</span>`)}
         ${metaRow('Status', '<span style="color:#065F46;font-weight:700;">✓ AGREED</span>')}
       </tbody>
     </table>
     ${btn('View Booking', link, '#059669')}`
  );

  await sendEmail(params.to, `Booking accepted — ${params.boardName} at ${amount}/mo`, html);
}

export async function emailBookingDeclined(params: {
  to: string;
  agencyName: string;
  ownerName: string;
  boardName: string;
  bookingId: string;
}) {

  const html = emailWrap(
    `Your booking request for ${params.boardName} was declined`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">Booking declined</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">Hi ${params.agencyName}, <strong>${params.ownerName}</strong> has declined your booking request for <strong>${params.boardName}</strong>.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#FEF2F2;border-radius:10px;padding:16px 20px;margin:0 0 8px;border:1px solid #FECACA;">
       <tbody>
         ${metaRow('Board', params.boardName)}
         ${metaRow('Owner', params.ownerName)}
         ${metaRow('Status', '<span style="color:#991B1B;font-weight:700;">✗ DECLINED</span>')}
       </tbody>
     </table>
     <p style="font-size:13px;color:#64748B;margin:16px 0 0;line-height:1.6;">You can browse other available boards on the marketplace or reach out to the owner directly.</p>
     ${btn('Browse Available Boards', `${APP_URL}/marketplace`, '#64748B')}`
  );

  await sendEmail(params.to, `Booking declined — ${params.boardName}`, html);
}

export async function emailBookingCounterOffer(params: {
  to: string;
  agencyName: string;
  ownerName: string;
  boardName: string;
  counterRate: number;
  bookingId: string;
}) {
  const amount = '₦' + Number(params.counterRate).toLocaleString('en-NG');
  const link   = `${APP_URL}/dashboard/agency/negotiations/${params.bookingId}`;

  const html = emailWrap(
    `Counter offer on ${params.boardName} — ${amount}/mo`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">Counter offer received</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">Hi ${params.agencyName}, <strong>${params.ownerName}</strong> has sent a counter offer for <strong>${params.boardName}</strong>.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#EFF6FF;border-radius:10px;padding:16px 20px;margin:0 0 8px;border:1px solid #BFDBFE;">
       <tbody>
         ${metaRow('Board', params.boardName)}
         ${metaRow('Owner', params.ownerName)}
         ${metaRow('Counter rate', `<span style="font-family:monospace;font-weight:700;color:#1D4ED8;">${amount}/mo</span>`)}
       </tbody>
     </table>
     ${btn('Respond to Offer', link)}`
  );

  await sendEmail(params.to, `Counter offer from ${params.ownerName} — ${params.boardName} at ${amount}/mo`, html);
}

// ── Board requests (MVP marketplace loop) ────────────────────────────────────
// Every value below can come from a user (board names, company names, notes),
// so it is escaped before going into the HTML.

export function escapeHtml(s: string | null | undefined): string {
  return esc(s);
}

function esc(s: string | null | undefined): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function ngDate(d: string | null | undefined): string {
  if (!d) return '—';
  const t = new Date(d);
  return isNaN(t.getTime()) ? '—' : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export type RequestEmailInfo = {
  boardName: string;
  location: string;
  startDate: string;
  endDate: string;
  buyerCompany: string;
  ownerName: string;
};

function requestTable(r: RequestEmailInfo, extra = ''): string {
  return `<table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:16px 20px;margin:0 0 8px;">
    <tbody>
      ${metaRow('Board', esc(r.boardName))}
      ${r.location ? metaRow('Location', esc(r.location)) : ''}
      ${metaRow('Dates', `${ngDate(r.startDate)} – ${ngDate(r.endDate)}`)}
      ${extra}
    </tbody>
  </table>`;
}

const h1 = (t: string) => `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">${t}</h1>`;
const lead = (t: string) => `<p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">${t}</p>`;

/** To the board's owner: a buyer wants this board. */
export async function emailRequestToOwner(to: string, r: RequestEmailInfo) {
  const html = emailWrap(
    `New request for ${esc(r.boardName)}`,
    `${h1('A buyer wants your board')}
     ${lead(`${esc(r.buyerCompany)} has asked whether <strong>${esc(r.boardName)}</strong> is available for their dates. Reply with your availability and price — buyers who hear back quickly are far more likely to book.`)}
     ${requestTable(r, metaRow('Buyer', esc(r.buyerCompany)))}
     ${btn('Reply to the request', `${APP_URL}/dashboard/owner/availability-requests`)}`,
  );
  await sendEmail(to, `New request: ${r.boardName} (${ngDate(r.startDate)} – ${ngDate(r.endDate)})`, html);
}

/** To the buyer: we have your request. */
export async function emailRequestConfirmation(to: string, r: RequestEmailInfo, ownerOnPlatform: boolean) {
  const html = emailWrap(
    `We've received your request for ${esc(r.boardName)}`,
    `${h1('Request received')}
     ${lead(ownerOnPlatform
       ? `We've sent your request to the media owner. Once they confirm the board is free, we'll email you our quotation.`
       : `This board's owner isn't on the platform yet, so our team will contact them for you. Once the board is confirmed free, we'll email you our quotation.`)}
     ${requestTable(r)}
     ${btn('Track your request', `${APP_URL}/dashboard/agency/requests`)}`,
  );
  await sendEmail(to, `Request received: ${r.boardName}`, html);
}

/** To our team: a new request came in. */
export async function emailRequestToAdmin(to: string, r: RequestEmailInfo, ownerOnPlatform: boolean) {
  const html = emailWrap(
    `New request for ${esc(r.boardName)} from ${esc(r.buyerCompany)}`,
    `${h1('New board request')}
     ${lead(ownerOnPlatform
       ? `${esc(r.buyerCompany)} requested a board owned by ${esc(r.ownerName)}. The owner has been notified.`
       : `<strong>Follow-up needed:</strong> the owner of this board has no account, so nobody has been notified but us.`)}
     ${requestTable(r, metaRow('Buyer', esc(r.buyerCompany)) + metaRow('Owner', esc(r.ownerName)))}
     ${btn('Open the Requests console', `${APP_URL}/dashboard/admin/requests`)}`,
  );
  await sendEmail(to, `${ownerOnPlatform ? 'New request' : 'Follow up'}: ${r.boardName} — ${r.buyerCompany}`, html);
}

/**
 * To the buyer: the owner (or our team) answered. Never shows the owner's
 * price (061): the buyer's price comes in our quotation.
 */
export async function emailOwnerReplied(to: string, r: RequestEmailInfo, reply: { available: boolean; from: string | null; to: string | null; conditions: string | null; note: string | null }) {
  const extra = reply.available
    ? metaRow('Status', '<span style="color:#047857;">Available</span>')
      + (reply.from || reply.to ? metaRow('Available', `${ngDate(reply.from ?? r.startDate)} – ${ngDate(reply.to ?? r.endDate)}`) : '')
      + (reply.conditions ? metaRow('Conditions', esc(reply.conditions)) : '')
    : metaRow('Status', '<span style="color:#B45309;">Not available for these dates</span>');
  const html = emailWrap(
    reply.available ? `${esc(r.boardName)} is available — your quotation is on its way` : `${esc(r.boardName)} isn't available for your dates`,
    `${h1(reply.available ? 'Good news: the board is available' : 'The board is not available')}
     ${lead(reply.available
       ? `<strong>${esc(r.boardName)}</strong> is available for your dates. We're preparing your quotation now and will email it to you shortly.`
       : `Unfortunately <strong>${esc(r.boardName)}</strong> isn't available for your dates. Browse other locations nearby — our team can also help you find an alternative.`)}
     ${requestTable(r, extra)}
     ${reply.note ? `<p style="font-size:13px;color:#475569;margin:12px 0 0;line-height:1.6;border-left:3px solid #E2E8F0;padding-left:12px;">${esc(reply.note)}</p>` : ''}
     ${reply.available ? btn('Track your request', `${APP_URL}/dashboard/agency/requests`) : btn('Find other locations', `${APP_URL}/marketplace`)}`,
  );
  await sendEmail(to, reply.available ? `Available: ${r.boardName}` : `Not available: ${r.boardName}`, html);
}

/** To the buyer, the owner or our team: a deal was agreed. */
export async function emailDealAgreed(to: string, r: RequestEmailInfo, who: 'buyer' | 'owner' | 'admin', rate: number | null) {
  // An owner never sees a price here: it could be our selling price (061).
  const rateRow = rate && who !== 'owner' ? metaRow('Agreed price', `<span style="font-family:monospace;font-weight:800;">₦${Math.round(rate).toLocaleString('en-NG')}</span> per month`) : '';
  const copy = {
    buyer: { title: 'Quote accepted', text: 'Thanks. Our team will now check with the media owner and contact you to confirm the booking. The board is not booked until the owner confirms.', link: `${APP_URL}/dashboard/agency/requests`, cta: 'View your request' },
    owner: { title: 'Deal agreed', text: `You and ${esc(r.buyerCompany)} agreed terms for <strong>${esc(r.boardName)}</strong>. Our team will contact you to complete the booking.`, link: `${APP_URL}/dashboard/owner/negotiations`, cta: 'View the deal' },
    admin: { title: 'Deal agreed — complete the booking', text: `${esc(r.buyerCompany)} and ${esc(r.ownerName)} agreed terms. Contact both sides to complete the booking, then move the request to Booking in progress.`, link: `${APP_URL}/dashboard/admin/requests`, cta: 'Open the Requests console' },
  }[who];
  const html = emailWrap(
    `${copy.title}: ${esc(r.boardName)}`,
    `${h1(copy.title)}
     ${lead(copy.text)}
     ${requestTable(r, metaRow('Buyer', esc(r.buyerCompany)) + rateRow)}
     ${btn(copy.cta, copy.link, '#059669')}`,
  );
  await sendEmail(to, `${who === 'admin' ? 'Action needed — deal agreed' : who === 'buyer' ? 'Quote accepted' : 'Deal agreed'}: ${r.boardName}`, html);
}

/**
 * Weekly reminder to a media owner (055): confirm which boards are free and
 * answer waiting requests, from their private no-login link.
 */
type OwnerReminder = { ownerName: string; url: string; boards: number; stale: number; waiting: number };

export async function emailOwnerReminder(to: string, o: OwnerReminder): Promise<boolean> {
  const { subject, html } = ownerReminderEmail(o);
  return sendEmail(to, subject, html);
}

/** Subject and HTML of the weekly owner reminder (separate so it can be previewed). */
export function ownerReminderEmail(o: OwnerReminder): { subject: string; html: string } {
  const s = (n: number, one: string, many: string) => (n === 1 ? one : many);
  const subject = o.waiting > 0
    ? `${o.waiting} buyer ${s(o.waiting, 'request is', 'requests are')} waiting for your answer`
    : `Are your ${o.boards} ${s(o.boards, 'board', 'boards')} free this week?`;
  const asks = [
    o.waiting > 0 ? `<li style="margin:0 0 6px;"><strong>${o.waiting}</strong> buyer ${s(o.waiting, 'request needs', 'requests need')} your answer (available? your price?)</li>` : '',
    o.stale > 0 ? `<li style="margin:0 0 6px;">Confirm which of your <strong>${o.boards}</strong> ${s(o.boards, 'board is', 'boards are')} free, booked or off</li>` : '',
  ].join('');
  const html = emailWrap(
    o.waiting > 0 ? 'Buyers are waiting for your answer' : 'A one-minute check of your boards',
    `${h1(`Hello ${esc(o.ownerName)}`)}
     ${lead('Your weekly check with OOH Platform. It takes about a minute and needs no login.')}
     <ul style="font-size:14px;color:#334155;line-height:1.6;margin:0 0 4px;padding-left:20px;">${asks}</ul>
     ${btn(o.waiting > 0 ? 'Answer requests and update boards' : 'Update my boards', o.url)}
     <p style="font-size:12px;color:#94A3B8;margin:20px 0 0;line-height:1.6;">Buyers book boards that show as free, so keeping this up to date brings you more requests. This link is just for you; please don&apos;t share it.</p>`,
    `You&apos;re receiving this weekly because OOH Platform lists your boards.${TEAM_WHATSAPP ? ` To stop, WhatsApp us on 0${TEAM_WHATSAPP.slice(3)}.` : ''}`,
  );
  return { subject, html };
}

// ── Quotations (061) ──────────────────────────────────────────────────────────
// Buyer-facing amounts only. Owner prices, costs and margins never go in these.

export type QuotationEmailInfo = {
  ref: string; title: string | null; total: number; vatAmount: number; validUntil: string | null;
  buyerCompany: string; paymentTerms: string | null;
  lines: { description: string; lineTotal: number }[];
};

const money = (n: number) => `${n < 0 ? '−' : ''}₦${Math.abs(Math.round(n)).toLocaleString('en-NG')}`;

function quoteTable(q: QuotationEmailInfo): string {
  const rows = q.lines.map(l => `<tr>
      <td style="padding:7px 0;font-size:13px;color:#334155;border-bottom:1px solid #EEF2F6;">${esc(l.description)}</td>
      <td style="padding:7px 0;font-size:13px;color:#0F172A;font-weight:600;text-align:right;white-space:nowrap;border-bottom:1px solid #EEF2F6;">${money(l.lineTotal)}</td>
    </tr>`).join('');
  return `<table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:14px 20px;margin:0 0 8px;">
    <tbody>
      ${rows}
      ${q.vatAmount ? `<tr><td style="padding:7px 0;font-size:12px;color:#64748B;">VAT</td><td style="padding:7px 0;font-size:12px;color:#64748B;text-align:right;">${money(q.vatAmount)}</td></tr>` : ''}
      <tr><td style="padding:9px 0 0;font-size:14px;color:#0F172A;font-weight:800;">Total</td>
          <td style="padding:9px 0 0;font-size:16px;color:#0F172A;font-weight:800;text-align:right;font-family:monospace;">${money(q.total)}</td></tr>
    </tbody>
  </table>`;
}

/** To the buyer: here is your quotation (PDF attached). */
export function quotationSentEmail(q: QuotationEmailInfo, revised: boolean): { subject: string; html: string } {
  const html = emailWrap(
    `Your quotation ${esc(q.ref)} — ${money(q.total)}`,
    `${h1(revised ? 'Your updated quotation' : 'Your quotation is ready')}
     ${lead(`Quotation <strong>${esc(q.ref)}</strong>${q.title ? ` for ${esc(q.title)}` : ''}. It's valid until <strong>${ngDate(q.validUntil)}</strong>. Accept it, decline it or ask us a question from your requests page. The PDF is attached.`)}
     ${quoteTable(q)}
     ${q.paymentTerms ? `<p style="font-size:12px;color:#64748B;margin:10px 0 0;line-height:1.6;"><strong>Payment:</strong> ${esc(q.paymentTerms)}</p>` : ''}
     <p style="font-size:12px;color:#64748B;margin:10px 0 0;line-height:1.6;">Nothing is booked until you accept and our team confirms the booking with the media owner.</p>
     ${btn('Review and accept', `${APP_URL}/dashboard/agency/requests`)}`,
  );
  return { subject: `${revised ? 'Updated quotation' : 'Quotation'} ${q.ref}: ${money(q.total)}`, html };
}

/** To the buyer: we withdrew a quotation. */
export function quotationWithdrawnEmail(q: QuotationEmailInfo, reason: string | null): { subject: string; html: string } {
  const html = emailWrap(
    `Quotation ${esc(q.ref)} was withdrawn`,
    `${h1('Quotation withdrawn')}
     ${lead(`We've withdrawn quotation <strong>${esc(q.ref)}</strong>, so it can no longer be accepted.${reason ? ` Reason: ${esc(reason)}` : ''} Our team will be in touch.`)}
     ${btn('View your requests', `${APP_URL}/dashboard/agency/requests`)}`,
  );
  return { subject: `Quotation withdrawn: ${q.ref}`, html };
}

/** To the buyer: the booking from their quotation is confirmed. */
export function bookingConfirmedEmail(q: QuotationEmailInfo): { subject: string; html: string } {
  const html = emailWrap(
    `Booking confirmed — ${esc(q.ref)}`,
    `${h1('Your booking is confirmed')}
     ${lead(`The media owner has confirmed the booking for quotation <strong>${esc(q.ref)}</strong>. Our team will send next steps for artwork and payment.`)}
     ${quoteTable(q)}
     ${btn('View your requests', `${APP_URL}/dashboard/agency/requests`, '#059669')}`,
  );
  return { subject: `Booking confirmed: ${q.ref}`, html };
}

/** To our team: the buyer accepted, declined or asked about a quotation. */
export function quotationAnsweredEmail(q: QuotationEmailInfo, action: 'accepted' | 'declined' | 'clarify', note: string | null): { subject: string; html: string } {
  const title = action === 'accepted' ? 'Quotation accepted — confirm the booking'
    : action === 'declined' ? 'Quotation declined' : 'Question about a quotation';
  const html = emailWrap(
    `${title}: ${esc(q.ref)}`,
    `${h1(title)}
     ${lead(`${esc(q.buyerCompany)} ${action === 'accepted' ? 'accepted' : action === 'declined' ? 'declined' : 'asked about'} quotation <strong>${esc(q.ref)}</strong> (${money(q.total)}).${action === 'accepted' ? ' Confirm availability with the owner, then confirm the booking.' : ''}`)}
     ${note ? `<p style="font-size:13px;color:#475569;margin:0 0 12px;line-height:1.6;border-left:3px solid #E2E8F0;padding-left:12px;">${esc(note)}</p>` : ''}
     ${btn('Open quotations', `${APP_URL}/dashboard/admin/quotations`)}`,
  );
  return { subject: `${title}: ${q.ref} — ${q.buyerCompany}`, html };
}

// ── Requests from an owner's shared boards (072) ─────────────────────────────

/** `path` is the dashboard page to open; null for an owner without a login. */
export async function emailInventoryRequest(to: string, r: { owner: string; board: string | null; place: string | null; name: string; company: string; contact: string; message: string }, path: string | null) {
  const html = emailWrap(
    `${escapeHtml(r.name)} asked about ${escapeHtml(r.board ?? 'your boards')}`,
    `<h1 style="font-size:22px;font-weight:800;color:#0F172A;margin:0 0 8px;">New request for ${escapeHtml(r.owner)}</h1>
     <p style="font-size:14px;color:#64748B;margin:0 0 24px;line-height:1.6;">Someone asked about ${r.board ? 'a board' : 'boards'} on ${escapeHtml(r.owner)}&apos;s shared page. Reply to them soon, while they are still choosing.</p>
     <table cellpadding="0" cellspacing="0" style="width:100%;background:#F8FAFC;border-radius:10px;padding:16px 20px;margin:0 0 8px;"><tbody>
       ${r.board ? metaRow('Board', escapeHtml([r.board, r.place].filter(Boolean).join(', '))) : ''}
       ${metaRow('Name', escapeHtml(r.name))}
       ${r.company ? metaRow('Company', escapeHtml(r.company)) : ''}
       ${metaRow('Contact', escapeHtml(r.contact))}
       ${r.message ? metaRow('Message', escapeHtml(r.message)) : ''}
     </tbody></table>
     ${path ? btn('See all requests', `${APP_URL}${path}`) : ''}`,
    path ? undefined : 'You&apos;re receiving this because your boards are shared through OOH Platform.',
  );
  await sendEmail(to, `New request: ${(r.board ?? r.owner).replace(/[\r\n]+/g, ' ')}`, html);
}

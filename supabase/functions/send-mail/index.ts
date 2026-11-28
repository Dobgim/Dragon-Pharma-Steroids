// PeptiCore Pharma Labs — email + automatic Bitcoin payment function.
// Runs on Supabase Edge Functions, so it works for every host (Vercel,
// Hostinger, …). Every email is sent FROM info@pepticorepharmalabs.com via SMTP.
//
// Requests (POST JSON):
//   { type: 'order',    orderId }                     receipt to customer + copy to store
//   { type: 'contact',  name, email, orderId, subject, message }
//   { type: 'btc_paid', orderId, txid }                verify on-chain, mark Paid, email both
//   { type: 'btc_scan' }  (header x-cron-key)          check all pending BTC orders (cron)
//
// Secrets: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, CRON_KEY
// (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.)

import nodemailer from 'npm:nodemailer@6.9.16';
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const STORE_EMAIL = 'info@pepticorepharmalabs.com';
const STORE_NAME = 'PeptiCore Pharma Labs';
const SITE_URL = 'https://pepticorepharmalabs.com';
const BTC_ADDRESS = 'bc1q2sc36nxvstddk3c2kpnh7hn3fxfuy0fu3dv2q5';
const WHATSAPP = '+44 7348 150471';
const EXPLORERS = ['https://mempool.space/api', 'https://blockstream.info/api'];

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

const transporter = nodemailer.createTransport({
  host: Deno.env.get('SMTP_HOST'),
  port: Number(Deno.env.get('SMTP_PORT') || 465),
  secure: Number(Deno.env.get('SMTP_PORT') || 465) === 465,
  auth: { user: Deno.env.get('SMTP_USER'), pass: Deno.env.get('SMTP_PASS') },
});

// ── CORS: only our own sites may call this ───────────────────────────────
function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  try {
    const h = new URL(origin).hostname;
    if (h === 'pepticorepharmalabs.com' || h.endsWith('.pepticorepharmalabs.com')) return origin;
    if (h.endsWith('.vercel.app') && h.startsWith('dragon-pharma-steroids')) return origin;
    if (h === 'localhost' || h === '127.0.0.1') return origin;
  } catch { /* invalid origin */ }
  return null;
}

function json(body: unknown, status = 200, origin: string | null = null) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return new Response(JSON.stringify(body), { status, headers });
}

// ── helpers ──────────────────────────────────────────────────────────────
const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const clean = (v: unknown, max = 300) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
const money = (v: unknown) => '$' + Number(v || 0).toFixed(2);
const validEmail = (e: string) => /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/.test(e) && e.length <= 200;

async function send(to: string, subject: string, html: string, replyTo = STORE_EMAIL) {
  const text = html
    .replace(/<(br|\/p|\/tr|\/h\d|\/div)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&middot;/g, '·').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n').trim();
  await transporter.sendMail({ from: `"${STORE_NAME}" <${STORE_EMAIL}>`, to, replyTo, subject, html, text });
}

function layout(title: string, inner: string) {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#7f1d1d;background:linear-gradient(135deg,#b54444,#6e2828);padding:18px 24px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px"><img src="${SITE_URL}/logo-email.png" width="40" height="40" alt="" style="display:block;border:0"></td>
<td style="color:#ffffff;font-size:19px;font-weight:bold;letter-spacing:.3px">${esc(STORE_NAME)}</td></tr></table></td></tr>
<tr><td style="padding:24px"><h2 style="margin:0 0 16px;font-size:18px">${esc(title)}</h2>${inner}</td></tr>
<tr><td style="padding:16px 24px;background:#fafafa;color:#71717a;font-size:12px;line-height:1.6">
${esc(STORE_NAME)} &middot; <a href="${SITE_URL}" style="color:#b54444">pepticorepharmalabs.com</a><br>
<a href="mailto:${STORE_EMAIL}" style="color:#b54444">${STORE_EMAIL}</a> &middot; WhatsApp ${WHATSAPP}
</td></tr></table></td></tr></table></body></html>`;
}

const row = (label: string, value: string, bold = false) => {
  const w = bold ? 'font-weight:bold;font-size:15px' : '';
  return `<tr><td style="padding:4px 0;color:#52525b;${w}">${esc(label)}</td><td align="right" style="padding:4px 0;${w}">${value}</td></tr>`;
};

const PAYMENT_LABELS: Record<string, string> = {
  bitcoin: 'Bitcoin (BTC)', applepay: 'Apple Pay', zelle: 'Zelle', cashapp: 'Cash App',
};

// deno-lint-ignore no-explicit-any
type OrderRow = Record<string, any>;

async function loadOrder(id: string): Promise<OrderRow | null> {
  if (!/^DP-[A-Z0-9]{4,20}$/.test(id)) return null;
  const { data } = await db.from('orders').select('*').eq('id', id).maybeSingle();
  return data;
}

// ── ORDER RECEIPT ────────────────────────────────────────────────────────
async function sendReceipt(o: OrderRow) {
  const c = o.customer || {};
  const email = clean(c.email, 200);
  if (!validEmail(email)) throw new Error('Invalid customer email');
  const name = clean(`${c.firstName ?? ''} ${c.lastName ?? ''}`, 120);
  const addr = clean([c.address, c.city, `${c.state ?? ''} ${c.zip ?? ''}`.trim(), c.country].filter(Boolean).join(', '), 400);
  const phone = clean(c.phone, 40);
  const isBtc = o.paymentmethod === 'bitcoin';
  const payment = PAYMENT_LABELS[o.paymentmethod] || clean(o.paymentmethod, 40);
  const btc = o.btcamount ? Number(o.btcamount).toFixed(8) : '';
  const speed = o.shippingspeed === 'express' ? 'Express (2–5 business days)' : 'Standard (10–21 business days)';

  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 50).map((it: OrderRow) => {
    const qty = Math.max(1, Number(it.qty) || 1);
    const price = Number(it.price) || 0;
    const hub = it.warehouse === 'usa' ? 'US Hub' : 'International Hub';
    return `<tr><td style="padding:8px 0;border-bottom:1px solid #e4e4e7">${esc(clean(it.name, 120))}<br><span style="color:#71717a;font-size:12px">Qty ${qty} &middot; ${hub} &middot; ${money(price)} each</span></td><td align="right" style="padding:8px 0;border-bottom:1px solid #e4e4e7">${money(price * qty)}</td></tr>`;
  }).join('');

  const totals = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:14px">`
    + row('Subtotal', money(o.subtotal))
    + (Number(o.promodiscount) > 0 ? row('Promo discount', '-' + money(o.promodiscount)) : '')
    + (Number(o.cryptodiscount) > 0 ? row('Bitcoin discount (20%)', '-' + money(o.cryptodiscount)) : '')
    + row('Shipping', Number(o.shippingfee) === 0 ? 'FREE' : money(o.shippingfee))
    + row('Total', money(o.total), true)
    + (isBtc && btc ? row('Amount in BTC', `${btc} BTC`, true) : '')
    + '</table>';

  const details = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">`
    + row('Order number', `<strong>${esc(o.id)}</strong>`)
    + row('Date', esc(new Date(o.date).toUTCString().replace(' GMT', ' UTC')))
    + row('Payment method', esc(payment))
    + row('Shipping', esc(speed))
    + '</table>'
    + `<p style="margin:16px 0 4px;font-weight:bold">Ship to</p><p style="margin:0;color:#3f3f46;font-size:14px">${esc(name)}<br>${esc(addr)}${phone ? '<br>' + esc(phone) : ''}</p>`
    + `<p style="margin:16px 0 4px;font-weight:bold">Items</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">${items}</table>`
    + totals;

  const pay = isBtc
    ? `<div style="margin-top:20px;padding:16px;border:1px solid #fcd34d;background:#fffbeb;border-radius:8px;font-size:14px"><strong>How to pay:</strong> send exactly <strong>${btc ? btc + ' BTC' : money(o.total) + ' in BTC'}</strong> to this Bitcoin address:<br><code style="display:block;margin:8px 0;padding:8px;background:#ffffff;border:1px solid #e4e4e7;border-radius:6px;word-break:break-all">${BTC_ADDRESS}</code><span style="color:#71717a;font-size:12px">Your payment is detected automatically and you will receive a confirmation email.</span></div>`
    : `<div style="margin-top:20px;padding:16px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;font-size:14px"><strong>Next step:</strong> we will email you the ${esc(payment)} payment details shortly. Once your payment is received, your order ships.</div>`;

  await send(email, `Your order receipt ${o.id} — ${STORE_NAME}`,
    layout(`Thank you for your order, ${clean(c.firstName, 60)}!`,
      `<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">We have received your order. Here is your order receipt — please keep it for your records.</p>${details}${pay}<p style="font-size:13px;color:#71717a;margin-top:20px">Questions? Just reply to this email or message us on WhatsApp.</p>`));
  await send(STORE_EMAIL, `New Order ${o.id} — ${payment}`,
    layout(`New order ${o.id}${isBtc ? ' (Bitcoin)' : ` — send ${payment} payment details`}`,
      `<p style="font-size:14px;margin:0 0 12px"><strong>Customer:</strong> ${esc(name)} &lt;${esc(email)}&gt;${phone ? ' &middot; ' + esc(phone) : ''}</p>${details}${pay}`),
    email);
}

// ── BITCOIN ──────────────────────────────────────────────────────────────
interface ExplorerTx { txid: string; vout: { scriptpubkey_address?: string; value: number }[]; status?: { confirmed?: boolean; block_time?: number } }

async function explorer<T>(path: string): Promise<T | null> {
  for (const base of EXPLORERS) {
    try {
      const r = await fetch(base + path, { signal: AbortSignal.timeout(8000) });
      if (r.ok) return await r.json() as T;
    } catch { /* next explorer */ }
  }
  return null;
}

const paidToUs = (tx: ExplorerTx) =>
  tx.vout.filter(v => v.scriptpubkey_address === BTC_ADDRESS).reduce((s, v) => s + v.value, 0);

/** Mark an order paid for a verified tx and send the emails (once). */
async function applyPayment(o: OrderRow, tx: ExplorerTx): Promise<string> {
  const expected = Math.round(Number(o.btcamount) * 1e8);
  const received = paidToUs(tx);
  const orderTime = new Date(o.date).getTime() / 1000;
  if (!expected || received < expected) return 'amount does not match';
  if (tx.status?.block_time && tx.status.block_time < orderTime - 600) return 'transaction is older than the order';
  if (o.btctxid && o.btctxid !== tx.txid) return 'order already paid by another transaction';

  if (!o.btctxid) {
    const { data: clash } = await db.from('orders').select('id').eq('btctxid', tx.txid).neq('id', o.id).maybeSingle();
    if (clash) return 'transaction already used by another order';
    const { error } = await db.from('orders').update({
      status: o.status === 'pending' ? 'paid' : o.status,
      btctxid: tx.txid,
      paidat: new Date((tx.status?.block_time ?? Date.now() / 1000) * 1000).toISOString(),
    }).eq('id', o.id);
    if (error) return 'could not update order: ' + error.message;
  }

  if (!o.paymentmailat) {
    const c = o.customer || {};
    const email = clean(c.email, 200);
    const btc = (received / 1e8).toFixed(8);
    const state = tx.status?.confirmed ? 'confirmed on the blockchain' : 'received and is awaiting blockchain confirmation';
    const info = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">`
      + row('Order number', `<strong>${esc(o.id)}</strong>`)
      + row('Order total', money(o.total))
      + row('Amount received', `${btc} BTC`)
      + row('Transaction', `<a href="https://mempool.space/tx/${tx.txid}" style="color:#b54444">View on blockchain</a>`)
      + '</table>';
    if (validEmail(email)) {
      await send(email, `Payment received for order ${o.id} — ${STORE_NAME}`,
        layout('Payment received — thank you!', `<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">Your Bitcoin payment has been ${state}. We are now preparing your order for shipping and will email you the tracking details.</p>${info}`));
    }
    await send(STORE_EMAIL, `BTC payment received — order ${o.id}`,
      layout('Bitcoin payment received', `<p style="font-size:14px;margin:0 0 12px"><strong>Customer:</strong> ${esc(clean(`${c.firstName ?? ''} ${c.lastName ?? ''}`, 120))} &lt;${esc(email)}&gt; — payment ${state}. The order is now marked <strong>Paid</strong>.</p>${info}`),
      validEmail(email) ? email : STORE_EMAIL);
    await db.from('orders').update({ paymentmailat: new Date().toISOString() }).eq('id', o.id);
  }
  return 'ok';
}

async function scanPendingBtc() {
  const { data: orders } = await db.from('orders').select('*')
    .eq('paymentmethod', 'bitcoin').not('btcamount', 'is', null)
    .or('status.eq.pending,and(btctxid.not.is.null,paymentmailat.is.null)')
    .gte('date', new Date(Date.now() - 14 * 86400000).toISOString())
    .order('date', { ascending: true });
  if (!orders?.length) return { checked: 0, paid: 0 };
  const txs = await explorer<ExplorerTx[]>(`/address/${BTC_ADDRESS}/txs`) || [];
  const { data: usedRows } = await db.from('orders').select('btctxid').not('btctxid', 'is', null);
  const used = new Set((usedRows || []).map(r => r.btctxid as string));
  let paid = 0;
  for (const o of orders) {
    const expected = Math.round(Number(o.btcamount) * 1e8);
    const since = new Date(o.date).getTime() / 1000 - 600;
    let tx: ExplorerTx | undefined;
    if (o.btctxid) tx = txs.find(t => t.txid === o.btctxid) || (await explorer<ExplorerTx>(`/tx/${o.btctxid}`)) || undefined;
    else {
      const fits = (t: ExplorerTx) => !used.has(t.txid) && (!t.status?.block_time || t.status.block_time >= since);
      tx = txs.find(t => fits(t) && paidToUs(t) === expected)
        || txs.find(t => fits(t) && paidToUs(t) > expected && paidToUs(t) <= expected * 1.01);
    }
    if (tx && (await applyPayment(o, tx)) === 'ok') { used.add(tx.txid); paid++; }
  }
  return { checked: orders.length, paid };
}

// ── NEW PRODUCT ANNOUNCEMENT ─────────────────────────────────────────────
async function unsubToken(email: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(Deno.env.get('CRON_KEY') || 'pc'),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(email.toLowerCase()));
  return Array.from(new Uint8Array(sig)).slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Every registered customer (excluding admins and anyone who unsubscribed). */
async function announcementRecipients(): Promise<string[]> {
  const emails = new Set<string>();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) break;
    for (const u of data.users) if (u.email && validEmail(u.email)) emails.add(u.email.toLowerCase());
    if (data.users.length < 1000) break;
  }
  const { data: admins } = await db.from('admins').select('email');
  const { data: unsub } = await db.from('email_unsubscribes').select('email');
  for (const r of [...(admins || []), ...(unsub || [])]) emails.delete(String(r.email).toLowerCase());
  return [...emails];
}

async function announceProduct(productId: number, origin: string) {
  const { data: p } = await db.from('products').select('*').eq('id', productId).maybeSingle();
  if (!p) throw new Error('Product not found');
  // Links/images point at the site the admin is using (custom domain or Vercel)
  const base = /localhost|127\.0\.0\.1/.test(origin) ? SITE_URL : origin.replace(/\/$/, '');
  const img = String(p.image || '').startsWith('http') ? p.image : `${base}${p.image || '/products/placeholder.svg'}`;
  const link = `${base}/${p.categoryslug}/${p.slug}`;
  const price = Number(p.usaprice || p.intprice || 0);
  const was = Number(p.usaoriginalprice || p.intoriginalprice || 0);

  const recipients = await announcementRecipients();
  let sent = 0, failed = 0;
  for (const email of recipients) {
    const unsub = `${Deno.env.get('SUPABASE_URL')}/functions/v1/send-mail?unsubscribe=${encodeURIComponent(email)}&t=${await unsubToken(email)}`;
    const html = layout(`New arrival: ${clean(p.name, 120)}`,
      `<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">A new product just landed in our store.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:10px"><tr>
<td width="140" style="padding:12px"><img src="${esc(img)}" width="120" alt="${esc(p.name)}" style="display:block;border-radius:8px;border:0;max-width:120px"></td>
<td style="padding:12px;font-size:14px"><div style="color:#71717a;font-size:12px;text-transform:uppercase;letter-spacing:.5px">${esc(p.category)} &middot; ${esc(p.brand)}</div>
<div style="font-size:17px;font-weight:bold;margin:4px 0">${esc(p.name)}</div>
<div style="color:#52525b">${esc(clean(p.form, 80))}</div>
${price ? `<div style="margin-top:8px;font-size:18px;font-weight:bold;color:#b54444">${money(price)}${was > price ? ` <span style="color:#a1a1aa;font-size:13px;text-decoration:line-through;font-weight:normal">${money(was)}</span>` : ''}</div>` : ''}
</td></tr></table>
<p style="text-align:center;margin:22px 0"><a href="${esc(link)}" style="background:#b54444;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 28px;border-radius:999px;display:inline-block">View product</a></p>
<p style="font-size:11px;color:#a1a1aa;text-align:center">You receive this because you have an account with ${esc(STORE_NAME)}. <a href="${unsub}" style="color:#a1a1aa">Unsubscribe</a></p>`);
    try {
      await send(email, `New arrival: ${clean(p.name, 80)} — ${STORE_NAME}`, html);
      sent++;
    } catch (e) {
      console.error('announce failed', email, e);
      failed++;
    }
  }
  return { sent, failed, total: recipients.length };
}

// ── simple per-instance rate limit ───────────────────────────────────────
const hits = new Map<string, number[]>();
function limited(key: string, max = 10, windowMs = 600000) {
  const now = Date.now();
  const list = (hits.get(key) || []).filter(t => t > now - windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}

// ── handler ──────────────────────────────────────────────────────────────
Deno.serve(async req => {
  const origin = allowedOrigin(req.headers.get('origin'));

  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: origin ? 204 : 403,
      headers: origin ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
      } : {},
    });
  }
  // One-click unsubscribe link from new-product emails
  if (req.method === 'GET') {
    const url = new URL(req.url);
    const email = clean(url.searchParams.get('unsubscribe'), 200).toLowerCase();
    const token = url.searchParams.get('t') || '';
    const page = (msg: string) => new Response(
      `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${STORE_NAME}</title><body style="font-family:Arial,sans-serif;background:#f4f4f5;padding:40px 16px"><div style="max-width:460px;margin:auto;background:#fff;border-radius:12px;padding:28px;text-align:center"><h2 style="color:#b54444;margin-top:0">${esc(STORE_NAME)}</h2><p style="color:#3f3f46">${msg}</p></div></body>`,
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    if (!validEmail(email) || token !== await unsubToken(email)) return page('This unsubscribe link is not valid.');
    await db.from('email_unsubscribes').upsert({ email });
    return page(`You have been unsubscribed. <strong>${esc(email)}</strong> will no longer receive new-product announcements.`);
  }

  if (req.method !== 'POST') return json({ success: false, message: 'Method not allowed' }, 405, origin);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ success: false, message: 'Invalid request' }, 400, origin); }

  // Scheduled scan (database cron) — authenticated with a shared key, no browser origin
  if (body?.type === 'btc_scan') {
    if (!Deno.env.get('CRON_KEY') || req.headers.get('x-cron-key') !== Deno.env.get('CRON_KEY')) {
      return json({ success: false }, 403);
    }
    return json({ success: true, ...(await scanPendingBtc()) });
  }

  if (!origin) return json({ success: false, message: 'Forbidden' }, 403);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (limited(ip)) return json({ success: false, message: 'Too many requests. Please try again later.' }, 429, origin);

  try {
    if (body.type === 'new_product') {
      // Admin only: verify the caller's session and the admin allow-list
      const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      const { data: { user } } = await db.auth.getUser(jwt);
      const { data: admin } = user?.email
        ? await db.from('admins').select('email').eq('email', user.email).maybeSingle()
        : { data: null };
      if (!admin) return json({ success: false, message: 'Admin sign-in required' }, 403, origin);
      const result = await announceProduct(Number(body.productId), origin);
      return json({ success: true, ...result }, 200, origin);
    }

    if (body.type === 'order') {
      const o = await loadOrder(clean(body.orderId, 40));
      if (!o) return json({ success: false, message: 'Order not found' }, 404, origin);
      if (o.receiptat) return json({ success: true, message: 'Already sent' }, 200, origin);
      if (Date.now() - new Date(o.date).getTime() > 3600000) return json({ success: false, message: 'Order too old' }, 400, origin);
      await sendReceipt(o);
      await db.from('orders').update({ receiptat: new Date().toISOString() }).eq('id', o.id);
      return json({ success: true }, 200, origin);
    }

    if (body.type === 'btc_paid') {
      const o = await loadOrder(clean(body.orderId, 40));
      const txid = clean(body.txid, 64).toLowerCase();
      if (!o || o.paymentmethod !== 'bitcoin' || !/^[0-9a-f]{64}$/.test(txid)) {
        return json({ success: false, message: 'Invalid request' }, 400, origin);
      }
      const tx = await explorer<ExplorerTx>(`/tx/${txid}`);
      if (!tx) return json({ success: false, message: 'Could not verify transaction' }, 502, origin);
      const result = await applyPayment(o, tx);
      return json({ success: result === 'ok', message: result }, result === 'ok' ? 200 : 400, origin);
    }

    if (body.type === 'contact') {
      const name = clean(body.name, 80);
      const email = clean(body.email, 200);
      const orderId = clean(body.orderId, 40);
      const topic = clean(body.subject, 40);
      const message = String(body.message ?? '').trim().slice(0, 5000);
      if (!name || !message || !validEmail(email)) {
        return json({ success: false, message: 'Please fill in all fields' }, 400, origin);
      }
      // At most 3 messages per sender address per hour
      const { count } = await db.from('contact_messages').select('id', { count: 'exact', head: true })
        .eq('email', email).gte('created_at', new Date(Date.now() - 3600000).toISOString());
      if ((count ?? 0) >= 3) return json({ success: false, message: 'You have sent several messages recently — we will reply soon.' }, 429, origin);

      await db.from('contact_messages').insert([{ name, email, order_id: orderId || null, subject: topic, message }]);

      const ticket = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">`
        + row('Name', esc(name)) + row('Email', esc(email))
        + row('Order ID', esc(orderId || 'N/A')) + row('Topic', esc(topic))
        + `</table><p style="margin:16px 0 4px;font-weight:bold">Message</p><div style="padding:12px;background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;font-size:14px">${esc(message).replace(/\n/g, '<br>')}</div>`;
      await send(STORE_EMAIL, `Support request: ${topic} — ${name}`, layout('New support message', ticket), email);
      // Confirmation to the sender (no copy of free text, so this can't be used to relay spam)
      await send(email, `We received your message — ${STORE_NAME}`,
        layout(`Thanks for contacting us, ${name}!`,
          `<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">We have received your message${orderId ? ` about order <strong>${esc(orderId)}</strong>` : ''} and our support team will reply to this email address shortly.</p><p style="font-size:13px;color:#71717a">Need a faster answer? Message us on WhatsApp: ${WHATSAPP}</p>`));
      return json({ success: true }, 200, origin);
    }

    return json({ success: false, message: 'Unknown request type' }, 400, origin);
  } catch (err) {
    console.error(err);
    return json({ success: false, message: 'Email could not be sent' }, 500, origin);
  }
});

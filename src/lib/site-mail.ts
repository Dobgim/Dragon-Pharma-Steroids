// Sends site emails through the Supabase Edge Function "send-mail"
// (supabase/functions/send-mail). It works on any host (Vercel, Hostinger…)
// and every email goes out FROM info@pepticorepharmalabs.com via SMTP.

import { SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase-client';

export const SITE_EMAIL = 'info@pepticorepharmalabs.com';
export const SITE_NAME = 'PeptiCore Pharma Labs';
export const SITE_DOMAIN = 'pepticorepharmalabs.com';
export { BTC_ADDRESS } from './btc';

export type SiteMailPayload =
  | { type: 'order'; orderId: string }
  | { type: 'contact'; name: string; email: string; orderId?: string; subject: string; message: string }
  | { type: 'btc_paid'; orderId: string; txid: string };

export async function sendSiteMail(payload: SiteMailPayload): Promise<boolean> {
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/send-mail`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    return res.ok && !!data?.success;
  } catch {
    return false;
  }
}

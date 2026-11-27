// Sends site emails through public/send-mail.php (runs on the Hostinger server).
// Every email goes out from SITE_EMAIL: receipts/confirmations to the customer
// and notifications to the store.

export const SITE_EMAIL = 'info@pepticorepharmalabs.com';
export const SITE_NAME = 'PeptiCore Pharma Labs';
export const SITE_DOMAIN = 'pepticorepharmalabs.com';
export { BTC_ADDRESS } from './btc';

export async function sendSiteMail(payload: Record<string, unknown>): Promise<boolean> {
  try {
    const res = await fetch('/send-mail.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return !!data?.success;
  } catch {
    return false;
  }
}

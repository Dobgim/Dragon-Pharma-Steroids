// Automatic Bitcoin payments.
//
// Every order shares one wallet address, so each order gets its own exact
// amount (in satoshis). We watch the address on the public blockchain
// (mempool.space, with blockstream.info as a fallback) and match incoming
// transactions to orders by that exact amount.

export const BTC_ADDRESS = 'bc1q2sc36nxvstddk3c2kpnh7hn3fxfuy0fu3dv2q5';

const EXPLORERS = ['https://mempool.space/api', 'https://blockstream.info/api'];

interface ExplorerTx {
  txid: string;
  vout: { scriptpubkey_address?: string; value: number }[];
  status?: { confirmed?: boolean; block_time?: number };
}

export interface BtcPayment {
  txid: string;
  sats: number;
  confirmed: boolean;
  time: number | null; // unix seconds (block time) — null while unconfirmed
}

export async function fetchBtcPrice(): Promise<number | null> {
  try {
    const res = await fetch('https://api.coinbase.com/v2/prices/BTC-USD/spot');
    const price = parseFloat((await res.json())?.data?.amount);
    if (price > 0) return price;
  } catch { /* try next */ }
  try {
    const res = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd');
    const price = Number((await res.json())?.bitcoin?.usd);
    if (price > 0) return price;
  } catch { /* give up */ }
  return null;
}

/** Small per-order offset (1–199 sats) so two orders never share an amount. */
function orderOffset(orderId: string): number {
  let h = 0;
  for (let i = 0; i < orderId.length; i++) h = (h * 31 + orderId.charCodeAt(i)) >>> 0;
  return (h % 199) + 1;
}

export function usdToOrderSats(usd: number, price: number, orderId: string): number {
  return Math.ceil((usd / price) * 1e8) + orderOffset(orderId);
}

export const satsToBtc = (sats: number) => (sats / 1e8).toFixed(8);

export function bip21Uri(sats: number, label: string): string {
  return `bitcoin:${BTC_ADDRESS}?amount=${satsToBtc(sats)}&label=${encodeURIComponent(label)}`;
}

/** Incoming payments to the store address (latest ~50, including unconfirmed). */
export async function fetchIncomingPayments(): Promise<BtcPayment[]> {
  for (const base of EXPLORERS) {
    try {
      const res = await fetch(`${base}/address/${BTC_ADDRESS}/txs`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const txs: ExplorerTx[] = await res.json();
      return txs.map(tx => ({
        txid: tx.txid,
        sats: tx.vout
          .filter(o => o.scriptpubkey_address === BTC_ADDRESS)
          .reduce((s, o) => s + o.value, 0),
        confirmed: !!tx.status?.confirmed,
        time: tx.status?.block_time ?? null,
      })).filter(p => p.sats > 0);
    } catch { /* try next explorer */ }
  }
  return [];
}

/**
 * Find the payment for an order: exact amount (or a small overpayment, max
 * +1%), made after the order was placed, and not already used by another order.
 */
export function matchPayment(
  payments: BtcPayment[],
  expectedSats: number,
  orderDate: string,
  usedTxids: Set<string> = new Set(),
): BtcPayment | null {
  const since = new Date(orderDate).getTime() / 1000 - 600;
  const ok = (p: BtcPayment) => !usedTxids.has(p.txid) && (p.time === null || p.time >= since);
  return (
    payments.find(p => ok(p) && p.sats === expectedSats) ||
    payments.find(p => ok(p) && p.sats > expectedSats && p.sats <= expectedSats * 1.01) ||
    null
  );
}

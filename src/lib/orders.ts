// The orders table uses lowercase column names (paymentmethod, shippingfee…),
// while the app uses camelCase. Always convert through these helpers —
// inserting camelCase keys directly makes Supabase reject the row.

export type OrderStatus = 'pending' | 'paid' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export interface OrderItem { id: number; name: string; image: string; warehouse: string; qty: number; price: number; }

export interface Order {
  id: string;
  date: string;
  status: OrderStatus;
  customer: { firstName: string; lastName: string; email: string; phone: string; address: string; city: string; state: string; zip: string; country: string; };
  items: OrderItem[];
  paymentMethod: string;
  shippingSpeed: string;
  subtotal: number;
  promoCode: string | null;
  promoDiscount: number;
  cryptoDiscount: number;
  shippingFee: number;
  total: number;
  btcAmount?: number | null;  // exact BTC amount expected for this order
  btcTxid?: string | null;    // matched blockchain transaction
  paidAt?: string | null;
}

export function orderToDb(o: Order): Record<string, unknown> {
  return {
    id: o.id,
    date: o.date,
    status: o.status,
    customer: o.customer,
    items: o.items,
    paymentmethod: o.paymentMethod,
    shippingspeed: o.shippingSpeed,
    subtotal: o.subtotal,
    promocode: o.promoCode,
    promodiscount: o.promoDiscount,
    cryptodiscount: o.cryptoDiscount,
    shippingfee: o.shippingFee,
    total: o.total,
    btcamount: o.btcAmount ?? null,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- DB rows are untyped
export function orderFromDb(r: Record<string, any>): Order {
  return {
    id: r.id,
    date: r.date,
    status: r.status,
    customer: r.customer,
    items: r.items || [],
    paymentMethod: r.paymentmethod ?? r.paymentMethod,
    shippingSpeed: r.shippingspeed ?? r.shippingSpeed,
    subtotal: Number(r.subtotal),
    promoCode: r.promocode ?? r.promoCode ?? null,
    promoDiscount: Number(r.promodiscount ?? r.promoDiscount ?? 0),
    cryptoDiscount: Number(r.cryptodiscount ?? r.cryptoDiscount ?? 0),
    shippingFee: Number(r.shippingfee ?? r.shippingFee ?? 0),
    total: Number(r.total),
    btcAmount: r.btcamount != null ? Number(r.btcamount) : (r.btcAmount ?? null),
    btcTxid: r.btctxid ?? r.btcTxid ?? null,
    paidAt: r.paidat ?? r.paidAt ?? null,
  };
}

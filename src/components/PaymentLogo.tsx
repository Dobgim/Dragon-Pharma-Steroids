// Real brand logos for each payment method (SVGs live in public/payments/).

export type PaymentMethodId = 'bitcoin' | 'applepay' | 'card' | 'zelle' | 'chime' | 'cashapp';

const PAYMENT_LABELS: Record<string, string> = {
  bitcoin: 'Bitcoin',
  applepay: 'Apple Pay',
  card: 'Credit Card',
  zelle: 'Zelle',
  chime: 'Chime',
  cashapp: 'Cash App',
  // Legacy methods — kept only so old orders still display a name.
  bank: 'Bank Transfer',
  paypal: 'PayPal',
};

const LOGOS: Record<string, string[]> = {
  bitcoin: ['/payments/bitcoin.svg'],
  applepay: ['/payments/applepay.svg'],
  card: ['/payments/visa.svg', '/payments/mastercard.svg'],
  zelle: ['/payments/zelle.svg'],
  chime: ['/payments/chime.svg'],
  cashapp: ['/payments/cashapp.svg'],
};

interface Props {
  method: string;
  /** Logo height in px */
  size?: number;
  className?: string;
}

export default function PaymentLogo({ method, size = 22, className = '' }: Props) {
  const srcs = LOGOS[method];
  if (!srcs) return null;
  return (
    <span className={`inline-flex items-center gap-1 shrink-0 ${className}`}>
      {srcs.map(src => (
        <img
          key={src}
          src={src}
          alt={PAYMENT_LABELS[method] || method}
          style={{ height: size, width: 'auto', maxWidth: size * 3 }}
          loading="lazy"
        />
      ))}
    </span>
  );
}

/** Logo + name, inline — used in summaries and the admin orders table. */
export function PaymentBadge({ method, size = 16 }: { method: string; size?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      <PaymentLogo method={method} size={size} />
      <span>{PAYMENT_LABELS[method] || method}</span>
    </span>
  );
}

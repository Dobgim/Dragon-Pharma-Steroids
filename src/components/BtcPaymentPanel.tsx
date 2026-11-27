import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, CheckCircle, Loader2, Clock } from 'lucide-react';
import { BTC_ADDRESS, bip21Uri, satsToBtc, fetchIncomingPayments, matchPayment, type BtcPayment } from '../lib/btc';
import { sendSiteMail, SITE_NAME } from '../lib/site-mail';
import PaymentLogo from './PaymentLogo';

interface Props {
  orderId: string;
  orderDate: string;
  sats: number;
  usdTotal: number;
  customerEmail: string;
  customerName: string;
}

type Status = 'waiting' | 'detected' | 'confirmed';

export default function BtcPaymentPanel({ orderId, orderDate, sats, usdTotal, customerEmail, customerName }: Props) {
  const [qr, setQr] = useState('');
  const [status, setStatus] = useState<Status>('waiting');
  const [payment, setPayment] = useState<BtcPayment | null>(null);
  const [copied, setCopied] = useState<'addr' | 'amt' | null>(null);
  const notified = useRef(false);

  const btc = satsToBtc(sats);

  useEffect(() => {
    QRCode.toDataURL(bip21Uri(sats, `${SITE_NAME} ${orderId}`), { margin: 1, width: 360, errorCorrectionLevel: 'M' })
      .then(setQr)
      .catch(() => setQr(''));
  }, [sats, orderId]);

  // Watch the blockchain until the payment is confirmed
  useEffect(() => {
    if (status === 'confirmed') return;
    let cancelled = false;

    const check = async () => {
      const found = matchPayment(await fetchIncomingPayments(), sats, orderDate);
      if (cancelled || !found) return;
      setPayment(found);
      setStatus(found.confirmed ? 'confirmed' : 'detected');
      if (!notified.current) {
        notified.current = true;
        // Server re-checks the transaction on the blockchain before emailing.
        sendSiteMail({
          type: 'btc_paid',
          orderId,
          txid: found.txid,
          sats,
          usdTotal,
          email: customerEmail,
          name: customerName,
        });
      }
    };

    check();
    const t = setInterval(check, 20000);
    return () => { cancelled = true; clearInterval(t); };
  }, [status, sats, orderDate, orderId, usdTotal, customerEmail, customerName]);

  const copy = async (text: string, which: 'addr' | 'amt') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch { /* text is selectable anyway */ }
  };

  return (
    <div className="border border-amber-200 bg-amber-50/40 rounded-2xl p-5 space-y-4 text-left">
      <div className="flex items-center gap-2">
        <PaymentLogo method="bitcoin" size={26} />
        <h3 className="font-black text-sm text-brand-text">Complete your Bitcoin payment</h3>
      </div>

      {/* Live status */}
      {status === 'waiting' && (
        <div className="flex items-center gap-2 text-xs font-bold text-amber-800 bg-amber-100 rounded-xl px-3 py-2">
          <Loader2 size={14} className="animate-spin shrink-0" />
          Waiting for your payment… this page updates automatically.
        </div>
      )}
      {status === 'detected' && (
        <div className="flex items-center gap-2 text-xs font-bold text-blue-800 bg-blue-100 rounded-xl px-3 py-2">
          <Clock size={14} className="shrink-0" />
          Payment detected! Waiting for blockchain confirmation (usually 10–30 minutes). You can close this page.
        </div>
      )}
      {status === 'confirmed' && (
        <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-xl px-3 py-2">
          <CheckCircle size={14} className="shrink-0" />
          Payment confirmed! Your order is being prepared for shipping.
        </div>
      )}

      {status === 'waiting' && (
        <div className="flex flex-col sm:flex-row gap-4 items-center bg-white border border-brand-border rounded-xl p-4">
          <div className="w-40 h-40 shrink-0 rounded-lg border border-brand-border bg-white flex items-center justify-center">
            {qr ? <img src={qr} alt="Bitcoin payment QR code" className="w-full h-full rounded-lg" /> : <Loader2 className="animate-spin text-brand-muted" />}
          </div>
          <div className="flex-1 w-full space-y-3 text-xs">
            <div>
              <span className="font-bold text-brand-muted block uppercase text-[9px] tracking-wide">Send exactly</span>
              <div className="flex gap-2 mt-1">
                <code className="flex-1 bg-brand-soft px-2 py-1.5 rounded-lg font-mono text-sm font-black text-amber-700 border border-brand-border select-all">
                  {btc} BTC
                </code>
                <button type="button" onClick={() => copy(btc, 'amt')} className="px-2.5 rounded-lg border border-brand-border bg-white hover:border-amber-400 text-[10px] font-bold flex items-center gap-1 cursor-pointer">
                  <Copy size={12} /> {copied === 'amt' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <span className="text-[10px] text-brand-muted">≈ ${usdTotal.toFixed(2)} USD — send this exact amount so we can match it to order {orderId}.</span>
            </div>
            <div>
              <span className="font-bold text-brand-muted block uppercase text-[9px] tracking-wide">To this address</span>
              <div className="flex gap-2 mt-1">
                <code className="flex-1 bg-brand-soft px-2 py-1.5 rounded-lg font-mono text-[11px] border border-brand-border break-all select-all">
                  {BTC_ADDRESS}
                </code>
                <button type="button" onClick={() => copy(BTC_ADDRESS, 'addr')} className="px-2.5 rounded-lg border border-brand-border bg-white hover:border-amber-400 text-[10px] font-bold flex items-center gap-1 cursor-pointer">
                  <Copy size={12} /> {copied === 'addr' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
            <p className="text-[10px] text-brand-muted">Scan the QR code with any Bitcoin wallet — the address and amount fill in automatically.</p>
          </div>
        </div>
      )}

      {payment && (
        <p className="text-[10px] text-brand-muted break-all">
          Transaction:{' '}
          <a href={`https://mempool.space/tx/${payment.txid}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-primary-500">
            {payment.txid}
          </a>
        </p>
      )}
    </div>
  );
}

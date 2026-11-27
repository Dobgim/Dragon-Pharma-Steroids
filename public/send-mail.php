<?php
/**
 * PeptiCore Pharma Labs — site mailer (runs on Hostinger, PHP mail()).
 * Every email is sent FROM info@pepticorepharmalabs.com.
 *
 *  type=order    -> receipt to the customer + copy of the order to the store
 *  type=contact  -> confirmation to the customer + support ticket to the store
 *  type=btc_paid -> "payment received" to the customer + store, only after the
 *                   transaction is verified on the Bitcoin blockchain
 *
 * Requires the mailbox info@pepticorepharmalabs.com to exist in Hostinger hPanel
 * (Emails -> Email Accounts) so outgoing mail is authorised for the domain.
 */

const STORE_EMAIL = 'info@pepticorepharmalabs.com';
const STORE_NAME  = 'PeptiCore Pharma Labs';
const SITE_URL    = 'https://pepticorepharmalabs.com';
const BTC_ADDRESS = 'bc1q2sc36nxvstddk3c2kpnh7hn3fxfuy0fu3dv2q5';
const WHATSAPP    = '+44 7348 150471';
const RATE_LIMIT  = 10;    // max requests ...
const RATE_WINDOW = 600;   // ... per 10 minutes per IP

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

function respond($ok, $code = 200, $msg = '') {
    http_response_code($code);
    echo json_encode(['success' => $ok, 'message' => $msg]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') respond(false, 405, 'Method not allowed');

// Only accept requests coming from this website
$host = strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''));
$origin = $_SERVER['HTTP_ORIGIN'] ?? ($_SERVER['HTTP_REFERER'] ?? '');
$originHost = strtolower(parse_url($origin, PHP_URL_HOST) ?? '');
$strip = function ($h) { return preg_replace('/^www\./', '', $h); };
if ($originHost === '' || $strip($originHost) !== $strip($host)) respond(false, 403, 'Forbidden');

// Simple per-IP rate limit
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$rlFile = sys_get_temp_dir() . '/pc_mail_' . md5($ip) . '.json';
$now = time();
$hits = [];
if (is_file($rlFile)) {
    $hits = json_decode((string)@file_get_contents($rlFile), true) ?: [];
    $hits = array_values(array_filter($hits, function ($t) use ($now) { return $t > $now - RATE_WINDOW; }));
}
if (count($hits) >= RATE_LIMIT) respond(false, 429, 'Too many requests. Please try again later.');
$hits[] = $now;
@file_put_contents($rlFile, json_encode($hits), LOCK_EX);

// Parse input
$raw = file_get_contents('php://input', false, null, 0, 65536);
$data = json_decode($raw, true);
if (!is_array($data)) respond(false, 400, 'Invalid request');

// ── helpers ────────────────────────────────────────────────────────────────
function h($v) { return htmlspecialchars((string)$v, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function clean($v, $max = 300) { return mb_substr(trim(str_replace(["\r", "\n"], ' ', (string)$v)), 0, $max); }
function money($v) { return '$' . number_format((float)$v, 2); }
function valid_email($e) { return (bool)filter_var($e, FILTER_VALIDATE_EMAIL) && !preg_match('/[\r\n]/', $e); }

function send_mail($to, $subject, $html, $replyTo = STORE_EMAIL) {
    $boundary = 'pc_' . bin2hex(random_bytes(8));
    $text = trim(html_entity_decode(strip_tags(preg_replace('/<(br|\/p|\/tr|\/h\d|\/div)>/i', "\n", $html)), ENT_QUOTES, 'UTF-8'));
    $headers = [
        'MIME-Version: 1.0',
        'From: ' . STORE_NAME . ' <' . STORE_EMAIL . '>',
        'Reply-To: ' . $replyTo,
        'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
        'X-Mailer: PeptiCorePharmaLabs',
    ];
    $body = "--$boundary\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
          . chunk_split(base64_encode($text))
          . "--$boundary\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
          . chunk_split(base64_encode($html))
          . "--$boundary--";
    $encSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    return @mail($to, $encSubject, $body, implode("\r\n", $headers), '-f' . STORE_EMAIL);
}

function layout($title, $inner) {
    return '<!doctype html><html><body style="margin:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 0"><tr><td align="center">'
        . '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">'
        . '<tr><td style="background:#7f1d1d;background:linear-gradient(135deg,#b54444,#6e2828);padding:18px 24px">'
        . '<table role="presentation" cellpadding="0" cellspacing="0"><tr>'
        . '<td style="padding-right:12px"><img src="' . SITE_URL . '/logo-email.png" width="40" height="40" alt="" style="display:block;border:0"></td>'
        . '<td style="color:#ffffff;font-size:19px;font-weight:bold;letter-spacing:.3px">' . h(STORE_NAME) . '</td>'
        . '</tr></table></td></tr>'
        . '<tr><td style="padding:24px"><h2 style="margin:0 0 16px;font-size:18px">' . h($title) . '</h2>' . $inner . '</td></tr>'
        . '<tr><td style="padding:16px 24px;background:#fafafa;color:#71717a;font-size:12px;line-height:1.6">'
        . h(STORE_NAME) . ' &middot; <a href="' . SITE_URL . '" style="color:#b54444">pepticorepharmalabs.com</a><br>'
        . '<a href="mailto:' . STORE_EMAIL . '" style="color:#b54444">' . STORE_EMAIL . '</a> &middot; WhatsApp ' . WHATSAPP
        . '</td></tr></table></td></tr></table></body></html>';
}

function row($label, $value, $bold = false) {
    $w = $bold ? 'font-weight:bold;font-size:15px' : '';
    return '<tr><td style="padding:4px 0;color:#52525b;' . $w . '">' . h($label) . '</td><td align="right" style="padding:4px 0;' . $w . '">' . $value . '</td></tr>';
}

function http_json($url) {
    $ctx = stream_context_create(['http' => ['timeout' => 8, 'header' => "User-Agent: PeptiCoreMailer/1.0\r\n"]]);
    $body = @file_get_contents($url, false, $ctx);
    if ($body === false && function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8, CURLOPT_USERAGENT => 'PeptiCoreMailer/1.0']);
        $body = curl_exec($ch);
        curl_close($ch);
    }
    return $body ? json_decode($body, true) : null;
}

// ── ORDER ──────────────────────────────────────────────────────────────────
if (($data['type'] ?? '') === 'order') {
    $o = $data['order'] ?? null;
    if (!is_array($o)) respond(false, 400, 'Invalid order');
    $orderId = clean($o['id'] ?? '', 40);
    if (!preg_match('/^DP-[A-Z0-9]+$/', $orderId)) respond(false, 400, 'Invalid order id');

    $c = is_array($o['customer'] ?? null) ? $o['customer'] : [];
    $email = clean($c['email'] ?? '', 200);
    if (!valid_email($email)) respond(false, 400, 'Invalid email');
    $name = clean(($c['firstName'] ?? '') . ' ' . ($c['lastName'] ?? ''), 120);
    $addr = clean(implode(', ', array_filter([$c['address'] ?? '', $c['city'] ?? '', trim(($c['state'] ?? '') . ' ' . ($c['zip'] ?? '')), $c['country'] ?? ''])), 400);
    $phone = clean($c['phone'] ?? '', 40);
    $payment = clean($data['paymentLabel'] ?? ($o['paymentMethod'] ?? ''), 60);
    $isBtc = ($o['paymentMethod'] ?? '') === 'bitcoin';
    $btcAmt = clean($data['btcAmount'] ?? '', 30);
    $speed = ($o['shippingSpeed'] ?? '') === 'express' ? 'Express (2–5 business days)' : 'Standard (10–21 business days)';

    $items = is_array($o['items'] ?? null) ? array_slice($o['items'], 0, 50) : [];
    $itemRows = '';
    foreach ($items as $it) {
        $qty = max(1, (int)($it['qty'] ?? 1));
        $price = (float)($it['price'] ?? 0);
        $hub = ($it['warehouse'] ?? '') === 'usa' ? 'US Hub' : 'International Hub';
        $itemRows .= '<tr><td style="padding:8px 0;border-bottom:1px solid #e4e4e7">' . h(clean($it['name'] ?? '', 120))
            . '<br><span style="color:#71717a;font-size:12px">Qty ' . $qty . ' &middot; ' . h($hub) . ' &middot; ' . money($price) . ' each</span></td>'
            . '<td align="right" style="padding:8px 0;border-bottom:1px solid #e4e4e7">' . money($price * $qty) . '</td></tr>';
    }

    $totals = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:14px">'
        . row('Subtotal', money($o['subtotal'] ?? 0))
        . ((float)($o['promoDiscount'] ?? 0) > 0 ? row('Promo discount', '-' . money($o['promoDiscount'])) : '')
        . ((float)($o['cryptoDiscount'] ?? 0) > 0 ? row('Bitcoin discount (20%)', '-' . money($o['cryptoDiscount'])) : '')
        . row('Shipping', (float)($o['shippingFee'] ?? 0) == 0 ? 'FREE' : money($o['shippingFee']))
        . row('Total', money($o['total'] ?? 0), true)
        . ($isBtc && $btcAmt ? row('Amount in BTC', h($btcAmt) . ' BTC', true) : '')
        . '</table>';

    $details = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">'
        . row('Order number', '<strong>' . h($orderId) . '</strong>')
        . row('Date', h(gmdate('M j, Y H:i') . ' UTC'))
        . row('Payment method', h($payment))
        . row('Shipping', h($speed))
        . '</table>'
        . '<p style="margin:16px 0 4px;font-weight:bold">Ship to</p><p style="margin:0;color:#3f3f46;font-size:14px">' . h($name) . '<br>' . h($addr) . ($phone ? '<br>' . h($phone) : '') . '</p>'
        . '<p style="margin:16px 0 4px;font-weight:bold">Items</p><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">' . $itemRows . '</table>'
        . $totals;

    if ($isBtc) {
        $pay = '<div style="margin-top:20px;padding:16px;border:1px solid #fcd34d;background:#fffbeb;border-radius:8px;font-size:14px">'
            . '<strong>How to pay:</strong> send exactly ' . ($btcAmt ? '<strong>' . h($btcAmt) . ' BTC</strong>' : '<strong>' . money($o['total'] ?? 0) . '</strong> in BTC')
            . ' to this Bitcoin address:<br><code style="display:block;margin:8px 0;padding:8px;background:#ffffff;border:1px solid #e4e4e7;border-radius:6px;word-break:break-all">' . BTC_ADDRESS . '</code>'
            . '<span style="color:#71717a;font-size:12px">Your payment is detected automatically and you will receive a confirmation email.</span></div>';
    } else {
        $pay = '<div style="margin-top:20px;padding:16px;border:1px solid #bfdbfe;background:#eff6ff;border-radius:8px;font-size:14px">'
            . '<strong>Next step:</strong> we will email you the ' . h($payment) . ' payment details shortly. Once your payment is received, your order ships.</div>';
    }

    $customerHtml = layout('Thank you for your order, ' . clean($c['firstName'] ?? '', 60) . '!',
        '<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">We have received your order. Here is your order receipt — please keep it for your records.</p>' . $details . $pay
        . '<p style="font-size:13px;color:#71717a;margin-top:20px">Questions? Just reply to this email or message us on WhatsApp.</p>');
    $storeHtml = layout('New order ' . $orderId . ($isBtc ? ' (Bitcoin)' : ' — send ' . $payment . ' payment details'),
        '<p style="font-size:14px;margin:0 0 12px"><strong>Customer:</strong> ' . h($name) . ' &lt;' . h($email) . '&gt;' . ($phone ? ' &middot; ' . h($phone) : '') . '</p>'
        . $details . $pay);

    $custOk  = send_mail($email, 'Your order receipt ' . $orderId . ' — ' . STORE_NAME, $customerHtml);
    $storeOk = send_mail(STORE_EMAIL, 'New Order ' . $orderId . ' — ' . $payment, $storeHtml, $email);
    respond($storeOk || $custOk, ($storeOk || $custOk) ? 200 : 500);
}

// ── BITCOIN PAYMENT RECEIVED (verified on-chain) ───────────────────────────
if (($data['type'] ?? '') === 'btc_paid') {
    $orderId = clean($data['orderId'] ?? '', 40);
    $txid = strtolower(clean($data['txid'] ?? '', 64));
    $sats = (int)($data['sats'] ?? 0);
    $email = clean($data['email'] ?? '', 200);
    $name = clean($data['name'] ?? '', 120);
    if (!preg_match('/^DP-([A-Z0-9]+)$/', $orderId, $m) || !preg_match('/^[0-9a-f]{64}$/', $txid) || $sats <= 0 || !valid_email($email)) {
        respond(false, 400, 'Invalid request');
    }
    $orderTime = (int)(base_convert(strtolower($m[1]), 36, 10) / 1000);

    // One transaction can only ever confirm one order
    $usedFile = sys_get_temp_dir() . '/pc_btc_used.json';
    $used = is_file($usedFile) ? (json_decode((string)@file_get_contents($usedFile), true) ?: []) : [];
    if (isset($used[$txid])) respond($used[$txid] === $orderId, 200, 'Already processed');

    // Verify the transaction on the blockchain
    $tx = http_json('https://mempool.space/api/tx/' . $txid) ?: http_json('https://blockstream.info/api/tx/' . $txid);
    if (!is_array($tx)) respond(false, 502, 'Could not verify transaction');
    $received = 0;
    foreach (($tx['vout'] ?? []) as $out) {
        if (($out['scriptpubkey_address'] ?? '') === BTC_ADDRESS) $received += (int)($out['value'] ?? 0);
    }
    $blockTime = $tx['status']['block_time'] ?? null;
    if ($received < $sats || ($blockTime !== null && $blockTime < $orderTime - 600)) respond(false, 400, 'Payment does not match this order');

    $used[$txid] = $orderId;
    @file_put_contents($usedFile, json_encode($used), LOCK_EX);

    $btc = number_format($received / 1e8, 8, '.', '');
    $state = !empty($tx['status']['confirmed']) ? 'confirmed on the blockchain' : 'received and is awaiting blockchain confirmation';
    $info = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">'
        . row('Order number', '<strong>' . h($orderId) . '</strong>')
        . row('Amount received', h($btc) . ' BTC')
        . row('Transaction', '<a href="https://mempool.space/tx/' . $txid . '" style="color:#b54444">View on blockchain</a>')
        . '</table>';

    $custOk = send_mail($email, 'Payment received for order ' . $orderId . ' — ' . STORE_NAME,
        layout('Payment received — thank you!', '<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">Your Bitcoin payment has been ' . $state . '. We are now preparing your order for shipping and will email you tracking details.</p>' . $info));
    $storeOk = send_mail(STORE_EMAIL, 'BTC payment received — order ' . $orderId,
        layout('Bitcoin payment received', '<p style="font-size:14px;margin:0 0 12px"><strong>Customer:</strong> ' . h($name) . ' &lt;' . h($email) . '&gt; — payment ' . $state . '. Check the order total in the admin dashboard before shipping.</p>' . $info), $email);
    respond($custOk || $storeOk);
}

// ── CONTACT / SUPPORT ──────────────────────────────────────────────────────
if (($data['type'] ?? '') === 'contact') {
    $name = clean($data['name'] ?? '', 120);
    $email = clean($data['email'] ?? '', 200);
    $orderId = clean($data['orderId'] ?? '', 40);
    $topic = clean($data['subject'] ?? '', 60);
    $message = mb_substr(trim((string)($data['message'] ?? '')), 0, 5000);
    if ($name === '' || $message === '' || !valid_email($email)) respond(false, 400, 'Please fill in all fields');

    $ticket = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px">'
        . row('Name', h($name)) . row('Email', h($email))
        . row('Order ID', h($orderId !== '' ? $orderId : 'N/A')) . row('Topic', h($topic))
        . '</table><p style="margin:16px 0 4px;font-weight:bold">Message</p>'
        . '<div style="padding:12px;background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;font-size:14px">' . nl2br(h($message)) . '</div>';

    $storeOk = send_mail(STORE_EMAIL, 'Support request: ' . $topic . ' — ' . $name, layout('New support message', $ticket), $email);
    $custOk  = send_mail($email, 'We received your message — ' . STORE_NAME,
        layout('Thanks for contacting us, ' . $name . '!',
            '<p style="font-size:14px;color:#3f3f46;margin:0 0 16px">We have received your message and our support team will reply to this email address shortly. Here is a copy of what you sent:</p>' . $ticket));
    respond($storeOk, $storeOk ? 200 : 500);
}

respond(false, 400, 'Unknown request type');

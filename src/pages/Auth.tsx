import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Lock, Mail, User, ShieldCheck, CheckCircle2, AlertCircle, ArrowLeft, Loader2 } from 'lucide-react';
import ScrollReveal from '../components/ScrollReveal';
import { supabase } from '../lib/supabase-client';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

const MIN_PASSWORD = 6;

/** Turn Supabase auth errors into plain-English messages. */
function friendlyError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Incorrect email or password. Please try again.';
  if (m.includes('email not confirmed')) return 'Please confirm your email address first — check your inbox for the confirmation link.';
  if (m.includes('already registered') || m.includes('already been registered')) return 'An account with this email already exists. Please sign in instead.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (m.includes('password should be at least') || m.includes('weak password')) return `Please choose a stronger password (at least ${MIN_PASSWORD} characters).`;
  if (m.includes('same as the old') || m.includes('different from the old')) return 'Your new password must be different from your old one.';
  if (m.includes('invalid email') || m.includes('unable to validate email')) return 'Please enter a valid email address.';
  if (m.includes('network') || m.includes('failed to fetch')) return 'Connection problem. Please check your internet and try again.';
  return message;
}

const redirectBase = () => window.location.origin;

export default function Auth() {
  const location = useLocation();
  const navigate = useNavigate();

  const modeFromPath = (): Mode =>
    location.pathname === '/join' ? 'register' : location.pathname === '/reset-password' ? 'reset' : 'login';

  const [mode, setMode] = useState<Mode>(modeFromPath());
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendEmail, setResendEmail] = useState<string | null>(null); // offer "resend confirmation"
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [recoveryReady, setRecoveryReady] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync the form with the URL
    setMode(modeFromPath());
    setSuccessMsg('');
    setErrorMsg('');
    setResendEmail(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Returning from the confirmation email (?confirmed=1) or a password-reset link
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setMode('reset');
        setRecoveryReady(true);
      } else if (event === 'SIGNED_IN' && session && new URLSearchParams(location.search).get('confirmed')) {
        setSuccessMsg('Your email is confirmed and you are signed in. Redirecting to the shop…');
        setTimeout(() => navigate('/'), 1800);
      }
    });
    if (location.pathname === '/reset-password') {
      supabase.auth.getSession().then(({ data: { session } }) => { if (session) setRecoveryReady(true); });
    }
    return () => subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const switchMode = (m: Mode) => {
    setMode(m);
    setSuccessMsg('');
    setErrorMsg('');
    setResendEmail(null);
    setResendState('idle');
    if (m === 'login') navigate('/login', { replace: true });
    if (m === 'register') navigate('/join', { replace: true });
  };

  const resendConfirmation = async () => {
    if (!resendEmail) return;
    setResendState('sending');
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: resendEmail,
      options: { emailRedirectTo: `${redirectBase()}/login?confirmed=1` },
    });
    if (error) {
      setResendState('idle');
      setErrorMsg(friendlyError(error.message));
    } else {
      setResendState('sent');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    setResendEmail(null);
    setResendState('idle');
    const cleanEmail = email.trim().toLowerCase();

    if ((mode === 'register' || mode === 'reset') && password.length < MIN_PASSWORD) {
      setErrorMsg(`Password must be at least ${MIN_PASSWORD} characters.`);
      return;
    }
    if ((mode === 'register' || mode === 'reset') && password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) {
          setErrorMsg(friendlyError(error.message));
          if (error.message.toLowerCase().includes('email not confirmed')) setResendEmail(cleanEmail);
        } else {
          setSuccessMsg('Signed in successfully! Redirecting to the shop…');
          setTimeout(() => navigate('/'), 1200);
        }
      }

      if (mode === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: { name: name.trim() },
            emailRedirectTo: `${redirectBase()}/login?confirmed=1`,
          },
        });
        if (error) {
          setErrorMsg(friendlyError(error.message));
        } else if (data.user && (data.user.identities?.length ?? 0) === 0) {
          // Supabase hides existing accounts by returning a user without identities
          setErrorMsg('An account with this email already exists. Please sign in, or use "Forgot password?" to reset it.');
        } else if (data.session) {
          setSuccessMsg('Account created and signed in! Redirecting to the shop…');
          setTimeout(() => navigate('/'), 1500);
        } else {
          setSuccessMsg(`Account created! We sent a confirmation link to ${cleanEmail}. Click it to activate your account, then sign in. (Check your spam folder if you don't see it.)`);
          setResendEmail(cleanEmail);
          setName(''); setPassword(''); setConfirmPassword('');
        }
      }

      if (mode === 'forgot') {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${redirectBase()}/reset-password`,
        });
        if (error) setErrorMsg(friendlyError(error.message));
        else setSuccessMsg(`If an account exists for ${cleanEmail}, we've emailed a link to reset your password. It expires in 1 hour.`);
      }

      if (mode === 'reset') {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) setErrorMsg(friendlyError(error.message));
        else {
          setSuccessMsg('Your password has been updated and you are signed in. Redirecting to the shop…');
          setTimeout(() => navigate('/'), 1800);
        }
      }
    } catch (err) {
      setErrorMsg(friendlyError(err instanceof Error ? err.message : 'An unexpected error occurred.'));
    } finally {
      setLoading(false);
    }
  };

  const title = mode === 'forgot' ? 'Reset your password' : mode === 'reset' ? 'Choose a new password' : null;
  const submitLabel = {
    login: 'Sign In',
    register: 'Create Account',
    forgot: 'Send Reset Link',
    reset: 'Update Password',
  }[mode];

  const passwordField = (label: string, value: string, set: (v: string) => void, invalid = false, autoComplete = 'current-password') => (
    <div>
      <label className="form-label text-xs">{label}</label>
      <div className="relative">
        <Lock size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted" />
        <input
          type={showPassword ? 'text' : 'password'}
          required
          minLength={mode === 'login' ? undefined : MIN_PASSWORD}
          autoComplete={autoComplete}
          value={value}
          onChange={e => set(e.target.value)}
          placeholder="••••••••"
          className={`form-input pl-10 pr-10 py-2.5 text-xs rounded-xl shadow-brand-sm w-full ${invalid ? 'border-red-500 focus:ring-red-200' : ''}`}
        />
        <button
          type="button"
          onClick={() => setShowPassword(!showPassword)}
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-muted hover:text-brand-text p-1 cursor-pointer"
        >
          {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-[75vh] flex items-center justify-center py-12 page-container">
      <ScrollReveal className="w-full max-w-md">
        <div className="bg-white border border-brand-border rounded-3xl p-6 md:p-8 shadow-brand-md space-y-6">

          {/* Brand */}
          <div className="text-center">
            <Link to="/" className="inline-flex items-center gap-2 mb-3">
              <img src="/logo.svg" alt="PeptiCore Pharma Labs logo" className="w-8 h-8" />
              <span className="font-black text-brand-text text-sm">PEPTICORE PHARMA LABS</span>
            </Link>
            <p className="text-[10px] text-brand-muted uppercase tracking-wider font-extrabold">Official Steroid Store</p>
          </div>

          {/* Tabs (sign in / register) or a title for the password screens */}
          {title ? (
            <div className="space-y-1">
              {mode === 'forgot' && (
                <button type="button" onClick={() => switchMode('login')} className="text-[11px] font-bold text-brand-muted hover:text-brand-text inline-flex items-center gap-1 cursor-pointer">
                  <ArrowLeft size={12} /> Back to sign in
                </button>
              )}
              <h1 className="text-base font-black text-brand-text">{title}</h1>
              <p className="text-[11px] text-brand-muted">
                {mode === 'forgot'
                  ? 'Enter the email you registered with and we will send you a reset link.'
                  : 'Enter your new password below.'}
              </p>
            </div>
          ) : (
            <div className="flex bg-brand-soft border border-brand-border rounded-2xl p-1">
              <button
                onClick={() => switchMode('login')}
                className={`flex-1 py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${mode === 'login' ? 'bg-white text-brand-text shadow-sm' : 'text-brand-muted hover:text-brand-text'}`}
              >
                Sign In
              </button>
              <button
                onClick={() => switchMode('register')}
                className={`flex-1 py-2 text-xs font-black rounded-xl transition-all cursor-pointer ${mode === 'register' ? 'bg-white text-brand-text shadow-sm' : 'text-brand-muted hover:text-brand-text'}`}
              >
                Create Account
              </button>
            </div>
          )}

          {/* Error */}
          {errorMsg && (
            <div className="border border-red-200 bg-red-50 text-red-800 rounded-2xl p-4 text-xs font-bold flex items-start gap-2.5 animate-scaleIn">
              <AlertCircle size={16} className="text-red-500 shrink-0 mt-px" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Success */}
          {successMsg && (
            <div className="border border-emerald-200 bg-emerald-50 text-emerald-800 rounded-2xl p-4 text-xs font-bold flex items-start gap-2.5 animate-scaleIn">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-px" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Resend confirmation email */}
          {resendEmail && (
            <div className="text-[11px] text-brand-muted text-center">
              {resendState === 'sent' ? (
                <span className="text-emerald-700 font-bold">A new confirmation email is on its way to {resendEmail}.</span>
              ) : (
                <>
                  Didn't get the email?{' '}
                  <button type="button" onClick={resendConfirmation} disabled={resendState === 'sending'} className="text-primary-500 font-bold hover:underline cursor-pointer disabled:opacity-50">
                    {resendState === 'sending' ? 'Sending…' : 'Resend confirmation email'}
                  </button>
                </>
              )}
            </div>
          )}

          {mode === 'reset' && !recoveryReady && !successMsg ? (
            <div className="text-xs text-brand-muted text-center space-y-3">
              <p>Open this page from the password-reset link in your email.</p>
              <button type="button" onClick={() => switchMode('forgot')} className="text-primary-500 font-bold hover:underline cursor-pointer">
                Send me a new reset link
              </button>
            </div>
          ) : !(successMsg && mode !== 'login') && (
            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="form-label text-xs">Full Name</label>
                  <div className="relative">
                    <User size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted" />
                    <input
                      type="text"
                      required
                      autoComplete="name"
                      value={name}
                      onChange={e => setName(e.target.value)}
                      placeholder="Your full name"
                      className="form-input pl-10 pr-4 py-2.5 text-xs rounded-xl shadow-brand-sm w-full"
                    />
                  </div>
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label className="form-label text-xs">Email Address</label>
                  <div className="relative">
                    <Mail size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-brand-muted" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={e => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="form-input pl-10 pr-4 py-2.5 text-xs rounded-xl shadow-brand-sm w-full"
                    />
                  </div>
                </div>
              )}

              {mode !== 'forgot' && passwordField(
                mode === 'reset' ? 'New Password' : 'Password',
                password, setPassword, false,
                mode === 'login' ? 'current-password' : 'new-password',
              )}

              {(mode === 'register' || mode === 'reset') && (
                <div>
                  {passwordField('Confirm Password', confirmPassword, setConfirmPassword, !!confirmPassword && password !== confirmPassword, 'new-password')}
                  {confirmPassword && password !== confirmPassword && (
                    <div className="text-[10px] text-red-500 font-bold mt-1">Passwords do not match.</div>
                  )}
                  {mode === 'register' && (
                    <div className="text-[10px] text-brand-muted mt-1">At least {MIN_PASSWORD} characters.</div>
                  )}
                </div>
              )}

              {mode === 'login' && (
                <div className="flex justify-end text-[11px] font-bold">
                  <button type="button" onClick={() => switchMode('forgot')} className="text-primary-500 hover:underline cursor-pointer">
                    Forgot password?
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full btn-primary py-3 rounded-xl justify-center font-bold text-xs shadow-md cursor-pointer disabled:opacity-50"
              >
                {loading ? <><Loader2 size={14} className="animate-spin" /> Please wait…</> : submitLabel}
              </button>
            </form>
          )}

          <div className="pt-4 border-t border-brand-border text-center text-[10px] text-brand-muted leading-relaxed">
            <span className="flex items-center justify-center gap-1">
              <ShieldCheck className="text-emerald-600" size={13} /> Secured SSL Connection
            </span>
          </div>
        </div>
      </ScrollReveal>
    </div>
  );
}

import { Check, Copy, KeyRound, ShieldCheck, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { LanguageCode, MessagingDeliveryStatus, OAuthProviderStatus, UserProfile } from '../shared/types.ts';
import { apiRequest, setMemorySessionToken } from '../utils/apiClient.ts';

interface AuthModalProps {
  open: boolean;
  lang: LanguageCode;
  oauthProviders: OAuthProviderStatus[];
  onClose: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  lang,
  oauthProviders,
  onClose,
  onAuthenticated,
}) => {
  const [tab, setTab] = useState<'login' | 'register' | 'recover'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [country, setCountry] = useState('South Sudan');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [recoverMethod, setRecoverMethod] = useState<'code' | 'email_otp'>('code');
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [resetOtpCode, setResetOtpCode] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<MessagingDeliveryStatus | null>(null);

  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pendingUser, setPendingUser] = useState<UserProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open || tab !== 'recover') return;
    apiRequest<MessagingDeliveryStatus>('/api/auth/delivery-status')
      .then((res) => setDeliveryStatus(res))
      .catch(() => setDeliveryStatus(null));
  }, [open, tab]);

  useEffect(() => {
    const onMsg = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthNotice(
          lang === 'ar'
            ? `تم التحقق من ${event.data.provider} بنجاح.`
            : `${event.data.provider} OAuth verified.`,
        );
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        setError(event.data?.message || 'OAuth authentication failed.');
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [lang]);

  if (!open) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; sessionToken: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; sessionToken: string; recoveryCode: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            email,
            username,
            displayName,
            password,
            country,
            preferredLanguage: lang,
          }),
        },
      );
      setMemorySessionToken(res.sessionToken);
      setPendingUser(res.user);
      setIssuedRecoveryCode(res.recoveryCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; sessionToken: string; newRecoveryCode: string }>(
        '/api/auth/recover',
        {
          method: 'POST',
          body: JSON.stringify({ email, recoveryCode, newPassword }),
        },
      );
      setMemorySessionToken(res.sessionToken);
      setPendingUser(res.user);
      setIssuedRecoveryCode(res.newRecoveryCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recovery failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRequestResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setOauthNotice(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/auth/password-reset/request', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setResetOtpSent(true);
      setOauthNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset email.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ user: UserProfile; sessionToken: string }>('/api/auth/password-reset/confirm', {
        method: 'POST',
        body: JSON.stringify({ email, code: resetOtpCode, newPassword }),
      });
      setMemorySessionToken(res.sessionToken);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset confirmation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleOAuthTrigger = async (provider: OAuthProviderStatus) => {
    setError(null);
    setOauthNotice(null);
    if (!provider.configured) {
      setOauthNotice(
        `${provider.label}: ${provider.requirementsNote} Callback URL: ${window.location.origin}${provider.callbackPath} (Env: ${provider.requiredEnvVars.join(', ')})`,
      );
      return;
    }
    try {
      const res = await apiRequest<{ url: string }>(`/api/oauth/${provider.provider}/url`);
      const popup = window.open(res.url, 'oj_oauth_popup', 'width=600,height=700');
      if (!popup) {
        setError(lang === 'ar' ? 'يرجى السماح بالنوافذ المنبثقة لإتمام تسجيل الدخول.' : 'Please allow popups to complete sign-in.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start OAuth flow.');
    }
  };

  const finishRecoveryAck = () => {
    if (pendingUser) {
      onAuthenticated(pendingUser);
    }
    setIssuedRecoveryCode(null);
    setPendingUser(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'حساب ون جنوبي' : 'ONE JUNUBI Account'}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/Glossy_One_Junubi_Emblem__1__-_Copy_3d43bf28.png"
              alt="ONE JUNUBI"
              className="w-8 h-8 rounded-lg object-contain bg-black"
            />
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'حساب ONE JUNUBI' : 'ONE JUNUBI Account'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6">
          {issuedRecoveryCode ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="font-display font-semibold text-base">
                  {lang === 'ar' ? 'احفظ رمز الاسترداد الخاص بك' : 'Save Your Account Recovery Code'}
                </h3>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {lang === 'ar'
                  ? 'استخدم هذا الرمز إذا نسيت كلمة المرور لاستعادة حسابك بأمان.'
                  : 'Keep this one-time code safe. You will need it to recover your account if you ever forget your password.'}
              </p>
              <div className="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-3 flex items-center justify-between gap-2">
                <code className="font-mono text-sm font-bold text-slate-900 dark:text-amber-400">
                  {issuedRecoveryCode}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(issuedRecoveryCode);
                    setCopiedCode(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCode ? (lang === 'ar' ? 'تم النسخ' : 'Copied') : lang === 'ar' ? 'نسخ' : 'Copy'}
                </button>
              </div>
              <button
                type="button"
                onClick={finishRecoveryAck}
                className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
              >
                {lang === 'ar' ? 'تم الحفظ — متابعة' : 'I Saved My Code — Continue'}
              </button>
            </div>
          ) : (
            <>
              {/* Tabs */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 mb-5">
                {(
                  [
                    { id: 'login', label: lang === 'ar' ? 'دخول' : 'Sign In' },
                    { id: 'register', label: lang === 'ar' ? 'تسجيل' : 'Register' },
                    { id: 'recover', label: lang === 'ar' ? 'استرداد' : 'Recover' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setError(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                      tab === item.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {error && (
                <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                  {error}
                </div>
              )}

              {oauthNotice && (
                <div className="mb-4 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                  {oauthNotice}
                </div>
              )}

              {tab === 'login' && (
                <form onSubmit={handleLogin} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'ar' ? 'البريد الإلكتروني أو اسم المستخدم' : 'Email or Username'}
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'ar' ? 'كلمة المرور' : 'Password'}
                    </label>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
                  >
                    {loading ? '...' : lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
                  </button>
                </form>
              )}

              {tab === 'register' && (
                <form onSubmit={handleRegister} className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'الاسم المعروض' : 'Display Name'}
                      </label>
                      <input
                        type="text"
                        required
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'اسم المستخدم' : 'Username'}
                      </label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="juba_creator"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'ar' ? 'البريد الإلكتروني' : 'Email'}
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'الدولة' : 'Country'}
                      </label>
                      <input
                        type="text"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'ar' ? 'كلمة المرور (8+)' : 'Password (8+ chars)'}
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
                  >
                    {loading ? '...' : lang === 'ar' ? 'إنشاء حساب' : 'Create Account'}
                  </button>
                </form>
              )}

              {tab === 'recover' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => {
                        setRecoverMethod('code');
                        setError(null);
                      }}
                      className={`py-1.5 text-[11px] font-semibold rounded-md ${
                        recoverMethod === 'code'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {lang === 'ar' ? 'رمز الاسترداد' : 'Recovery Code'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRecoverMethod('email_otp');
                        setError(null);
                      }}
                      className={`py-1.5 text-[11px] font-semibold rounded-md ${
                        recoverMethod === 'email_otp'
                          ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                          : 'text-slate-500'
                      }`}
                    >
                      {lang === 'ar' ? 'رمز البريد الإلكتروني' : 'Email 6-Digit OTP'}
                    </button>
                  </div>

                  {recoverMethod === 'code' ? (
                    <form onSubmit={handleRecover} className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          {lang === 'ar' ? 'البريد الإلكتروني للحساب' : 'Account Email'}
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          {lang === 'ar' ? 'رمز الاسترداد (OJ-XXXX-XXXX-XXXX)' : 'Recovery Code'}
                        </label>
                        <input
                          type="text"
                          required
                          value={recoveryCode}
                          onChange={(e) => setRecoveryCode(e.target.value)}
                          placeholder="OJ-XXXX-XXXX-XXXX"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                      >
                        <KeyRound className="w-4 h-4" />
                        {lang === 'ar' ? 'استعادة كلمة المرور' : 'Reset Password'}
                      </button>
                    </form>
                  ) : (
                    <form
                      onSubmit={resetOtpSent ? handleConfirmResetOtp : handleRequestResetOtp}
                      className="space-y-3"
                    >
                      {deliveryStatus && !deliveryStatus.email.isProductionDelivery && (
                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                          {lang === 'ar'
                            ? 'لم يتم إعداد خادم البريد SMTP بعد. استخدم رمز الاسترداد أعلاه أو أضف SMTP في إعدادات الخادم.'
                            : 'Email delivery is not configured yet (SMTP/Resend required). Use your saved Recovery Code above until SMTP is configured.'}
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                          {lang === 'ar' ? 'البريد الإلكتروني للحساب' : 'Account Email'}
                        </label>
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                        />
                      </div>
                      {resetOtpSent && (
                        <>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                              {lang === 'ar' ? 'رمز التحقق (6 أرقام)' : '6-Digit Email Code'}
                            </label>
                            <input
                              type="text"
                              required
                              maxLength={6}
                              value={resetOtpCode}
                              onChange={(e) => setResetOtpCode(e.target.value)}
                              placeholder="123456"
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                              {lang === 'ar' ? 'كلمة المرور الجديدة' : 'New Password'}
                            </label>
                            <input
                              type="password"
                              required
                              minLength={8}
                              value={newPassword}
                              onChange={(e) => setNewPassword(e.target.value)}
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                            />
                          </div>
                        </>
                      )}
                      <button
                        type="submit"
                        disabled={loading || Boolean(deliveryStatus && !deliveryStatus.email.isProductionDelivery)}
                        className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
                      >
                        <KeyRound className="w-4 h-4" />
                        {resetOtpSent
                          ? lang === 'ar'
                            ? 'تأكيد وتغيير كلمة المرور'
                            : 'Verify Code & Reset Password'
                          : lang === 'ar'
                            ? 'إرسال رمز استعادة بالبريد'
                            : 'Send 6-Digit Reset Email'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Social OAuth Integration Points */}
              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2.5">
                  {lang === 'ar' ? 'تكاملات تسجيل الدخول الاجتماعية:' : 'Social Authentication Integrations:'}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {oauthProviders.map((prov) => (
                    <button
                      key={prov.provider}
                      type="button"
                      onClick={() => handleOAuthTrigger(prov)}
                      className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-start transition-colors"
                    >
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">{prov.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {prov.configured
                          ? lang === 'ar'
                            ? 'جاهز للاتصال'
                            : 'Configured'
                          : lang === 'ar'
                            ? 'يتطلب مفاتيح المطور'
                            : 'Setup Required'}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

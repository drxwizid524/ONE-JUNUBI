import { CheckCircle2, KeyRound, Laptop, Shield, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type {
  LanguageCode,
  MessagingDeliveryStatus,
  ThemeMode,
  UserProfile,
  UserSessionItem,
} from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';

interface ProfileSettingsModalProps {
  open: boolean;
  user: UserProfile | null;
  lang: LanguageCode;
  theme: ThemeMode;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
  onThemeChange: (t: ThemeMode) => void;
  onLangChange: (l: LanguageCode) => void;
}

export const ProfileSettingsModal: React.FC<ProfileSettingsModalProps> = ({
  open,
  user,
  lang,
  theme,
  onClose,
  onUpdated,
  onThemeChange,
  onLangChange,
}) => {
  const [subTab, setSubTab] = useState<'profile' | 'security' | 'devices'>('profile');
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [country, setCountry] = useState(user?.country || 'South Sudan');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [isPrivate, setIsPrivate] = useState(user?.isPrivate || false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Security & OTP state
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [previewOtpCode, setPreviewOtpCode] = useState<string | null>(null);
  const [deliveryStatus, setDeliveryStatus] = useState<MessagingDeliveryStatus | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  // Active Device Sessions
  const [sessions, setSessions] = useState<UserSessionItem[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  useEffect(() => {
    if (!user) return;
    setDisplayName(user.displayName);
    setBio(user.bio);
    setCountry(user.country);
    setAvatarUrl(user.avatarUrl);
    setIsPrivate(user.isPrivate);
  }, [user]);

  const loadSessions = async () => {
    setLoadingSessions(true);
    try {
      const res = await apiRequest<{ sessions: UserSessionItem[] }>('/api/auth/sessions');
      setSessions(res.sessions || []);
    } catch {
      setSessions([]);
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    if (open && user && subTab === 'devices') {
      loadSessions();
    }
    if (open && user && subTab === 'security') {
      apiRequest<MessagingDeliveryStatus>('/api/auth/delivery-status')
        .then((res) => setDeliveryStatus(res))
        .catch(() => setDeliveryStatus(null));
    }
  }, [open, user?.id, subTab]);

  if (!open || !user) return null;

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ url: string }>('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ mimeType: file.type, dataBase64: reader.result }),
        });
        setAvatarUrl(res.url);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          bio,
          country,
          avatarUrl,
          isPrivate,
          preferredLanguage: lang,
          preferredTheme: theme,
        }),
      });
      onUpdated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestOtp = async (purpose: 'email_verify' | 'mfa') => {
    setError(null);
    setStatusMsg(null);
    setOtpBusy(true);
    try {
      const res = await apiRequest<{
        challengeId: string;
        deliveryMode: string;
        isProductionDelivery?: boolean;
        previewCode?: string;
      }>('/api/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ purpose }),
      });
      setChallengeId(res.challengeId);
      setPreviewOtpCode(res.previewCode || null);
      setStatusMsg(
        res.isProductionDelivery
          ? lang === 'ar'
            ? 'تم إرسال رمز التحقق إلى بريدك الإلكتروني الرسمي.'
            : '6-digit verification code sent to your email inbox.'
          : lang === 'ar'
            ? 'وضع المعاينة فقط (ليس تسليماً إنتاجياً) — لم يتم إعداد خادم البريد SMTP بعد.'
            : 'Preview Mode Only (NOT production email delivery) — configure SMTP or RESEND_API_KEY in server secrets.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP request failed');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challengeId) return;
    setError(null);
    setOtpBusy(true);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, code: otpInput.trim() }),
      });
      onUpdated(res.user);
      setChallengeId(null);
      setPreviewOtpCode(null);
      setOtpInput('');
      setStatusMsg(lang === 'ar' ? 'تم التحقق من الحساب بنجاح' : 'Verification completed successfully');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleToggleMfa = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/mfa', {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !user.mfaEnabled }),
      });
      onUpdated(res.user);
      setStatusMsg(
        res.user.mfaEnabled
          ? lang === 'ar'
            ? 'تم تفعيل التحقق الثنائي'
            : 'Two-factor protection enabled'
          : lang === 'ar'
            ? 'تم تعطيل التحقق الثنائي'
            : 'Two-factor protection disabled',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA toggle failed');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setPwBusy(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setStatusMsg(lang === 'ar' ? 'تم تحديث كلمة المرور بنجاح' : 'Password updated securely');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setPwBusy(false);
    }
  };

  const handleRevokeSession = async (sid: string) => {
    try {
      await apiRequest(`/api/auth/sessions/${encodeURIComponent(sid)}`, { method: 'DELETE' });
      await loadSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke device');
    }
  };

  const handleRevokeAllOther = async () => {
    try {
      await apiRequest('/api/auth/sessions/revoke-all', { method: 'POST' });
      await loadSessions();
      setStatusMsg(lang === 'ar' ? 'تم تسجيل الخروج من كافة الأجهزة الأخرى' : 'All other device sessions signed out');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke sessions');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'إعدادات الملف الشخصي' : 'Profile Settings'}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'إعدادات الحساب والأمان' : 'Profile, Security & Devices'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile settings"
            className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {(
              [
                { id: 'profile', label: lang === 'ar' ? 'الملف الشخصي' : 'Profile' },
                { id: 'security', label: lang === 'ar' ? 'الأمان و OTP' : 'Security & OTP' },
                { id: 'devices', label: lang === 'ar' ? 'الأجهزة النشطة' : 'Devices' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSubTab(t.id);
                  setError(null);
                  setStatusMsg(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                  subTab === t.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-500">{error}</div>
          )}
          {statusMsg && (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2.5 text-xs text-emerald-600 dark:text-emerald-300">
              {statusMsg}
            </div>
          )}

          {subTab === 'profile' && (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt={displayName} className="w-14 h-14 rounded-full object-cover border border-slate-700" />
                  ) : (
                    <div className="w-14 h-14 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center font-display font-bold text-xl">
                      {(displayName || user.username)[0]?.toUpperCase()}
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">@{user.username}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {user.email} · {user.role.toUpperCase()} {user.isVip ? '· VIP' : ''}
                    </p>
                    <p className="text-[11px] font-medium mt-0.5 text-emerald-600 dark:text-emerald-400">
                      {user.emailVerified
                        ? lang === 'ar'
                          ? 'بريد موثق'
                          : 'Email Verified'
                        : lang === 'ar'
                          ? 'البريد بانتظار التوثيق (من تبويب الأمان)'
                          : 'Email unverified — verify in Security & OTP'}
                      {user.mfaEnabled ? ' · 2FA On' : ''}
                    </p>
                  </div>
                </div>

                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700">
                  <Upload className="w-3.5 h-3.5" />
                  {lang === 'ar' ? 'تغيير الصورة' : 'Avatar'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={handleAvatarUpload} />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                    {lang === 'ar' ? 'الدولة' : 'Country'}
                  </label>
                  <input
                    type="text"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'النبذة التعريفية' : 'Bio'}
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'اللغة' : 'Language'}
                  </label>
                  <select
                    value={lang}
                    onChange={(e) => onLangChange(e.target.value as LanguageCode)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="en">English (LTR)</option>
                    <option value="ar">العربية (RTL)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'المظهر' : 'Theme'}
                  </label>
                  <select
                    value={theme}
                    onChange={(e) => onThemeChange(e.target.value as ThemeMode)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="dark">{lang === 'ar' ? 'داكن' : 'Dark'}</option>
                    <option value="light">{lang === 'ar' ? 'فاتح' : 'Light'}</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 cursor-pointer">
                <div className="flex items-center gap-2.5">
                  <Shield className="w-4 h-4 text-amber-500" />
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {lang === 'ar' ? 'حساب خاص (يتطلب موافقة المتابعة)' : 'Private Account (Require Follow Approval)'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {lang === 'ar' ? 'سيتعين عليك قبول طلبات المتابعة يدوياً' : 'New followers must be approved by you'}
                    </p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isPrivate}
                  onChange={(e) => setIsPrivate(e.target.checked)}
                  className="w-4 h-4 accent-amber-500"
                />
              </label>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 disabled:opacity-50"
              >
                {saving ? '...' : lang === 'ar' ? 'حفظ التغييرات' : 'Save Settings'}
              </button>
            </form>
          )}

          {subTab === 'security' && (
            <div className="space-y-5">
              {/* 6-digit OTP verification */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-500" />
                    <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                      {lang === 'ar' ? 'توثيق البريد الإلكتروني ورمز التحقق' : 'Email Verification & 6-Digit OTP'}
                    </h3>
                  </div>
                  {user.emailVerified && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-500">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={otpBusy}
                    onClick={() => handleRequestOtp('email_verify')}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 disabled:opacity-50"
                  >
                    {lang === 'ar' ? 'إرسال رمز تحقق (6 أرقام)' : 'Request 6-Digit OTP'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleMfa}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      user.mfaEnabled
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {user.mfaEnabled
                      ? lang === 'ar'
                        ? 'التحقق الثنائي: مفعّل'
                        : '2FA Protection: ON'
                      : lang === 'ar'
                        ? 'تفعيل التحقق الثنائي'
                        : 'Enable 2FA Protection'}
                  </button>
                </div>

                {deliveryStatus && (
                  <div
                    className={`rounded-lg border px-3 py-2 text-[11px] space-y-1 ${
                      deliveryStatus.email.isProductionDelivery
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <p className="font-semibold">
                      {lang === 'ar' ? 'حالة إرسال البريد:' : 'Email OTP:'} {deliveryStatus.email.modeLabel}
                    </p>
                    <p className="opacity-90">{deliveryStatus.email.note}</p>
                    <p className="opacity-80">
                      {lang === 'ar' ? 'حالة الرسائل القصيرة SMS:' : 'SMS OTP:'} {deliveryStatus.sms.modeLabel}
                    </p>
                  </div>
                )}

                {previewOtpCode && (
                  <p className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs font-mono text-amber-700 dark:text-amber-300">
                    {lang === 'ar'
                      ? 'رمز معاينة غير إنتاجي (بانتظار إعداد SMTP):'
                      : 'Non-production preview OTP (awaiting SMTP):'}{' '}
                    <strong>{previewOtpCode}</strong>
                  </p>
                )}

                {challengeId && (
                  <form onSubmit={handleVerifyOtp} className="flex items-center gap-2">
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="123456"
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
                    />
                    <button
                      type="submit"
                      disabled={otpBusy}
                      className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500"
                    >
                      {lang === 'ar' ? 'تأكيد' : 'Verify'}
                    </button>
                  </form>
                )}
              </div>

              {/* Change Password */}
              <form
                onSubmit={handleChangePassword}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3"
              >
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-amber-500" />
                  {lang === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}
                </h3>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={lang === 'ar' ? 'كلمة المرور الحالية' : 'Current password'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={lang === 'ar' ? 'كلمة المرور الجديدة (8+ أحرف)' : 'New password (8+ characters)'}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 disabled:opacity-50"
                >
                  {pwBusy ? '...' : lang === 'ar' ? 'تحديث كلمة المرور' : 'Update Password'}
                </button>
              </form>
            </div>
          )}

          {subTab === 'devices' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Laptop className="w-4 h-4 text-amber-500" />
                  {lang === 'ar' ? 'الأجهزة المتصلة' : 'Active Login Sessions'} ({sessions.length})
                </h3>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    onClick={handleRevokeAllOther}
                    className="px-3 py-1.5 rounded-lg bg-red-600/15 text-red-500 text-xs font-semibold hover:bg-red-600/25"
                  >
                    {lang === 'ar' ? 'إغلاق كافة الأجهزة الأخرى' : 'Revoke All Other Devices'}
                  </button>
                )}
              </div>

              {loadingSessions ? (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'جارٍ التحميل...' : 'Loading active devices...'}</p>
              ) : sessions.length === 0 ? (
                <p className="text-xs text-slate-500">{lang === 'ar' ? 'لا توجد جلسات مسجلة.' : 'No tracked sessions found.'}</p>
              ) : (
                <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                  {sessions.map((s) => (
                    <div key={s.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {s.isCurrent ? (lang === 'ar' ? 'هذا الجهاز (الجلسة الحالية)' : 'This Device (Current)') : s.userAgent.slice(0, 48)}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 truncate">
                          IP: {s.ipAddress} · Last active {new Date(s.lastActiveAt).toLocaleString()}
                        </p>
                      </div>
                      {!s.isCurrent && (
                        <button
                          type="button"
                          onClick={() => handleRevokeSession(s.id)}
                          aria-label="Revoke session"
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

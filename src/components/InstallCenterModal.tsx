import {
  Cast,
  CheckCircle2,
  Download,
  Globe,
  Laptop,
  Monitor,
  Smartphone,
  Tablet,
  Tv,
  Wrench,
  X,
} from 'lucide-react';
import React, { useEffect } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { DEVICE_COMPATIBILITY_MATRIX, type DevicePlatformStatus } from '../shared/officialServices.ts';
import type { LanguageCode } from '../shared/types.ts';

interface InstallCenterModalProps {
  open: boolean;
  lang: LanguageCode;
  onClose: () => void;
  onEnterSmartTV: () => void;
}

const getDeviceIcon = (id: string) => {
  if (id.includes('chromecast')) return <Cast className="w-4 h-4 text-amber-500 shrink-0" />;
  if (id.includes('android-mobile')) return <Smartphone className="w-4 h-4 text-amber-500 shrink-0" />;
  if (id.includes('ios-mobile')) return <Tablet className="w-4 h-4 text-amber-500 shrink-0" />;
  if (id.includes('windows') || id.includes('mac')) return <Laptop className="w-4 h-4 text-amber-500 shrink-0" />;
  if (id.includes('other')) return <Globe className="w-4 h-4 text-amber-500 shrink-0" />;
  return <Tv className="w-4 h-4 text-amber-500 shrink-0" />;
};

const statusMeta = (status: DevicePlatformStatus, lang: LanguageCode) => {
  if (status === 'supported_web_pwa') {
    return {
      label: lang === 'ar' ? 'ويب / PWA' : 'Web / PWA',
      cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
    };
  }
  if (status === 'supported_remote_mode') {
    return {
      label: lang === 'ar' ? 'وضع الريموت' : 'Remote Mode',
      cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
      icon: <Monitor className="w-3 h-3 shrink-0" />,
    };
  }
  return {
    label: lang === 'ar' ? 'يتطلب Cast SDK / حزمة' : 'Cast SDK / Packaging Needed',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    icon: <Wrench className="w-3 h-3 shrink-0" />,
  };
};

export const InstallCenterModal: React.FC<InstallCenterModalProps> = ({
  open,
  lang,
  onClose,
  onEnterSmartTV,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'تثبيت تطبيق ONE JUNUBI وتوافق الأجهزة' : 'Install ONE JUNUBI App & Device Compatibility'}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="ONE JUNUBI App Icon"
              className="w-10 h-10 rounded-xl bg-black"
            />
            <div>
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                {lang === 'ar'
                  ? 'تثبيت ONE JUNUBI وتوافق جميع الأجهزة (13 منصة)'
                  : 'Install ONE JUNUBI & Device Compatibility (13 Platforms)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'توافق واضح وشفاف مع التلفزيونات الذكية والحواسيب والهواتف والتطبيقات الرسمية الخارجية'
                  : 'Honest support matrix across Smart TVs, streaming sticks, desktop, mobile, and official external apps'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close install center"
            className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto">
          {isInstalled ? (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4 text-sm text-emerald-700 dark:text-emerald-300 font-medium">
              {lang === 'ar'
                ? 'التطبيق مثبت ويعمل حالياً كـ تطبيق مستقل (Standalone PWA).'
                : 'ONE JUNUBI is already installed and running in Standalone App mode.'}
            </div>
          ) : isInstallable ? (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  {lang === 'ar' ? 'جاهز للتثبيت المباشر على هذا الجهاز' : 'Ready for One-Click Installation'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {lang === 'ar' ? 'يدعم العمل دون اتصال ووضع ملء الشاشة.' : 'Includes offline directory caching & standalone window.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => install()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
              >
                <Download className="w-4 h-4" />
                {lang === 'ar' ? 'تثبيت التطبيق الآن' : 'Install ONE JUNUBI'}
              </button>
            </div>
          ) : null}

          {isIOS && (
            <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 p-3.5 text-xs text-sky-800 dark:text-sky-200">
              {lang === 'ar'
                ? 'تم اكتشاف Safari على iOS: اضغط زر المشاركة ثم "إضافة إلى الشاشة الرئيسية".'
                : 'Detected iOS Safari: tap Share in the toolbar, then select Add to Home Screen.'}
            </div>
          )}

          {/* Smart TV Mode Quick Launch Banner */}
          <div className="rounded-xl bg-slate-950 text-white border border-slate-800 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5">
              <p className="text-sm font-display font-bold flex items-center gap-2">
                <Tv className="w-4 h-4 text-amber-400" />
                {lang === 'ar' ? 'واجهة التلفاز الذكي والريموت (D-Pad)' : '10-Foot Smart TV Remote Interface'}
              </p>
              <p className="text-xs text-slate-300">
                {lang === 'ar'
                  ? 'جرب وضع الشاشة الكبيرة مع أزرار الأسهم و Enter و Escape والخدمات الرسمية.'
                  : 'Launch big-screen mode with full Arrow/D-Pad navigation, live search, and Official Services.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEnterSmartTV();
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 shrink-0"
            >
              <Monitor className="w-4 h-4" />
              {lang === 'ar' ? 'تشغيل وضع التلفاز الذكي' : 'Launch Smart TV Mode'}
            </button>
          </div>

          {/* Honest 13-Platform Matrix */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'مصفوفة توافق الأجهزة (13 منصة)' : 'Complete Device Compatibility Matrix (13 Platforms)'}
              </h3>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'التجربة على الأجهزة الفعلية مطلوبة قبل النشر في المتاجر'
                  : 'Native store listings require vendor SDK packaging & physical hardware testing'}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {DEVICE_COMPATIBILITY_MATRIX.map((entry) => {
                const badge = statusMeta(entry.status, lang);
                return (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {getDeviceIcon(entry.id)}
                        <div className="min-w-0">
                          <p className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                            {entry.device}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {entry.osOrPlatform}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${badge.cls}`}
                      >
                        {badge.icon}
                        <span>{badge.label}</span>
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {lang === 'ar' ? entry.supportNoteAr : entry.supportNoteEn}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {lang === 'ar' ? 'التطبيقات الرسمية:' : 'Official Apps:'}
                      </span>{' '}
                      {entry.externalAppsNoteEn}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {lang === 'ar'
                ? 'التثبيت الحالي هو تطبيق ويب تقدمي (PWA) وليس تطبيق متجر أصلي حتى تكتمل الموافقات.'
                : 'Current browser install is a Progressive Web App (PWA), distinct from native store apps pending approvals.'}
            </span>
            <div className="flex items-center gap-3">
              <a href="/privacy.html" target="_blank" rel="noopener noreferrer" className="hover:text-amber-500 underline-offset-2 hover:underline font-medium">
                {lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy'}
              </a>
              <a href="/terms.html" target="_blank" rel="noopener noreferrer" className="hover:text-amber-500 underline-offset-2 hover:underline font-medium">
                {lang === 'ar' ? 'شروط الاستخدام' : 'Terms of Service'}
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

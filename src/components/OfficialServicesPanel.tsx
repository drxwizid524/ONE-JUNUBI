import { AlertTriangle, CheckCircle2, ExternalLink, Globe2, Lock, Monitor, Search, ShieldCheck } from 'lucide-react';
import React from 'react';
import { OFFICIAL_SERVICES, type OfficialServiceEntry } from '../shared/officialServices.ts';
import type { LanguageCode } from '../shared/types.ts';

interface OfficialServicesPanelProps {
  lang: LanguageCode;
  compact?: boolean;
  onFilterService?: (query: string) => void;
  focusedIndex?: number;
}

export const OfficialServicesPanel: React.FC<OfficialServicesPanelProps> = ({
  lang,
  compact = false,
  onFilterService,
  focusedIndex,
}) => {
  const badgeStyle = (svc: OfficialServiceEntry) => {
    if (svc.accessType === 'unverified_not_connected') {
      return 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700';
    }
    if (svc.accessType === 'subscription_required') {
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40';
    }
    if (svc.accessType === 'free_and_subscription') {
      return 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/40';
    }
    return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40';
  };

  return (
    <section className={compact ? 'space-y-4' : 'rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className={`font-display font-bold flex items-center gap-2 ${compact ? 'text-xl text-white' : 'text-base md:text-lg text-slate-900 dark:text-white'}`}>
            <ShieldCheck className="w-5 h-5 text-amber-500 shrink-0" />
            {lang === 'ar'
              ? 'الخدمات الرياضية والترفيهية الرسمية المعتمدة'
              : 'Verified Official Sports & Entertainment Services'}
          </h3>
          <p className={`text-xs ${compact ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
            {lang === 'ar'
              ? 'وصول مباشر إلى المنصات الرسمية مع توضيح الاشتراك والتغطية الجغرافية والأجهزة المدعومة — لا يتم تجاوز DRM أو الاشتراكات أبداً.'
              : 'Honest directory of official rights holders showing free vs. subscription tiers, country licensing, and supported devices. DRM and subscriptions are never bypassed.'}
          </p>
        </div>
      </div>

      <div className={`grid grid-cols-1 ${compact ? 'md:grid-cols-2 lg:grid-cols-3 gap-4' : 'md:grid-cols-2 xl:grid-cols-3 gap-4'}`}>
        {OFFICIAL_SERVICES.map((svc, idx) => {
          const isFocused = focusedIndex === idx;
          const isRejected = svc.accessType === 'unverified_not_connected';
          return (
            <article
              key={svc.id}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-3 transition-all ${
                compact
                  ? `bg-[#13151C] text-white ${isFocused ? 'border-amber-400 ring-2 ring-amber-400/50 scale-[1.01]' : 'border-slate-800'}`
                  : isRejected
                    ? 'bg-slate-50/70 dark:bg-slate-900/40 border-dashed border-slate-300 dark:border-slate-700'
                    : 'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-11 h-11 rounded-xl flex items-center justify-center font-display font-extrabold text-[11px] tracking-tight text-white shrink-0 shadow-sm"
                      style={{ backgroundColor: svc.accentHex }}
                    >
                      {svc.logoText}
                    </span>
                    <div className="min-w-0">
                      <h4 className={`text-sm font-display font-bold truncate ${compact ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                        {lang === 'ar' ? svc.nameAr : svc.name}
                      </h4>
                      <p className={`text-[11px] truncate ${compact ? 'text-slate-400' : 'text-slate-500'}`}>
                        {svc.owner}
                      </p>
                    </div>
                  </div>
                </div>

                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-semibold ${badgeStyle(svc)}`}>
                  {isRejected ? (
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                  ) : svc.drmProtected ? (
                    <Lock className="w-3 h-3 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                  )}
                  <span>{lang === 'ar' ? svc.accessLabelAr : svc.accessLabelEn}</span>
                </span>

                <p className={`text-xs leading-relaxed ${compact ? 'text-slate-300' : 'text-slate-600 dark:text-slate-300'}`}>
                  {lang === 'ar' ? svc.descriptionAr : svc.descriptionEn}
                </p>

                <div className={`space-y-1 text-[11px] pt-1 ${compact ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400'}`}>
                  <p className="flex items-start gap-1.5">
                    <Globe2 className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span>{lang === 'ar' ? svc.availabilityAr : svc.availabilityEn}</span>
                  </p>
                  <p className="flex items-start gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span>{svc.devicesSummaryEn}</span>
                  </p>
                </div>
              </div>

              {(svc.officialUrl || (svc.canFilterInDirectory && svc.directoryQuery && onFilterService)) && (
                <div className={`flex flex-wrap items-center gap-2 pt-2 border-t ${compact ? 'border-slate-800' : 'border-slate-200 dark:border-slate-800'}`}>
                  {svc.officialUrl && (
                    <a
                      href={svc.officialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>
                        {svc.requiresExternalApp
                          ? lang === 'ar'
                            ? 'فتح التطبيق / الموقع الرسمي'
                            : 'Open Official App / Site'
                          : lang === 'ar'
                            ? 'فتح البوابة الرسمية'
                            : 'Open Official Portal'}
                      </span>
                    </a>
                  )}
                  {svc.canFilterInDirectory && svc.directoryQuery && onFilterService && (
                    <button
                      type="button"
                      onClick={() => onFilterService(svc.directoryQuery!)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                        compact
                          ? 'border-slate-700 text-slate-200 hover:border-amber-400'
                          : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
                      }`}
                    >
                      <Search className="w-3 h-3" />
                      <span>{lang === 'ar' ? 'عرض في الدليل' : 'Browse Entries'}</span>
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};

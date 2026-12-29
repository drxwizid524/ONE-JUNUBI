import { BarChart3, ChevronDown, ChevronUp, Film, Globe2, Mic2, Radio, ShieldCheck, Tv } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { LanguageCode, UniverseStatsSummary } from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';

interface LiveStatsBarProps {
  lang: LanguageCode;
  onSelectCategory?: (key: string) => void;
}

export const LiveStatsBar: React.FC<LiveStatsBarProps> = ({ lang, onSelectCategory }) => {
  const [stats, setStats] = useState<UniverseStatsSummary | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    apiRequest<UniverseStatsSummary>('/api/universe/stats')
      .then((res) => {
        if (active) setStats(res);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  if (!stats) return null;

  const tvRow = stats.categories.find((c) => c.key === 'tv');
  const radioRow = stats.categories.find((c) => c.key === 'radio');

  const cards = [
    {
      key: 'tv',
      icon: <Tv className="w-4 h-4 text-amber-500" />,
      label: lang === 'ar' ? 'القنوات التلفزيونية' : 'Live TV Channels',
      value: tvRow?.visible ?? 0,
      sub:
        lang === 'ar'
          ? `${tvRow?.verifiedWorking ?? 0} بث مباشر يعمل · ${stats.southSudanTvCount} جنوب السودان`
          : `${tvRow?.verifiedWorking ?? 0} playable · ${stats.southSudanTvCount} South Sudan`,
    },
    {
      key: 'radio',
      icon: <Radio className="w-4 h-4 text-emerald-500" />,
      label: lang === 'ar' ? 'محطات الراديو' : 'Worldwide Radio',
      value: radioRow?.visible ?? 0,
      sub:
        lang === 'ar'
          ? `${stats.southSudanRadioCount} محطة في جنوب السودان`
          : `${stats.southSudanRadioCount} South Sudan stations`,
    },
    {
      key: 'cinema',
      icon: <Film className="w-4 h-4 text-sky-500" />,
      label: lang === 'ar' ? 'الأفلام والمسلسلات' : 'Movies & Series',
      value: stats.fullMoviesCount + stats.movieTrailersCount + stats.seriesCount,
      sub:
        lang === 'ar'
          ? `${stats.fullMoviesCount} فيلم كامل · ${stats.movieTrailersCount} إعلان · ${stats.seriesCount} مسلسل`
          : `${stats.fullMoviesCount} full films · ${stats.movieTrailersCount} trailers · ${stats.seriesCount} series`,
    },
    {
      key: 'artists',
      icon: <Mic2 className="w-4 h-4 text-rose-500" />,
      label: lang === 'ar' ? 'الفنانون والمواهب' : 'Artists & Talent',
      value: stats.artistsCount,
      sub:
        lang === 'ar'
          ? `${stats.verifiedArtistsCount} موثق · ${stats.totalCountries} دولة`
          : `${stats.verifiedArtistsCount} verified · ${stats.totalCountries} countries`,
    },
  ];

  return (
    <section
      aria-label={lang === 'ar' ? 'إحصائيات قاعدة البيانات الفعلية' : 'Live Database Directory Metrics'}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-amber-500" />
          <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'دليل قاعدة البيانات المفصول حسب الفئة' : 'Live Database Inventory by Separated Category'}
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
        >
          <span>
            {expanded
              ? lang === 'ar'
                ? 'إخفاء التفصيل الكامل'
                : 'Hide Full Audit Table'
              : lang === 'ar'
                ? 'عرض حالة التحقق والتفصيل الكامل'
                : 'View Verified Breakdown'}
          </span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <button
            key={c.key}
            type="button"
            onClick={() => onSelectCategory?.(c.key)}
            className="rounded-xl border border-slate-200 dark:border-slate-800/90 bg-slate-50 dark:bg-slate-900/50 p-3.5 text-start hover:border-amber-500 transition-colors"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{c.label}</span>
              {c.icon}
            </div>
            <p className="mt-1 text-2xl font-display font-extrabold text-slate-900 dark:text-white tabular-nums">
              {c.value.toLocaleString()}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">{c.sub}</p>
          </button>
        ))}
      </div>

      {expanded && (
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              {lang === 'ar'
                ? 'أرقام حقيقية مباشرة من قاعدة البيانات دون تضخيم: القابل للتشغيل مقابل المصادر الخارجية.'
                : 'Live SQLite counts without inflation: Verified Working vs External Only vs Untested vs Failed.'}
            </span>
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Globe2 className="w-3.5 h-3.5 text-amber-500" />
              {lang === 'ar'
                ? `محتوى الأطفال: ${stats.kidsContentCount} · حلقات المسلسلات: ${stats.seriesEpisodesCount}`
                : `Kids Safe: ${stats.kidsContentCount} · Episodes Cached: ${stats.seriesEpisodesCount}`}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <tr>
                  <th className="py-2 px-2 text-start">{lang === 'ar' ? 'القسم' : 'Category'}</th>
                  <th className="py-2 px-2 text-end">{lang === 'ar' ? 'الإجمالي' : 'Total'}</th>
                  <th className="py-2 px-2 text-end">{lang === 'ar' ? 'ظاهر' : 'Visible'}</th>
                  <th className="py-2 px-2 text-end text-emerald-600 dark:text-emerald-400">
                    {lang === 'ar' ? 'يعمل' : 'Verified Working'}
                  </th>
                  <th className="py-2 px-2 text-end text-sky-600 dark:text-sky-400">
                    {lang === 'ar' ? 'خارجي' : 'External Only'}
                  </th>
                  <th className="py-2 px-2 text-end text-amber-600 dark:text-amber-400">
                    {lang === 'ar' ? 'غير مختبر' : 'Untested'}
                  </th>
                  <th className="py-2 px-2 text-end text-red-500">{lang === 'ar' ? 'معطل' : 'Failed'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 tabular-nums font-mono">
                {stats.categories.map((row) => (
                  <tr key={row.key} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                    <td className="py-2 px-2 font-sans font-semibold text-slate-900 dark:text-white">
                      {lang === 'ar' ? row.labelAr : row.labelEn}
                    </td>
                    <td className="py-2 px-2 text-end">{row.total.toLocaleString()}</td>
                    <td className="py-2 px-2 text-end">{row.visible.toLocaleString()}</td>
                    <td className="py-2 px-2 text-end text-emerald-600 dark:text-emerald-400">
                      {row.verifiedWorking.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-end text-sky-600 dark:text-sky-400">
                      {row.externalOnly.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-end text-amber-600 dark:text-amber-400">
                      {row.untested.toLocaleString()}
                    </td>
                    <td className="py-2 px-2 text-end text-red-500">{row.failed.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};

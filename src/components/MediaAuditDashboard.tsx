import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  Image as ImageIcon,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { AUDIT_STATUS_LABELS, FAULT_LAYER_LABELS, countryToFlag } from '../shared/mediaAudit.ts';
import type {
  LanguageCode,
  MediaAuditStatus,
  MediaAuditSummaryResponse,
  UniverseItem,
} from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';

interface MediaAuditDashboardProps {
  lang: LanguageCode;
  isOwner: boolean;
  onNotify: (msg: string) => void;
}

interface AuditItemsResponse {
  items: UniverseItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const ALL_STATUSES: MediaAuditStatus[] = [
  'VERIFIED_WORKING',
  'OFFICIAL_WEBSITE_AVAILABLE',
  'EXTERNAL_PLAYER_REQUIRED',
  'TEMPORARILY_UNAVAILABLE',
  'STREAM_ERROR',
  'OFFLINE',
  'UNDER_INVESTIGATION',
  'DUPLICATE',
];

export const MediaAuditDashboard: React.FC<MediaAuditDashboardProps> = ({ lang, isOwner, onNotify }) => {
  const [summary, setSummary] = useState<MediaAuditSummaryResponse | null>(null);
  const [itemsData, setItemsData] = useState<AuditItemsResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [runningAction, setRunningAction] = useState<string | null>(null);

  // Repair editor filters
  const [domainFilter, setDomainFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [countryFilter, setCountryFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('all');
  const [missingLogoOnly, setMissingLogoOnly] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [page, setPage] = useState(1);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    country: string;
    thumbnailUrl: string;
    playbackUrl: string;
    sourceUrl: string;
    auditStatus: MediaAuditStatus;
  } | null>(null);

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const res = await apiRequest<MediaAuditSummaryResponse>('/api/owner/audit-summary');
      setSummary(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load media audit summary');
    } finally {
      setLoadingSummary(false);
    }
  }, [onNotify]);

  const loadItems = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', '15');
      if (domainFilter !== 'all') params.set('domain', domainFilter);
      if (statusFilter !== 'all') params.set('auditStatus', statusFilter);
      if (countryFilter !== 'all') params.set('country', countryFilter);
      if (providerFilter !== 'all') params.set('provider', providerFilter);
      if (missingLogoOnly) params.set('missingLogo', 'true');
      if (searchQ.trim()) params.set('q', searchQ.trim());
      const res = await apiRequest<AuditItemsResponse>(`/api/owner/audit-items?${params}`);
      setItemsData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load audit directory items');
    }
  }, [page, domainFilter, statusFilter, countryFilter, providerFilter, missingLogoOnly, searchQ, onNotify]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const runAudit = async (scope: 'tv' | 'radio' | 'movie' | 'sports' | 'all', limit: number, includeWebsites = false) => {
    setRunningAction(scope);
    try {
      const res = await apiRequest<{ run: { checkedCount: number; verifiedCount: number; offlineCount: number; errorCount: number; durationMs: number }; summary: MediaAuditSummaryResponse }>(
        '/api/owner/audit/run',
        {
          method: 'POST',
          body: JSON.stringify({ scope, limit, concurrency: 28, timeoutMs: 4200, repairLogos: scope === 'tv' || scope === 'all', includeWebsites }),
        },
      );
      setSummary(res.summary);
      await loadItems();
      onNotify(
        `Audit finished (${scope}): ${res.run.checkedCount} checked · ${res.run.verifiedCount} verified · ${res.run.offlineCount} offline · ${(res.run.durationMs / 1000).toFixed(1)}s`,
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Audit run failed');
    } finally {
      setRunningAction(null);
    }
  };

  const handleRepairLogos = async () => {
    setRunningAction('logos');
    try {
      const res = await apiRequest<{ logosIndexed: number; logosApplied: number; summary: MediaAuditSummaryResponse }>(
        '/api/owner/audit/repair-logos',
        { method: 'POST' },
      );
      setSummary(res.summary);
      await loadItems();
      onNotify(`TV logos repaired: ${res.logosApplied} applied from ${res.logosIndexed} official entries`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Logo repair failed');
    } finally {
      setRunningAction(null);
    }
  };

  const handleDetectDuplicates = async () => {
    setRunningAction('dups');
    try {
      const res = await apiRequest<{ duplicateGroups: number; markedDuplicates: number; summary: MediaAuditSummaryResponse }>(
        '/api/owner/audit/detect-duplicates',
        { method: 'POST' },
      );
      setSummary(res.summary);
      await loadItems();
      onNotify(`Duplicate scan complete: ${res.markedDuplicates} duplicates marked across ${res.duplicateGroups} groups`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Duplicate detection failed');
    } finally {
      setRunningAction(null);
    }
  };

  const startEdit = (item: UniverseItem) => {
    setEditingId(item.id);
    setEditDraft({
      title: item.title,
      country: item.country,
      thumbnailUrl: item.thumbnailUrl,
      playbackUrl: item.playbackUrl,
      sourceUrl: item.sourceUrl,
      auditStatus: item.auditStatus || 'UNDER_INVESTIGATION',
    });
  };

  const saveEdit = async () => {
    if (!editingId || !editDraft) return;
    setRunningAction(`save-${editingId}`);
    try {
      await apiRequest(`/api/owner/audit/items/${encodeURIComponent(editingId)}`, {
        method: 'PATCH',
        body: JSON.stringify(editDraft),
      });
      setEditingId(null);
      setEditDraft(null);
      await Promise.all([loadSummary(), loadItems()]);
      onNotify('Directory record updated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setRunningAction(null);
    }
  };

  const deleteItem = async (item: UniverseItem) => {
    if (!isOwner) return;
    setRunningAction(`del-${item.id}`);
    try {
      await apiRequest(`/api/owner/audit/items/${encodeURIComponent(item.id)}`, { method: 'DELETE' });
      await Promise.all([loadSummary(), loadItems()]);
      onNotify(`Removed "${item.title}" from directory`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setRunningAction(null);
    }
  };

  const statusTone = (st?: MediaAuditStatus) => {
    if (st === 'VERIFIED_WORKING') return 'text-emerald-600 dark:text-emerald-400';
    if (st === 'OFFICIAL_WEBSITE_AVAILABLE') return 'text-sky-600 dark:text-sky-400';
    if (st === 'EXTERNAL_PLAYER_REQUIRED') return 'text-amber-600 dark:text-amber-400';
    if (st === 'STREAM_ERROR' || st === 'OFFLINE') return 'text-red-600 dark:text-red-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  return (
    <div className="space-y-6">
      {/* Header & Bulk Actions */}
      <div className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-amber-500" />
              {lang === 'ar' ? 'التدقيق العالمي وإدارة الاتصال' : 'Worldwide Media Audit & Connection Manager'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'تصنيف دقيق من 8 حالات وتشخيص الأعطال عبر 5 طبقات دون وضع علامة "يعمل" على أي مصدر غير مفحوص.'
                : 'Exact 8-state verification and 5-layer fault diagnostics. Untested entries are never labeled Verified Working.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              loadSummary();
              loadItems();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin' : ''}`} />
            {lang === 'ar' ? 'تحديث الأرقام' : 'Refresh Stats'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={Boolean(runningAction)}
            onClick={() => runAudit('tv', 400)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {runningAction === 'tv' ? 'Auditing TV...' : 'Audit TV Batch (400)'}
          </button>
          <button
            type="button"
            disabled={Boolean(runningAction)}
            onClick={() => runAudit('radio', 400)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${runningAction === 'radio' ? 'animate-spin' : ''}`} />
            {runningAction === 'radio' ? 'Auditing Radio...' : 'Audit Radio Batch (400)'}
          </button>
          <button
            type="button"
            disabled={Boolean(runningAction)}
            onClick={() => runAudit('all', 600, true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500 disabled:opacity-50"
          >
            {runningAction === 'all' ? 'Running Sweep...' : 'Run Combined Sweep (600)'}
          </button>
          <button
            type="button"
            disabled={Boolean(runningAction)}
            onClick={handleRepairLogos}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500 disabled:opacity-50"
          >
            <ImageIcon className="w-3.5 h-3.5 text-amber-500" />
            {runningAction === 'logos' ? 'Repairing Logos...' : 'Repair TV Logos'}
          </button>
          <button
            type="button"
            disabled={Boolean(runningAction)}
            onClick={handleDetectDuplicates}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-amber-500 disabled:opacity-50"
          >
            <Copy className="w-3.5 h-3.5 text-amber-500" />
            {runningAction === 'dups' ? 'Scanning...' : 'Detect Duplicates'}
          </button>
        </div>

        {/* Summary KPI row */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
            {[
              { label: 'Total Directory Records', value: summary.totalRecords.toLocaleString() },
              { label: 'Unique (Non-Duplicate)', value: summary.uniqueRecords.toLocaleString() },
              { label: 'Countries Covered', value: summary.countriesCount.toLocaleString() },
              {
                label: 'Avg Startup Time',
                value: summary.avgStartupTimeMs ? `${(summary.avgStartupTimeMs / 1000).toFixed(2)}s` : '—',
              },
              {
                label: 'Playback Interruptions',
                value: (summary.totalInterruptions ?? 0).toLocaleString(),
              },
              {
                label: 'Slow Providers (≥4s)',
                value: (summary.slowProvidersCount ?? 0).toLocaleString(),
              },
            ].map((k) => (
              <div key={k.label} className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5">
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{k.label}</p>
                <p className="text-xl font-display font-bold tabular-nums text-slate-900 dark:text-white">{k.value}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Category Audit Matrix Table */}
      {summary && (
        <div className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'تقرير التصنيف الدقيق حسب القسم' : 'Exact 8-State Verification Matrix by Category'}
            </h4>
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              {new Date(summary.generatedAt).toLocaleString()}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-start">
              <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                <tr>
                  <th className="py-2.5 px-3 text-start">Category</th>
                  <th className="py-2.5 px-2 text-end">Total</th>
                  <th className="py-2.5 px-2 text-end text-emerald-600 dark:text-emerald-400">Verified</th>
                  <th className="py-2.5 px-2 text-end text-sky-600 dark:text-sky-400">Website</th>
                  <th className="py-2.5 px-2 text-end text-amber-600 dark:text-amber-400">Ext Player</th>
                  <th className="py-2.5 px-2 text-end">Temp Down</th>
                  <th className="py-2.5 px-2 text-end text-red-600 dark:text-red-400">Error</th>
                  <th className="py-2.5 px-2 text-end text-red-600 dark:text-red-400">Offline</th>
                  <th className="py-2.5 px-2 text-end">Under Inv.</th>
                  <th className="py-2.5 px-2 text-end">Dup.</th>
                  <th className="py-2.5 px-2 text-end">No Logo</th>
                  <th className="py-2.5 px-2 text-end">No Desc</th>
                  <th className="py-2.5 px-3 text-end">Avg ms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                {summary.categories.map((row) => (
                  <tr
                    key={row.group}
                    className={row.group === 'total' ? 'bg-slate-50 dark:bg-slate-900/60 font-bold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}
                  >
                    <td className="py-2.5 px-3 font-sans font-semibold">{lang === 'ar' ? row.labelAr : row.labelEn}</td>
                    <td className="py-2.5 px-2 text-end">{row.total}</td>
                    <td className="py-2.5 px-2 text-end text-emerald-600 dark:text-emerald-400">{row.verifiedWorking}</td>
                    <td className="py-2.5 px-2 text-end text-sky-600 dark:text-sky-400">{row.officialWebsiteAvailable}</td>
                    <td className="py-2.5 px-2 text-end text-amber-600 dark:text-amber-400">{row.externalPlayerRequired}</td>
                    <td className="py-2.5 px-2 text-end">{row.temporarilyUnavailable}</td>
                    <td className="py-2.5 px-2 text-end text-red-600 dark:text-red-400">{row.streamError}</td>
                    <td className="py-2.5 px-2 text-end text-red-600 dark:text-red-400">{row.offline}</td>
                    <td className="py-2.5 px-2 text-end">{row.underInvestigation}</td>
                    <td className="py-2.5 px-2 text-end">{row.duplicate}</td>
                    <td className="py-2.5 px-2 text-end">{row.missingLogos}</td>
                    <td className="py-2.5 px-2 text-end">{row.missingDescriptions}</td>
                    <td className="py-2.5 px-3 text-end">{row.avgResponseTimeMs ? `${row.avgResponseTimeMs}ms` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 5-Layer Fault Breakdown + Provider Health */}
      {summary && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              {lang === 'ar' ? 'تحليل الأعطال حسب الطبقة' : '5-Layer Fault Attribution'}
            </h4>
            {summary.faultBreakdown.length === 0 ? (
              <p className="text-xs text-slate-500">No fault layers recorded yet. Run an audit sweep above.</p>
            ) : (
              <div className="space-y-2 text-xs">
                {summary.faultBreakdown.map((f) => (
                  <div key={f.faultLayer} className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-1.5">
                    <span className="text-slate-700 dark:text-slate-300">{f.label}</span>
                    <span className="font-mono font-bold tabular-nums text-red-600 dark:text-red-400">{f.count}</span>
                  </div>
                ))}
              </div>
            )}

            {summary.recentRuns.length > 0 && (
              <div className="pt-2 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Recent Audit Sweeps</p>
                {summary.recentRuns.slice(0, 4).map((run) => (
                  <div key={run.id} className="text-[11px] font-mono text-slate-600 dark:text-slate-400 flex items-center justify-between">
                    <span>{run.scope} · {run.checkedCount} chk · {run.verifiedCount} ok</span>
                    <span>{(run.durationMs / 1000).toFixed(1)}s</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-2 rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'صحة اتصال المزودين وزمن الاستجابة' : 'Provider Connection Health & Cooldowns'}
              </h4>
            </div>
            <div className="overflow-x-auto max-h-64">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-900/70 text-[11px] text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 px-3 text-start">Provider</th>
                    <th className="py-2 px-2 text-end">Probe ms</th>
                    <th className="py-2 px-2 text-end">Start ms</th>
                    <th className="py-2 px-2 text-end">Stalls</th>
                    <th className="py-2 px-2 text-end">OK / Fail</th>
                    <th className="py-2 px-2 text-start">Fault Layer</th>
                    <th className="py-2 px-3 text-start">Last Success / Error</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {summary.providerHealth.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-5 px-3 text-center text-slate-500">
                        No live provider health samples logged yet.
                      </td>
                    </tr>
                  ) : (
                    summary.providerHealth.map((p) => (
                      <tr key={p.providerSlug} className="text-slate-700 dark:text-slate-300">
                        <td className="py-2 px-3 font-mono font-semibold truncate max-w-[160px]">{p.providerSlug}</td>
                        <td className="py-2 px-2 text-end font-mono tabular-nums">{p.avgResponseTimeMs ?? '—'}</td>
                        <td className={`py-2 px-2 text-end font-mono tabular-nums ${(p.avgStartupTimeMs ?? 0) >= 4000 ? 'text-red-500 font-bold' : ''}`}>
                          {p.avgStartupTimeMs ?? '—'}
                        </td>
                        <td className="py-2 px-2 text-end font-mono tabular-nums">{p.interruptionCount ?? 0}</td>
                        <td className="py-2 px-2 text-end font-mono tabular-nums">
                          <span className="text-emerald-600 dark:text-emerald-400">{p.successCount}</span> /{' '}
                          <span className="text-red-600 dark:text-red-400">{p.failureCount}</span>
                        </td>
                        <td className="py-2 px-2 text-[11px]">
                          {p.faultLayer ? FAULT_LAYER_LABELS[p.faultLayer]?.en : 'Healthy'}
                        </td>
                        <td className="py-2 px-3 text-[11px] truncate max-w-[200px] text-slate-500">
                          {p.cooldownUntil && Date.parse(p.cooldownUntil) > Date.now()
                            ? `Cooldown until ${new Date(p.cooldownUntil).toLocaleTimeString()}`
                            : p.lastErrorMessage || (p.lastSuccessAt ? `Verified ${new Date(p.lastSuccessAt).toLocaleDateString()}` : '—')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Paginated Record Repair Editor */}
      <div className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'إصلاح وتحديث السجلات' : 'Directory Repair & Verification Editor'}
          </h4>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {itemsData?.total ?? 0} matching records
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setProviderFilter((p) => (p === 'beIN' ? 'all' : 'beIN'));
                setDomainFilter('all');
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                providerFilter === 'beIN'
                  ? 'bg-amber-500 text-slate-950 border-amber-400'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-500'
              }`}
            >
              beIN SPORTS Directory
            </button>
            {(countryFilter !== 'all' || providerFilter !== 'all' || domainFilter !== 'all' || statusFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setCountryFilter('all');
                  setProviderFilter('all');
                  setDomainFilter('all');
                  setStatusFilter('all');
                  setMissingLogoOnly(false);
                  setSearchQ('');
                  setPage(1);
                }}
                className="px-2 py-1 text-[11px] text-slate-500 hover:text-amber-500 underline"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-2.5" />
            <input
              type="search"
              value={searchQ}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search title, country, URL..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 ps-8 pe-3 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <select
            value={domainFilter}
            onChange={(e) => {
              setDomainFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">All Domains</option>
            <option value="tv">TV</option>
            <option value="radio">Radio</option>
            <option value="movie">Movies</option>
            <option value="series">Series</option>
            <option value="football">Football</option>
            <option value="sports">Sports</option>
            <option value="music">Music</option>
            <option value="news">News</option>
          </select>
          <select
            aria-label="Filter by country"
            value={countryFilter}
            onChange={(e) => {
              setCountryFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">All Countries</option>
            {(summary?.countries || []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by provider"
            value={providerFilter}
            onChange={(e) => {
              setProviderFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">All Providers</option>
            <option value="beIN">beIN SPORTS Official</option>
            {(summary?.providers || []).map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">All 8 Statuses</option>
            {ALL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {AUDIT_STATUS_LABELS[st].en}
              </option>
            ))}
          </select>
        </div>
        <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={missingLogoOnly}
            onChange={(e) => {
              setMissingLogoOnly(e.target.checked);
              setPage(1);
            }}
            className="accent-amber-500"
          />
          Missing logo only
        </label>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {itemsData?.items.map((item) => {
            const isEditing = editingId === item.id && editDraft;
            return (
              <div key={item.id} className="py-3 space-y-2">
                {isEditing ? (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-900/70 p-3 rounded-lg border border-amber-500/30">
                    <input
                      value={editDraft.title}
                      onChange={(e) => setEditDraft({ ...editDraft, title: e.target.value })}
                      placeholder="Official Name"
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      value={editDraft.country}
                      onChange={(e) => setEditDraft({ ...editDraft, country: e.target.value })}
                      placeholder="Country"
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={editDraft.auditStatus}
                      onChange={(e) => setEditDraft({ ...editDraft, auditStatus: e.target.value as MediaAuditStatus })}
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    >
                      {ALL_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {AUDIT_STATUS_LABELS[st].en}
                        </option>
                      ))}
                    </select>
                    <input
                      value={editDraft.thumbnailUrl}
                      onChange={(e) => setEditDraft({ ...editDraft, thumbnailUrl: e.target.value })}
                      placeholder="Official Logo HTTPS URL"
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      value={editDraft.playbackUrl}
                      onChange={(e) => setEditDraft({ ...editDraft, playbackUrl: e.target.value })}
                      placeholder="Stream URL"
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      value={editDraft.sourceUrl}
                      onChange={(e) => setEditDraft({ ...editDraft, sourceUrl: e.target.value })}
                      placeholder="Official Website URL"
                      className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                    />
                    <div className="md:col-span-3 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setEditDraft(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(runningAction)}
                        onClick={saveEdit}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded bg-emerald-600 text-white text-xs font-semibold"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Save Repair
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded object-cover bg-slate-800 shrink-0"
                        />
                      ) : (
                        <span className="w-8 h-8 rounded bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-[10px] font-bold text-slate-500 shrink-0">
                          {item.domain.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          {countryToFlag(item.country)} {item.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          <span className={`font-semibold ${statusTone(item.auditStatus)}`}>
                            {AUDIT_STATUS_LABELS[item.auditStatus || 'UNDER_INVESTIGATION'].en}
                          </span>
                          {' · '}
                          {item.domain} · {item.country}
                          {item.responseTimeMs ? ` · probe ${item.responseTimeMs}ms` : ''}
                          {item.startupTimeMs ? ` · start ${(item.startupTimeMs / 1000).toFixed(2)}s` : ''}
                          {(item.interruptionCount ?? 0) > 0 ? ` · ${item.interruptionCount} stalls` : ''}
                          {item.lastVerifiedAt ? ` · ok ${new Date(item.lastVerifiedAt).toLocaleDateString()}` : ''}
                          {item.faultLayer ? ` · ${FAULT_LAYER_LABELS[item.faultLayer].en}` : ''}
                          {item.failureReason ? ` · ${item.failureReason}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.sourceUrl && (
                        <a
                          href={item.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open official source"
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-500"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => startEdit(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-amber-500"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      {isOwner && (
                        <button
                          type="button"
                          disabled={Boolean(runningAction)}
                          onClick={() => deleteItem(item)}
                          aria-label={`Delete ${item.title}`}
                          className="p-1.5 rounded border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {itemsData && itemsData.totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 text-xs">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums text-slate-500">
              Page {page} / {itemsData.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= itemsData.totalPages}
              onClick={() => setPage((p) => Math.min(itemsData.totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

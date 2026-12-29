import { Calendar, CheckCircle2, ExternalLink, Globe2, MapPin, Play, RefreshCw, ShieldCheck, Table2, Ticket, Trophy, Tv, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { regionLabel } from '../i18n/translations.ts';
import type { EventTicketItem, LanguageCode, MediaRegion, SportsFixture, SportsStanding, UniverseItem, UserProfile } from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';
import { OfficialServicesPanel } from './OfficialServicesPanel.tsx';

interface SportsUniverseViewProps {
  mode: 'football' | 'sports';
  lang: LanguageCode;
  user?: UserProfile | null;
  onOpenAuth?: () => void;
  onNotify?: (msg: string) => void;
  onPlayUniverseItem: (item: UniverseItem) => Promise<void>;
}

const OTHER_SPORTS_TABS = [
  { id: 'all', en: 'All Sports', ar: 'جميع الرياضات' },
  { id: 'basketball', en: 'Basketball', ar: 'كرة السلة' },
  { id: 'cricket', en: 'Cricket', ar: 'الكريكيت' },
  { id: 'tennis', en: 'Tennis', ar: 'التنس' },
  { id: 'volleyball', en: 'Volleyball', ar: 'الكرة الطائرة' },
  { id: 'rugby', en: 'Rugby', ar: 'الرجبي' },
  { id: 'boxing_mma', en: 'Boxing & MMA / Wrestling', ar: 'الملاكمة والفنون القتالية' },
  { id: 'formula1', en: 'Formula 1 & Motorsport', ar: 'فورمولا 1 والسباقات' },
  { id: 'golf', en: 'Golf & Cycling', ar: 'الجولف والدراجات' },
  { id: 'athletics', en: 'Athletics & Swimming', ar: 'ألعاب القوى والسباحة' },
  { id: 'esports', en: 'Esports', ar: 'الرياضات الإلكترونية' },
];

const FOOTBALL_LEAGUES = [
  { slug: 'all', en: 'All Leagues', ar: 'جميع الدوريات' },
  { slug: 'eng.1', en: 'Premier League', ar: 'الدوري الإنجليزي' },
  { slug: 'esp.1', en: 'La Liga', ar: 'الدوري الإسباني' },
  { slug: 'ger.1', en: 'Bundesliga', ar: 'الدوري الألماني' },
  { slug: 'ita.1', en: 'Serie A', ar: 'الدوري الإيطالي' },
  { slug: 'fra.1', en: 'Ligue 1', ar: 'الدوري الفرنسي' },
  { slug: 'uefa.champions', en: 'UEFA Champions League', ar: 'دوري أبطال أوروبا' },
  { slug: 'ksa.1', en: 'Saudi Pro League', ar: 'دوري روشن السعودي' },
  { slug: 'egy.1', en: 'Egyptian Premier League', ar: 'الدوري المصري الممتاز' },
];

const AFRICAN_COUNTRIES_FOOTBALL = [
  'Pan-African',
  'South Sudan',
  'Uganda',
  'Kenya',
  'Egypt',
  'Nigeria',
  'Ghana',
  'Morocco',
  'South Africa',
  'Tanzania',
];

export const SportsUniverseView: React.FC<SportsUniverseViewProps> = ({
  mode,
  lang,
  user,
  onOpenAuth,
  onNotify,
  onPlayUniverseItem,
}) => {
  const [selectedSport, setSelectedSport] = useState(mode === 'football' ? 'football' : 'all');
  const [viewTab, setViewTab] = useState<'fixtures' | 'standings'>('fixtures');
  const [leagueFilter, setLeagueFilter] = useState('all');
  const [competitionScope, setCompetitionScope] = useState<'all' | 'club' | 'national' | 'international'>('all');
  const [serviceSearch, setServiceSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'scheduled' | 'finished'>('all');
  const [regionFilter, setRegionFilter] = useState<MediaRegion | 'all'>('all');
  const [countryFilter, setCountryFilter] = useState('');
  const [fixtures, setFixtures] = useState<SportsFixture[]>([]);
  const [standings, setStandings] = useState<SportsStanding[]>([]);
  const [coverage, setCoverage] = useState<UniverseItem[]>([]);
  const [tickets, setTickets] = useState<EventTicketItem[]>([]);
  const [selectedMatch, setSelectedMatch] = useState<SportsFixture | null>(null);
  const [reservedCodes, setReservedCodes] = useState<Record<string, string>>({});
  const [lastUpdatedAt, setLastUpdatedAt] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setSelectedSport(mode === 'football' ? 'football' : 'all');
    setViewTab('fixtures');
    setLeagueFilter('all');
    setCompetitionScope('all');
    setServiceSearch('');
    setStatusFilter('all');
    setRegionFilter('all');
    setCountryFilter('');
  }, [mode]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      setRefreshTick((n) => n + 1);
    }, 60_000);
    return () => clearInterval(timer);
  }, [autoRefresh]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    params.set('sport', mode === 'football' ? 'football' : selectedSport);
    if (mode === 'football' && leagueFilter !== 'all') params.set('league', leagueFilter);
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (regionFilter !== 'all') params.set('region', regionFilter);
    if (countryFilter) params.set('country', countryFilter);

    Promise.all([
      apiRequest<{
        fixtures: SportsFixture[];
        standings?: SportsStanding[];
        coverage: UniverseItem[];
        lastUpdatedAt?: string;
      }>(`/api/universe/sports?${params}`),
      apiRequest<{ tickets: EventTicketItem[] }>('/api/universe/events/tickets').catch(() => ({ tickets: [] })),
    ])
      .then(([res, tktRes]) => {
        if (active) {
          setFixtures(res.fixtures || []);
          setStandings(res.standings || []);
          setCoverage(res.coverage || []);
          setLastUpdatedAt(res.lastUpdatedAt || new Date().toISOString());
          setTickets(tktRes.tickets || []);
        }
      })
      .catch(() => {
        if (active) {
          setFixtures([]);
          setStandings([]);
          setCoverage([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mode, selectedSport, leagueFilter, statusFilter, regionFilter, countryFilter, refreshTick]);

  const groupedStandings = useMemo(() => {
    const map = new Map<string, { leagueName: string; country: string; rows: SportsStanding[] }>();
    for (const row of standings) {
      const existing = map.get(row.leagueSlug);
      if (existing) {
        existing.rows.push(row);
      } else {
        map.set(row.leagueSlug, { leagueName: row.leagueName, country: row.country, rows: [row] });
      }
    }
    return Array.from(map.entries());
  }, [standings]);

  const filteredFixtures = useMemo(() => {
    if (mode !== 'football' || competitionScope === 'all') return fixtures;
    return fixtures.filter((f) => {
      const hay = `${f.leagueName} ${f.country} ${f.homeTeam} ${f.awayTeam}`.toLowerCase();
      const isNational =
        /world cup|nations|afcon|euro\b|copa america|qualifier|international|friendly|national/i.test(hay);
      const isInternational =
        /champions league|europa|conference|caf|afc|fifa|international|world cup|afcon/i.test(hay);
      if (competitionScope === 'national') return isNational;
      if (competitionScope === 'international') return isInternational;
      return !isNational; // club competitions
    });
  }, [fixtures, mode, competitionScope]);

  const filteredCoverage = useMemo(() => {
    if (!serviceSearch.trim()) return coverage;
    const q = serviceSearch.toLowerCase();
    return coverage.filter((c) =>
      `${c.title} ${c.summary} ${c.sourceProvider} ${c.creatorOrPublisher}`.toLowerCase().includes(q),
    );
  }, [coverage, serviceSearch]);

  const handleReserveTicket = async (tkt: EventTicketItem) => {
    if (!user) {
      onOpenAuth?.();
      return;
    }
    try {
      const res = await apiRequest<{ ok: boolean; reservationCode: string; remaining: number }>(
        `/api/universe/events/tickets/${encodeURIComponent(tkt.id)}/reserve`,
        { method: 'POST' },
      );
      setReservedCodes((prev) => ({ ...prev, [tkt.id]: res.reservationCode }));
      setTickets((prev) =>
        prev.map((item) => (item.id === tkt.id ? { ...item, availableCount: res.remaining } : item)),
      );
      onNotify?.(
        lang === 'ar'
          ? `تم تأكيد حجز التذكرة: ${res.reservationCode}`
          : `Event pass reserved! Code: ${res.reservationCode}`,
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Reservation failed');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Trophy className="w-5 h-5 text-amber-500 shrink-0" />
              <h2 className="text-xl md:text-2xl font-display font-bold text-slate-900 dark:text-white">
                {mode === 'football'
                  ? lang === 'ar'
                    ? 'مركز كرة القدم العالمية والأفريقية'
                    : 'ONE JUNUBI International Football Centre'
                  : lang === 'ar'
                    ? 'جميع الرياضات العالمية والبطولات'
                    : 'All International Sports Hub'}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {mode === 'football'
                ? lang === 'ar'
                  ? 'البطولات الأفريقية والعربية والأوروبية والآسيوية والدولية · النتائج المباشرة · جداول الترتيب · جهات البث والتذاكر'
                  : 'FIFA · CAF · UEFA · Arab & Domestic Leagues · Live Scores, Match Viewing Guide, League Standings & Authorized Ticketing'
                : lang === 'ar'
                  ? 'كرة السلة · الكريكيت · التنس · الكرة الطائرة · الرجبي · الملاكمة · فورمولا 1 · ألعاب القوى · الجولف · الرياضات الإلكترونية'
                  : 'Basketball · Cricket · Tennis · Volleyball · Rugby · Boxing & MMA · Formula 1 · Athletics · Golf · Esports'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              {lang === 'ar' ? 'بيانات رياضية رسمية' : 'Official Sports Data · Non-Gambling'}
            </span>

            <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="accent-amber-500"
              />
              {lang === 'ar' ? 'تحديث تلقائي (60 ث)' : 'Auto-Refresh (60s)'}
            </label>

            <button
              type="button"
              onClick={() => setRefreshTick((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200 hover:border-amber-500"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {lang === 'ar' ? 'تحديث الآن' : 'Refresh Now'}
            </button>
          </div>
        </div>

        {lastUpdatedAt && (
          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            {lang === 'ar' ? 'آخر تحديث:' : 'Last updated:'} {new Date(lastUpdatedAt).toLocaleString()}
          </p>
        )}

        {mode === 'sports' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {OTHER_SPORTS_TABS.map((sp) => (
              <button
                key={sp.id}
                type="button"
                onClick={() => setSelectedSport(sp.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  selectedSport === sp.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {lang === 'ar' ? sp.ar : sp.en}
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewTab('fixtures')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    viewTab === 'fixtures'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Trophy className="w-3.5 h-3.5" />
                  {lang === 'ar' ? 'النتائج والمباريات' : 'Live Scores & Fixtures'}
                </button>
                <button
                  type="button"
                  onClick={() => setViewTab('standings')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    viewTab === 'standings'
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" />
                  {lang === 'ar' ? 'جداول ترتيب الدوريات' : 'League Standings & Tables'}
                  {standings.length > 0 && (
                    <span className="font-mono text-[11px] opacity-80">({groupedStandings.length})</span>
                  )}
                </button>
              </div>

              <select
                aria-label={lang === 'ar' ? 'اختيار الدوري' : 'Select football league'}
                value={leagueFilter}
                onChange={(e) => setLeagueFilter(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200"
              >
                {FOOTBALL_LEAGUES.map((lg) => (
                  <option key={lg.slug} value={lg.slug}>
                    {lang === 'ar' ? lg.ar : lg.en}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', en: 'All Football', ar: 'جميع المباريات' },
                  { id: 'club', en: 'Club Competitions', ar: 'بطولات الأندية' },
                  { id: 'national', en: 'National Teams', ar: 'المنتخبات الوطنية' },
                  { id: 'international', en: 'International', ar: 'البطولات الدولية' },
                ] as const
              ).map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => setCompetitionScope(sc.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
                    competitionScope === sc.id
                      ? 'bg-emerald-600 text-white font-semibold'
                      : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {lang === 'ar' ? sc.ar : sc.en}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  'all',
                  'africa',
                  'south_sudan',
                  'arabic',
                  'europe',
                  'asia',
                  'north_america',
                  'south_america',
                  'oceania',
                  'international',
                ] as const
              ).map((reg) => (
                <button
                  key={reg}
                  type="button"
                  onClick={() => {
                    setRegionFilter(reg);
                    setCountryFilter('');
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    regionFilter === reg && !countryFilter
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {regionLabel(lang, reg)}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <Globe2 className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="font-medium text-slate-600 dark:text-slate-300">
                {lang === 'ar' ? 'كرة القدم الأفريقية حسب الدولة:' : 'African Football Countries:'}
              </span>
              {AFRICAN_COUNTRIES_FOOTBALL.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCountryFilter(countryFilter === c ? '' : c)}
                  className={`px-2 py-0.5 rounded text-xs transition-colors ${
                    countryFilter === c
                      ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-amber-500'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}

        {(mode === 'sports' || viewTab === 'fixtures') && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            {(
              [
                { id: 'all', en: 'All Matches & Events', ar: 'جميع المباريات' },
                { id: 'live', en: 'Live Now', ar: 'جارية الآن' },
                { id: 'scheduled', en: 'Upcoming Fixtures', ar: 'المباريات القادمة' },
                { id: 'finished', en: 'Completed Results', ar: 'النتائج المنتهية' },
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setStatusFilter(st.id)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  statusFilter === st.id
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-950 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {lang === 'ar' ? st.ar : st.en}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* League Standings View (Football) */}
      {mode === 'football' && viewTab === 'standings' ? (
        <section className="space-y-4">
          {loading ? (
            <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'جارٍ تحميل جداول الترتيب...' : 'Loading league standings...'}
            </div>
          ) : groupedStandings.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500 space-y-2">
              <p>
                {lang === 'ar'
                  ? 'لا توجد جداول ترتيب مخزنة لهذا الدوري حالياً. قم بتشغيل مزامنة ESPN في استوديو المالك لجلب الترتيب المباشر.'
                  : 'No standings data synced for this league yet. Run the ESPN Sports sync in Owner Studio to populate live league tables.'}
              </p>
            </div>
          ) : (
            groupedStandings.map(([slug, group]) => (
              <div
                key={slug}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-hidden"
              >
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    {group.leagueName} <span className="text-xs font-normal text-slate-500">· {group.country}</span>
                  </h3>
                  <span className="text-xs font-mono text-slate-500">{group.rows.length} clubs</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="p-2.5 text-start w-10">#</th>
                        <th className="p-2.5 text-start">{lang === 'ar' ? 'الفريق' : 'Club'}</th>
                        <th className="p-2.5 text-end font-mono">P</th>
                        <th className="p-2.5 text-end font-mono">W</th>
                        <th className="p-2.5 text-end font-mono">D</th>
                        <th className="p-2.5 text-end font-mono">L</th>
                        <th className="p-2.5 text-end font-mono">GD</th>
                        <th className="p-2.5 text-end font-mono font-bold">Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {group.rows.map((row) => (
                        <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                          <td className="p-2.5 font-mono tabular-nums text-slate-500">{row.rank}</td>
                          <td className="p-2.5 font-semibold text-slate-900 dark:text-white">
                            <div className="flex items-center gap-2">
                              {row.teamLogo && (
                                <img
                                  src={row.teamLogo}
                                  alt={row.teamName}
                                  className="w-5 h-5 object-contain shrink-0"
                                  loading="lazy"
                                />
                              )}
                              <span>{row.teamName}</span>
                            </div>
                          </td>
                          <td className="p-2.5 text-end font-mono tabular-nums">{row.played}</td>
                          <td className="p-2.5 text-end font-mono tabular-nums">{row.won}</td>
                          <td className="p-2.5 text-end font-mono tabular-nums">{row.drawn}</td>
                          <td className="p-2.5 text-end font-mono tabular-nums">{row.lost}</td>
                          <td className="p-2.5 text-end font-mono tabular-nums">
                            {row.goalDiff > 0 ? `+${row.goalDiff}` : row.goalDiff}
                          </td>
                          <td className="p-2.5 text-end font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400">
                            {row.points}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </section>
      ) : (
        /* Live Fixtures / Scoreboard Table */
        <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'النتائج والجدول الزمني وجهات البث المعتمدة' : 'Scores, Fixtures & Official Broadcasters'}
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredFixtures.length} {lang === 'ar' ? 'مباراة' : 'entries'}
            </span>
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {lang === 'ar' ? 'جارٍ تحميل البيانات الرياضية...' : 'Loading live sports scoreboards...'}
            </div>
          ) : filteredFixtures.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              {lang === 'ar'
                ? 'لا توجد مباريات مطابقة للفلتر الحالي. يمكنك تحديث المزودين من لوحة المالك.'
                : 'No fixtures match this filter right now. Try switching status or running sports provider sync in Owner Studio.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredFixtures.map((f) => (
                <div
                  key={f.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                >
                  <div className="min-w-[220px] flex-1 space-y-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-amber-600 dark:text-amber-400">{f.leagueName}</span>
                      <span aria-hidden="true">·</span>
                      <span>{f.country}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          f.status === 'live'
                            ? 'text-red-500'
                            : f.status === 'finished'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {f.statusDetail || f.status.toUpperCase()}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-sm font-display font-bold text-slate-900 dark:text-white">
                      <span>{f.homeTeam}</span>
                      <span className="font-mono tabular-nums px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-amber-600 dark:text-amber-400">
                        {f.homeScore} : {f.awayScore}
                      </span>
                      <span>{f.awayTeam}</span>
                    </div>

                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {new Date(f.kickoffAt).toLocaleString()}
                      {f.venue ? ` · ${f.venue}` : ''}
                      {` · ${f.sourceProvider}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedMatch(f)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400"
                    >
                      <Tv className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'عرض المباراة والبث' : 'Match View'}</span>
                    </button>

                    {f.broadcasterUrl && (
                      <a
                        href={f.broadcasterUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold hover:border-amber-500"
                      >
                        <span>{f.broadcasterName}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Authorized Tickets & Matchday Passes */}
      {tickets.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Ticket className="w-4 h-4 text-amber-500" />
                {lang === 'ar' ? 'التذاكر الرسمية وحجوزات الفعاليات الرياضية' : 'Official Matchday Tickets & Community Event Passes'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar'
                  ? 'بوابات التذاكر المعتمدة من الاتحادات أو الحجز المباشر لفعاليات ONE JUNUBI.'
                  : 'Authorized federation box offices and direct ONE JUNUBI community event reservations (zero resale or betting links).'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {tickets.map((tkt) => {
              const code = reservedCodes[tkt.id];
              return (
                <div
                  key={tkt.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4 flex flex-col justify-between gap-3 text-xs"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-600 dark:text-amber-400">{tkt.priceLabel}</span>
                      <span className="font-mono text-[11px] text-slate-500">{tkt.country}</span>
                    </div>
                    <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                      {lang === 'ar' ? tkt.eventTitleAr || tkt.eventTitle : tkt.eventTitle}
                    </h4>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <Calendar className="w-3 h-3 text-amber-500 shrink-0" />
                      <span>{tkt.eventDate}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 text-amber-500 shrink-0" />
                      <span>{tkt.venue}</span>
                    </p>
                  </div>

                  {code ? (
                    <div className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-3 py-2 text-emerald-700 dark:text-emerald-300 font-mono font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Pass: {code}</span>
                    </div>
                  ) : tkt.ticketStatus === 'one_junubi_reservation' ? (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <span className="font-mono text-[11px] text-slate-500">{tkt.availableCount} passes left</span>
                      <button
                        type="button"
                        disabled={tkt.availableCount <= 0}
                        onClick={() => handleReserveTicket(tkt)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 disabled:opacity-40"
                      >
                        {lang === 'ar' ? 'احجز مجاناً' : 'Reserve Pass'}
                      </button>
                    </div>
                  ) : tkt.officialTicketUrl ? (
                    <a
                      href={tkt.officialTicketUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-semibold hover:bg-slate-800"
                    >
                      <span>{lang === 'ar' ? 'بوابة التذاكر الرسمية' : 'Official Box Office'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Official Sports & Entertainment Services Hub */}
      <OfficialServicesPanel
        lang={lang}
        onFilterService={(q) => {
          setServiceSearch((prev) => (prev === q ? '' : q));
          document.getElementById('oj-sports-coverage')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      />

      {/* Related Sports Video & News Coverage */}
      {filteredCoverage.length > 0 && (
        <section id="oj-sports-coverage" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
              {lang === 'ar' ? 'التغطية الإخبارية والفيديوهات المعتمدة' : 'Match Reports & Authorized Coverage'}
              {serviceSearch && <span className="text-xs font-normal text-amber-500"> · {serviceSearch}</span>}
            </h3>
            {serviceSearch && (
              <button
                type="button"
                onClick={() => setServiceSearch('')}
                className="text-xs underline text-slate-500 hover:text-amber-500"
              >
                {lang === 'ar' ? 'إزالة التصفية' : 'Clear service filter'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredCoverage.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <p className="text-xs text-amber-600 dark:text-amber-400 font-semibold">
                    {item.subCategory} · {item.country}
                  </p>
                  <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white line-clamp-2">
                    {lang === 'ar' ? item.titleAr : item.title}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                    {lang === 'ar' ? item.summaryAr : item.summary}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  {item.isPlayable ? (
                    <button
                      type="button"
                      onClick={() => onPlayUniverseItem(item)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {lang === 'ar' ? 'تشغيل الفيديو' : 'Play Video'}
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">{item.sourceProvider}</span>
                  )}
                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:text-amber-500"
                  >
                    <span>{lang === 'ar' ? 'المصدر' : 'Source'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Interactive Match Viewing & Broadcast Modal */}
      {selectedMatch && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedMatch.homeTeam} vs ${selectedMatch.awayTeam}`}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                  {selectedMatch.leagueName} · {selectedMatch.country}
                </p>
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white mt-0.5">
                  {selectedMatch.homeTeam} vs {selectedMatch.awayTeam}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMatch(null)}
                aria-label="Close match viewing dialog"
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-950 text-white p-5 flex items-center justify-between gap-4">
              <div className="text-center flex-1">
                <p className="font-display font-bold text-sm">{selectedMatch.homeTeam}</p>
              </div>
              <div className="text-center px-4">
                <p className="font-mono text-2xl font-extrabold text-amber-400 tabular-nums">
                  {selectedMatch.homeScore} : {selectedMatch.awayScore}
                </p>
                <p className="text-[11px] text-slate-400 mt-1">{selectedMatch.statusDetail || selectedMatch.status}</p>
              </div>
              <div className="text-center flex-1">
                <p className="font-display font-bold text-sm">{selectedMatch.awayTeam}</p>
              </div>
            </div>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <p>
                <strong>{lang === 'ar' ? 'موعد المباراة:' : 'Kickoff:'}</strong>{' '}
                {new Date(selectedMatch.kickoffAt).toLocaleString()}
              </p>
              {selectedMatch.venue && (
                <p>
                  <strong>{lang === 'ar' ? 'الملعب:' : 'Venue:'}</strong> {selectedMatch.venue}
                </p>
              )}
              <p>
                <strong>{lang === 'ar' ? 'الناقل الرسمي المعتمد:' : 'Authorized Broadcaster:'}</strong>{' '}
                {selectedMatch.broadcasterName} ({selectedMatch.sourceProvider})
              </p>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {lang === 'ar'
                  ? 'تعرض ONE JUNUBI روابط البث الرسمية والنتائج الموثوقة فقط بدون أي روابط غير قانونية أو مراهنات.'
                  : 'ONE JUNUBI links exclusively to authorized rights holders and official league match centres — never pirated streams or betting sites.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {selectedMatch.broadcasterUrl && (
                <a
                  href={selectedMatch.broadcasterUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  {lang === 'ar' ? 'فتح البث / المركز الرسمي' : 'Watch on Official Broadcaster'}
                </a>
              )}
              <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                  `${selectedMatch.homeTeam} vs ${selectedMatch.awayTeam} official highlights`,
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:border-amber-500"
              >
                <Play className="w-3.5 h-3.5 text-red-500" />
                {lang === 'ar' ? 'الملخصات الرسمية' : 'Official Match Highlights'}
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

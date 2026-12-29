import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

interface BeinChannelDef {
  externalId: string;
  domain: 'tv' | 'football' | 'sports' | 'movie' | 'series';
  subCategory: string;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  language: string;
  sourceUrl: string;
  playbackUrl?: string;
  playbackKind: 'hls' | 'external';
  isLive: boolean;
  auditStatus: 'EXTERNAL_PLAYER_REQUIRED' | 'OFFICIAL_WEBSITE_AVAILABLE' | 'UNDER_INVESTIGATION';
  streamHealth: 'external_only' | 'untested';
  requiresSubscription: boolean;
  isFeatured?: boolean;
  watchProviders: string[];
}

const BEIN_MENA_AR = 'https://www.beinsports.com/ar-mena/';
const BEIN_MENA_EN = 'https://www.beinsports.com/en-mena/';
const BEIN_FR = 'https://www.beinsports.com/fr/';
const BEIN_TOD = 'https://www.tod.tv/en';
const BEIN_MOVIES_SITE = 'https://www.bein.com/en/entertainment/';

/**
 * Authentic, legally compliant beIN SPORTS official directory.
 *
 * CRITICAL INTEGRITY RULE:
 * - Never invent fake free streams or bypass DRM/subscription walls.
 * - Paid/encrypted beIN channels are explicitly labeled as requiring an active
 *   official subscription and point to the authorized broadcaster portal.
 * - Free ad-supported FAST channels (beIN SPORTS XTRA) retain their existing
 *   verified HLS entries without duplication.
 */
const BEIN_CHANNELS: BeinChannelDef[] = [
  {
    externalId: 'bein-official-news-ar',
    domain: 'sports',
    subCategory: 'beIN SPORTS Official',
    title: 'beIN SPORTS NEWS',
    titleAr: 'بي إن سبورتس الإخبارية',
    summary:
      'Official 24/7 Arabic sports news service covering football, basketball, tennis and MENA championships. Watch via official beIN SPORTS MENA portal or official YouTube channel.',
    summaryAr:
      'القناة الإخبارية الرياضية الرسمية على مدار الساعة لتغطية كرة القدم وكرة السلة والتنس والبطولات الإقليمية عبر بوابة beIN الرسمية.',
    language: 'Arabic',
    sourceUrl: BEIN_MENA_AR,
    playbackKind: 'external',
    isLive: false,
    auditStatus: 'OFFICIAL_WEBSITE_AVAILABLE',
    streamHealth: 'external_only',
    requiresSubscription: false,
    isFeatured: true,
    watchProviders: ['beIN SPORTS Official', 'beIN CONNECT'],
  },
  ...Array.from({ length: 9 }, (_, i): BeinChannelDef => {
    const n = i + 1;
    const focusMap: Record<number, { en: string; ar: string }> = {
      1: { en: 'Premier League, UEFA Champions League & flagship live matches', ar: 'الدوري الإنجليزي ودوري أبطال أوروبا والمباريات الرئيسية' },
      2: { en: 'Premier League, La Liga & European league coverage', ar: 'تغطية الدوري الإنجليزي والإسباني والدوريات الأوروبية' },
      3: { en: 'La Liga, UEFA competitions & live studio analysis', ar: 'الدوري الإسباني وبطولات أوروبا والاستوديو التحليلي' },
      4: { en: 'Ligue 1, UEFA Europa League & live international fixtures', ar: 'الدوري الفرنسي والدوري الأوروبي والمواجهات الدولية' },
      5: { en: 'CAF Champions League, African football & major qualifiers', ar: 'دوري أبطال أفريقيا والبطولات الأفريقية والتصفيات' },
      6: { en: 'CAF Confederation Cup, AFC & regional tournaments', ar: 'الكونفدرالية الأفريقية ودوري أبطال آسيا والبطولات الإقليمية' },
      7: { en: 'Tennis Grand Slams, motorsport & multi-sport events', ar: 'بطولات التنس الكبرى ورياضة المحركات والأحداث المتعددة' },
      8: { en: 'Basketball, handball, volleyball & live championships', ar: 'كرة السلة واليد والطائرة والبطولات المباشرة' },
      9: { en: 'Additional live sports feeds during peak matchdays', ar: 'تغطيات مباشرة إضافية في أيام المباريات المزدحمة' },
    };
    return {
      externalId: `bein-sports-${n}-ar`,
      domain: 'football',
      subCategory: 'beIN SPORTS Official',
      title: `beIN SPORTS ${n}`,
      titleAr: `بي إن سبورتس ${n}`,
      summary: `Official MENA subscription channel (Arabic commentary). ${focusMap[n].en}. Subscription required via beIN CONNECT / TOD.`,
      summaryAr: `قناة اشتراك رسمية في الشرق الأوسط وشمال أفريقيا (تعليق عربي). ${focusMap[n].ar}. تتطلب اشتراكاً رسمياً عبر beIN CONNECT أو TOD.`,
      language: 'Arabic',
      sourceUrl: BEIN_MENA_AR,
      playbackKind: 'external',
      isLive: false,
      auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
      streamHealth: 'external_only',
      requiresSubscription: true,
      isFeatured: n <= 4,
      watchProviders: ['beIN CONNECT (Subscription)', 'TOD (Subscription)'],
    };
  }),
  ...[1, 2, 3].map((n): BeinChannelDef => ({
    externalId: `bein-sports-en-${n}`,
    domain: 'football',
    subCategory: 'beIN SPORTS Official',
    title: `beIN SPORTS English ${n}`,
    titleAr: `بي إن سبورتس الإنجليزية ${n}`,
    summary: `Official MENA English-commentary live sports channel ${n}. Subscription required via authorized beIN CONNECT / TOD player.`,
    summaryAr: `قناة بي إن سبورتس الرسمية بالتعليق الإنجليزي ${n}. تتطلب اشتراكاً رسمياً عبر مشغل beIN CONNECT أو TOD.`,
    language: 'English',
    sourceUrl: BEIN_MENA_EN,
    playbackKind: 'external',
    isLive: false,
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    streamHealth: 'external_only',
    requiresSubscription: true,
    watchProviders: ['beIN CONNECT (Subscription)', 'TOD (Subscription)'],
  })),
  ...[1, 2, 3].map((n): BeinChannelDef => ({
    externalId: `bein-sports-fr-${n}`,
    domain: 'football',
    subCategory: 'beIN SPORTS Official',
    title: `beIN SPORTS French ${n}`,
    titleAr: `بي إن سبورتس الفرنسية ${n}`,
    summary: `Official French-language live sports channel ${n} (Ligue 1, UEFA & international sports). Subscription required on official beIN platform.`,
    summaryAr: `قناة بي إن سبورتس الرسمية باللغة الفرنسية ${n}. تتطلب اشتراكاً رسمياً عبر منصة beIN.`,
    language: 'French',
    sourceUrl: BEIN_FR,
    playbackKind: 'external',
    isLive: false,
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    streamHealth: 'external_only',
    requiresSubscription: true,
    watchProviders: ['beIN SPORTS France (Subscription)'],
  })),
  ...[1, 2, 3, 4].map((n): BeinChannelDef => ({
    externalId: `bein-movies-${n}`,
    domain: 'movie',
    subCategory: 'beIN ENTERTAINMENT Official',
    title: `beIN MOVIES ${n}`,
    titleAr: `بي إن موفيز ${n}`,
    summary: `Official beIN entertainment cinema channel ${n} (Premieres, Action, Drama, Family). Subscription required via beIN / TOD.`,
    summaryAr: `قناة بي إن موفيز الترفيهية الرسمية ${n}. تتطلب اشتراكاً رسمياً عبر beIN أو TOD.`,
    language: 'English / Arabic Subtitles',
    sourceUrl: BEIN_MOVIES_SITE,
    playbackKind: 'external',
    isLive: false,
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    streamHealth: 'external_only',
    requiresSubscription: true,
    watchProviders: ['beIN Entertainment (Subscription)', 'TOD (Subscription)'],
  })),
  ...[1, 2].map((n): BeinChannelDef => ({
    externalId: `bein-series-${n}`,
    domain: 'series',
    subCategory: 'beIN ENTERTAINMENT Official',
    title: `beIN SERIES ${n}`,
    titleAr: `بي إن سيريز ${n}`,
    summary: `Official beIN international drama & television series channel ${n}. Subscription required via beIN / TOD.`,
    summaryAr: `قناة بي إن سيريز الرسمية للمسلسلات العالمية ${n}. تتطلب اشتراكاً رسمياً عبر beIN أو TOD.`,
    language: 'English / Arabic Subtitles',
    sourceUrl: BEIN_MOVIES_SITE,
    playbackKind: 'external',
    isLive: false,
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    streamHealth: 'external_only',
    requiresSubscription: true,
    watchProviders: ['beIN Entertainment (Subscription)', 'TOD (Subscription)'],
  })),
  {
    externalId: 'bein-tod-official-platform',
    domain: 'sports',
    subCategory: 'beIN SPORTS Official',
    title: 'TOD by beIN — Official Streaming Platform',
    titleAr: 'TOD من beIN — منصة البث الرسمية',
    summary:
      'Official MENA OTT streaming app for live beIN SPORTS matches, movies and series. Subscription & DRM-supported official browser/app required (automated HEAD checks return HTTP 403 WAF).',
    summaryAr:
      'منصة البث الرسمية من beIN في الشرق الأوسط وشمال أفريقيا للمباريات والأفلام والمسلسلات. تتطلب اشتراكاً رسمياً ومتصفحاً أو تطبيقاً يدعم DRM.',
    language: 'Arabic / English',
    sourceUrl: BEIN_TOD,
    playbackKind: 'external',
    isLive: false,
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    streamHealth: 'external_only',
    requiresSubscription: true,
    isFeatured: true,
    watchProviders: ['TOD Official App (Subscription)'],
  },
];

export function seedBeinSportsDirectory(db: DatabaseSync): { inserted: number; updated: number } {
  const now = new Date().toISOString();
  let inserted = 0;
  let updated = 0;

  // Clean up any existing beIN XTRA rows so they are consistently grouped under provider metadata
  // without altering their real playable HLS stream URLs.
  db.prepare(`
    UPDATE universe_items
    SET sub_category = CASE WHEN sub_category = '' THEN 'beIN SPORTS Official' ELSE sub_category END,
        creator_or_publisher = 'beIN SPORTS',
        source_provider = CASE WHEN source_provider LIKE '%beIN%' THEN source_provider ELSE 'beIN SPORTS Official' END
    WHERE id IN ('uni-76e49632cb607f2c', 'uni-83aff01d1d6ea4d4')
  `).run();

  // Upgrade the existing MENA portal entry description honestly without inventing fake streams
  db.prepare(`
    UPDATE universe_items
    SET summary = 'Official Middle East & North Africa rights broadcaster for UEFA, CAF, Premier League and beIN entertainment channels. Subscription required for encrypted live match channels via beIN CONNECT or TOD.',
        summary_ar = 'الناقل الرسمي في الشرق الأوسط وشمال أفريقيا لدوري أبطال أوروبا وأفريقيا والدوري الإنجليزي. تتطلب القنوات المشفرة اشتراكاً رسمياً عبر beIN CONNECT أو TOD.',
        audit_status = 'OFFICIAL_WEBSITE_AVAILABLE',
        official_website_status = 'reachable',
        source_provider = 'beIN SPORTS Official',
        updated_at = ?
    WHERE external_id = 'bcast-bein-sports'
  `).run(now);

  const selectByExt = db.prepare('SELECT id FROM universe_items WHERE external_id = ?');
  const insertStmt = db.prepare(`
    INSERT INTO universe_items (
      id, external_id, dedup_hash, domain, media_type, content_format, genres_json,
      age_rating, sub_category, title, title_ar, summary, summary_ar,
      region, country, country_ar, language, creator_or_publisher, source_provider,
      source_url, playback_url, youtube_id, playback_kind, is_playable, is_live,
      stream_health, audit_status, embed_allowed, official_website_status,
      thumbnail_url, published_at, event_date, location_text, watch_providers_json,
      metric_label, metric_value, is_trending, is_featured, is_approved, is_active,
      created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?,
      'All Audiences', ?, ?, ?, ?, ?,
      'arabic', 'Qatar', 'قطر', ?, 'beIN SPORTS', 'beIN SPORTS Official',
      ?, ?, '', ?, ?, ?,
      ?, ?, 0, 'reachable',
      '', ?, '', 'Qatar / MENA', ?,
      ?, NULL, ?, ?, 1, 1,
      ?, ?
    )
  `);

  const updateMetaStmt = db.prepare(`
    UPDATE universe_items
    SET title_ar = ?,
        summary = ?,
        summary_ar = ?,
        language = ?,
        source_provider = 'beIN SPORTS Official',
        sub_category = ?,
        watch_providers_json = ?,
        metric_label = ?,
        audit_status = CASE WHEN audit_status = 'UNDER_INVESTIGATION' THEN ? ELSE audit_status END,
        updated_at = ?
    WHERE id = ?
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const ch of BEIN_CHANNELS) {
      const existing = selectByExt.get(ch.externalId) as { id: string } | undefined;
      const metricLabel = ch.requiresSubscription
        ? 'Subscription Required · Official Portal'
        : 'Official Free Portal';
      const watchJson = JSON.stringify(ch.watchProviders);

      if (existing) {
        updateMetaStmt.run(
          ch.titleAr,
          ch.summary,
          ch.summaryAr,
          ch.language,
          ch.subCategory,
          watchJson,
          metricLabel,
          ch.auditStatus,
          now,
          existing.id,
        );
        updated += 1;
        continue;
      }

      const id = `uni-bein-${crypto.createHash('sha1').update(ch.externalId).digest('hex').slice(0, 12)}`;
      const dedupHash = crypto.createHash('sha256').update(`bein-official::${ch.externalId}`).digest('hex').slice(0, 32);
      const mediaType = ch.domain === 'movie' ? 'movie' : ch.domain === 'series' ? 'series' : 'sport';
      const contentFormat = ch.domain === 'movie' || ch.domain === 'series' ? 'channel' : 'live_channel';
      const genres =
        ch.domain === 'movie'
          ? JSON.stringify(['Cinema', 'Entertainment', 'beIN'])
          : ch.domain === 'series'
            ? JSON.stringify(['Series', 'Drama', 'beIN'])
            : JSON.stringify(['Sports', 'Football', 'beIN']);

      insertStmt.run(
        id,
        ch.externalId,
        dedupHash,
        ch.domain,
        mediaType,
        contentFormat,
        genres,
        ch.subCategory,
        ch.title,
        ch.titleAr,
        ch.summary,
        ch.summaryAr,
        ch.language,
        ch.sourceUrl,
        ch.playbackUrl || '',
        ch.playbackKind,
        ch.playbackUrl ? 1 : 0,
        ch.isLive ? 1 : 0,
        ch.streamHealth,
        ch.auditStatus,
        now,
        watchJson,
        metricLabel,
        ch.isFeatured ? 1 : 0,
        ch.isFeatured ? 1 : 0,
        now,
        now,
      );
      inserted += 1;
    }
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  return { inserted, updated };
}

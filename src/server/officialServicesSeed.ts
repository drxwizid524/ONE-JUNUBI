import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

interface PlatformSeedDef {
  externalId: string;
  domain: 'sports' | 'football' | 'movie' | 'series';
  subCategory: string;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  region: 'arabic' | 'international' | 'africa' | 'europe';
  country: string;
  countryAr: string;
  language: string;
  provider: string;
  sourceUrl: string;
  auditStatus: 'EXTERNAL_PLAYER_REQUIRED' | 'OFFICIAL_WEBSITE_AVAILABLE';
  metricLabel: string;
  watchProviders: string[];
  isFeatured?: boolean;
}

/**
 * Seeds authentic, legally compliant official entertainment & sports service
 * portals (Shahid VIP, FIFA+, UEFA.tv).
 *
 * Strictly NEVER creates fake "Mini Sport" streams or bypasses DRM/subscriptions.
 */
const OFFICIAL_PLATFORMS: PlatformSeedDef[] = [
  {
    externalId: 'official-shahid-vip-mena',
    domain: 'series',
    subCategory: 'Official Streaming Platform',
    title: 'Shahid VIP (MBC Shahid) — Series & Arabic Originals',
    titleAr: 'شاهد VIP (MBC Shahid) — المسلسلات والأعمال الأصلية',
    summary:
      'Official MBC Group streaming service offering Arabic originals, drama series, live MBC TV, and kids entertainment worldwide. Free ad-supported tier available; VIP & Sports require an official subscription via Shahid app/website.',
    summaryAr:
      'منصة MBC الرسمية للمسلسلات والأعمال الأصلية والبث المباشر. تتوفر باقة مجانية بإعلانات، بينما تتطلب باقة VIP والرياضة اشتراكاً رسمياً.',
    region: 'arabic',
    country: 'Saudi Arabia',
    countryAr: 'السعودية',
    language: 'Arabic / English',
    provider: 'MBC Shahid Official',
    sourceUrl: 'https://shahid.mbc.net/',
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    metricLabel: 'Free Tier + VIP Subscription',
    watchProviders: ['Shahid VIP Official App', 'MBC Shahid Web'],
    isFeatured: true,
  },
  {
    externalId: 'official-shahid-vip-movies',
    domain: 'movie',
    subCategory: 'Official Streaming Platform',
    title: 'Shahid VIP Movies — Arabic & International Cinema',
    titleAr: 'أفلام شاهد VIP — السينما العربية والعالمية',
    summary:
      'Official MBC Shahid movie catalogue featuring Arab cinema premieres, Egyptian & Gulf films, family movies and international releases. Subscription required for VIP titles; DRM-protected official app required.',
    summaryAr:
      'مكتبة أفلام شاهد VIP الرسمية للسينما العربية والمصرية والخليجية والعالمية. تتطلب اشتراكاً رسمياً للأعمال الحصرية.',
    region: 'arabic',
    country: 'Saudi Arabia',
    countryAr: 'السعودية',
    language: 'Arabic / English Subtitles',
    provider: 'MBC Shahid Official',
    sourceUrl: 'https://shahid.mbc.net/',
    auditStatus: 'EXTERNAL_PLAYER_REQUIRED',
    metricLabel: 'Subscription Required · Official App',
    watchProviders: ['Shahid VIP Official App'],
    isFeatured: true,
  },
  {
    externalId: 'official-fifa-plus-portal',
    domain: 'football',
    subCategory: 'Official Sports Broadcaster',
    title: 'FIFA+ — Official Global Football Streaming Portal',
    titleAr: 'FIFA+ — منصة الاتحاد الدولي لكرة القدم الرسمية',
    summary:
      'Official FIFA streaming platform providing free World Cup archives, documentaries, international highlights and select live matches where regionally eligible.',
    summaryAr:
      'المنصة الرسمية للاتحاد الدولي لكرة القدم للأرشيف والملخصات ومباريات مختارة مجانية حسب المنطقة.',
    region: 'international',
    country: 'International',
    countryAr: 'دولي',
    language: 'English / Arabic / French / Spanish',
    provider: 'FIFA+ Official',
    sourceUrl: 'https://www.plus.fifa.com/',
    auditStatus: 'OFFICIAL_WEBSITE_AVAILABLE',
    metricLabel: 'Official Free Portal',
    watchProviders: ['FIFA+ Official Web & App'],
    isFeatured: true,
  },
  {
    externalId: 'official-uefa-tv-portal',
    domain: 'football',
    subCategory: 'Official Sports Broadcaster',
    title: 'UEFA.tv — Official European Football Highlights & Live Youth',
    titleAr: 'UEFA.tv — المنصة الرسمية للاتحاد الأوروبي لكرة القدم',
    summary:
      'Official UEFA streaming service featuring free-registration highlights, youth & women’s competitions, futsal, and classic European finals. Live flagship matches remain with local rights holders.',
    summaryAr:
      'منصة الاتحاد الأوروبي الرسمية للملخصات وبطولات الشباب والسيدات وكرة الصالات بتسجيل مجاني.',
    region: 'europe',
    country: 'International',
    countryAr: 'دولي',
    language: 'English / Multi-language',
    provider: 'UEFA.tv Official',
    sourceUrl: 'https://www.uefa.tv/',
    auditStatus: 'OFFICIAL_WEBSITE_AVAILABLE',
    metricLabel: 'Free Registration · Official Portal',
    watchProviders: ['UEFA.tv Official Web & App'],
    isFeatured: true,
  },
];

export function seedOfficialPlatforms(db: DatabaseSync): { inserted: number; updated: number } {
  const now = new Date().toISOString();
  let inserted = 0;
  let updated = 0;

  const findByExt = db.prepare('SELECT id FROM universe_items WHERE external_id = ?');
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
      ?, ?, ?, ?, ?, 'channel', ?,
      'All Audiences', ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, '', '', 'external', 0, 0,
      'external_only', ?, 0, 'reachable',
      '', ?, '', ?, ?,
      ?, NULL, 1, ?, 1, 1,
      ?, ?
    )
  `);

  const updateStmt = db.prepare(`
    UPDATE universe_items
    SET summary = ?, summary_ar = ?, metric_label = ?, source_provider = ?, watch_providers_json = ?, updated_at = ?
    WHERE id = ?
  `);

  db.exec('BEGIN IMMEDIATE;');
  try {
    for (const p of OFFICIAL_PLATFORMS) {
      const existing = findByExt.get(p.externalId) as { id: string } | undefined;
      const watchJson = JSON.stringify(p.watchProviders);
      if (existing) {
        updateStmt.run(p.summary, p.summaryAr, p.metricLabel, p.provider, watchJson, now, existing.id);
        updated += 1;
        continue;
      }
      const id = `uni-svc-${crypto.createHash('sha1').update(p.externalId).digest('hex').slice(0, 12)}`;
      const dedupHash = crypto.createHash('sha256').update(`official-svc::${p.externalId}`).digest('hex').slice(0, 32);
      const mediaType = p.domain === 'movie' ? 'movie' : p.domain === 'series' ? 'series' : 'sport';
      const genres = JSON.stringify([p.domain === 'football' ? 'Football' : p.domain === 'movie' ? 'Cinema' : 'Series', 'Official Platform']);
      insertStmt.run(
        id,
        p.externalId,
        dedupHash,
        p.domain,
        mediaType,
        genres,
        p.subCategory,
        p.title,
        p.titleAr,
        p.summary,
        p.summaryAr,
        p.region,
        p.country,
        p.countryAr,
        p.language,
        p.provider,
        p.provider,
        p.sourceUrl,
        p.auditStatus,
        now,
        p.country,
        watchJson,
        p.metricLabel,
        p.isFeatured ? 1 : 0,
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

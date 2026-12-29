import type { FaultLayer, MediaAuditStatus, PlaybackKind } from './types.ts';

export const AUDIT_STATUS_LABELS: Record<MediaAuditStatus, { en: string; ar: string; tone: 'emerald' | 'sky' | 'amber' | 'orange' | 'red' | 'slate' | 'violet' }> = {
  VERIFIED_WORKING: { en: 'VERIFIED WORKING', ar: 'موثق ويعمل', tone: 'emerald' },
  OFFICIAL_WEBSITE_AVAILABLE: { en: 'OFFICIAL WEBSITE AVAILABLE', ar: 'الموقع الرسمي متاح', tone: 'sky' },
  EXTERNAL_PLAYER_REQUIRED: { en: 'EXTERNAL PLAYER REQUIRED', ar: 'يتطلب مشغلاً خارجياً', tone: 'violet' },
  TEMPORARILY_UNAVAILABLE: { en: 'TEMPORARILY UNAVAILABLE', ar: 'غير متاح مؤقتاً', tone: 'amber' },
  STREAM_ERROR: { en: 'STREAM ERROR', ar: 'خطأ في البث', tone: 'orange' },
  OFFLINE: { en: 'OFFLINE', ar: 'متوقف / غير متصل', tone: 'red' },
  UNDER_INVESTIGATION: { en: 'UNDER INVESTIGATION', ar: 'قيد الفحص', tone: 'slate' },
  DUPLICATE: { en: 'DUPLICATE', ar: 'سجل مكرر', tone: 'slate' },
};

export const FAULT_LAYER_LABELS: Record<Exclude<FaultLayer, ''>, { en: string; ar: string }> = {
  one_junubi_app: { en: 'ONE JUNUBI Application', ar: 'تطبيق ONE JUNUBI' },
  database: { en: 'Database', ar: 'قاعدة البيانات' },
  internet_connectivity: { en: 'Internet Connectivity', ar: 'اتصال الإنترنت' },
  external_broadcaster: { en: 'External Broadcaster', ar: 'المصدر الخارجي / القناة' },
  browser_embed_restriction: { en: 'Browser / Embedding Restriction', ar: 'قيود المتصفح أو التضمين' },
};

export function normalizeAuditTitle(title: string): string {
  return (title || '')
    .toLowerCase()
    .replace(/\((?:\d{3,4}p|hd|fhd|uhd|4k|sd|live|official|geo-blocked|not 24\/7)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\b(hd|fhd|uhd|4k|sd|tv channel|official stream|live stream|official live)\b/gi, '')
    .replace(/\s+\b(live|stream|official)\b$/gi, '')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim();
}

export function classifyFaultLayer(params: {
  httpStatus?: number | null;
  errorMessage?: string;
  contentType?: string;
  embedAllowed?: boolean;
  isOfflineNavigator?: boolean;
}): FaultLayer {
  if (params.isOfflineNavigator) return 'internet_connectivity';
  if (params.embedAllowed === false) return 'browser_embed_restriction';
  const msg = (params.errorMessage || '').toLowerCase();
  if (msg.includes('sqlite') || msg.includes('database')) return 'database';
  if (msg.includes('cors') || msg.includes('x-frame-options') || msg.includes('frame-ancestors') || msg.includes('notallowederror')) {
    return 'browser_embed_restriction';
  }
  if (
    msg.includes('enotfound') ||
    msg.includes('networkerror') ||
    msg.includes('failed to fetch') ||
    msg.includes('econnreset') ||
    msg.includes('dns')
  ) {
    return 'external_broadcaster';
  }
  if (params.httpStatus === 401 || params.httpStatus === 403 || params.httpStatus === 451) {
    return 'browser_embed_restriction';
  }
  if (params.httpStatus && params.httpStatus >= 400) {
    return 'external_broadcaster';
  }
  if (msg.includes('timeout') || msg.includes('abort')) {
    return 'external_broadcaster';
  }
  return 'external_broadcaster';
}

export function deriveAuditStatus(params: {
  streamHealth?: string;
  playbackKind?: PlaybackKind | string;
  playbackUrl?: string;
  sourceUrl?: string;
  isPlayable?: boolean;
  embedAllowed?: boolean;
  httpStatus?: number | null;
  failureReason?: string;
  officialWebsiteStatus?: string;
  duplicateOfId?: string;
  lastVerifiedAt?: string | null;
}): MediaAuditStatus {
  if (params.duplicateOfId || params.streamHealth === 'duplicate') {
    return 'DUPLICATE';
  }
  if (params.streamHealth === 'retired') {
    return 'OFFLINE';
  }
  const hasStream = Boolean((params.playbackUrl || '').trim());
  const kind = params.playbackKind || 'external';

  // External-only listings MUST NEVER be classified as VERIFIED_WORKING streams
  if (!hasStream || kind === 'external') {
    if (params.embedAllowed === false) return 'EXTERNAL_PLAYER_REQUIRED';
    if (params.officialWebsiteStatus === 'reachable') return 'OFFICIAL_WEBSITE_AVAILABLE';
    if (params.sourceUrl && params.sourceUrl.startsWith('http')) {
      return params.officialWebsiteStatus === 'unreachable' ? 'OFFLINE' : 'OFFICIAL_WEBSITE_AVAILABLE';
    }
    return 'UNDER_INVESTIGATION';
  }

  if (kind === 'youtube') {
    if (params.embedAllowed === false) return 'EXTERNAL_PLAYER_REQUIRED';
    if (params.streamHealth === 'verified' && params.lastVerifiedAt) return 'VERIFIED_WORKING';
    return 'EXTERNAL_PLAYER_REQUIRED';
  }

  if (params.streamHealth === 'verified') {
    // Only count as VERIFIED_WORKING if explicitly live-checked; otherwise keep UNDER_INVESTIGATION
    return params.lastVerifiedAt ? 'VERIFIED_WORKING' : 'UNDER_INVESTIGATION';
  }
  if (params.streamHealth === 'intermittent') {
    return 'TEMPORARILY_UNAVAILABLE';
  }
  if (params.streamHealth === 'failed') {
    const reason = (params.failureReason || '').toLowerCase();
    if (params.httpStatus === 404 || params.httpStatus === 410 || reason.includes('404') || reason.includes('410') || reason.includes('enotfound')) {
      return 'OFFLINE';
    }
    if (params.httpStatus === 403 || params.httpStatus === 401 || reason.includes('cors') || reason.includes('403') || reason.includes('401')) {
      return 'EXTERNAL_PLAYER_REQUIRED';
    }
    if (params.httpStatus && params.httpStatus >= 500) {
      return 'TEMPORARILY_UNAVAILABLE';
    }
    return 'STREAM_ERROR';
  }
  return 'UNDER_INVESTIGATION';
}

export function shouldSkipProbeCooldown(
  lastCheckedAt: string | null | undefined,
  consecutiveFailures: number,
  nowMs = Date.now(),
): boolean {
  if (!lastCheckedAt || consecutiveFailures <= 0) return false;
  const checkedMs = Date.parse(lastCheckedAt);
  if (!Number.isFinite(checkedMs)) return false;
  // Exponential backoff capped at 6 hours so dead broadcasters are never hammered repeatedly
  const cooldownMinutes = Math.min(360, 15 * Math.pow(2, Math.max(0, consecutiveFailures - 1)));
  return nowMs - checkedMs < cooldownMinutes * 60_000;
}

const COUNTRY_ISO_MAP: Record<string, string> = {
  'south sudan': 'SS',
  sudan: 'SD',
  egypt: 'EG',
  kenya: 'KE',
  uganda: 'UG',
  tanzania: 'TZ',
  ethiopia: 'ET',
  nigeria: 'NG',
  ghana: 'GH',
  morocco: 'MA',
  algeria: 'DZ',
  tunisia: 'TN',
  libya: 'LY',
  'south africa': 'ZA',
  senegal: 'SN',
  cameroon: 'CM',
  rwanda: 'RW',
  congo: 'CD',
  somalia: 'SO',
  eritrea: 'ER',
  'saudi arabia': 'SA',
  qatar: 'QA',
  uae: 'AE',
  'united arab emirates': 'AE',
  jordan: 'JO',
  lebanon: 'LB',
  iraq: 'IQ',
  syria: 'SY',
  kuwait: 'KW',
  bahrain: 'BH',
  oman: 'OM',
  palestine: 'PS',
  yemen: 'YE',
  'united kingdom': 'GB',
  uk: 'GB',
  france: 'FR',
  germany: 'DE',
  italy: 'IT',
  spain: 'ES',
  netherlands: 'NL',
  turkey: 'TR',
  russia: 'RU',
  switzerland: 'CH',
  belgium: 'BE',
  portugal: 'PT',
  sweden: 'SE',
  poland: 'PL',
  greece: 'GR',
  'united states': 'US',
  usa: 'US',
  canada: 'CA',
  brazil: 'BR',
  argentina: 'AR',
  mexico: 'MX',
  colombia: 'CO',
  chile: 'CL',
  india: 'IN',
  pakistan: 'PK',
  china: 'CN',
  japan: 'JP',
  'south korea': 'KR',
  indonesia: 'ID',
  malaysia: 'MY',
  thailand: 'TH',
  iran: 'IR',
  bangladesh: 'BD',
  philippines: 'PH',
  australia: 'AU',
  'new zealand': 'NZ',
};

export function countryToFlag(country: string): string {
  const key = (country || '').trim().toLowerCase();
  const iso = COUNTRY_ISO_MAP[key];
  if (!iso || iso.length !== 2) return '🌍';
  const base = 127397;
  return String.fromCodePoint(iso.charCodeAt(0) + base, iso.charCodeAt(1) + base);
}

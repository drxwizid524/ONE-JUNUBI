export type LanguageCode = 'en' | 'ar';
export type ThemeMode = 'dark' | 'light';
export type UserRole = 'user' | 'creator' | 'editor' | 'moderator' | 'admin' | 'owner';

export type MediaCategory =
  | 'tv'
  | 'radio'
  | 'movie'
  | 'series'
  | 'music'
  | 'podcast'
  | 'sports'
  | 'event'
  | 'news'
  | 'youtube_channel'
  | 'youtube_video';

export type MediaRegion =
  | 'south_sudan'
  | 'africa'
  | 'arabic'
  | 'europe'
  | 'asia'
  | 'north_america'
  | 'south_america'
  | 'oceania'
  | 'international';

export type PlaybackKind = 'hls' | 'audio' | 'mp4' | 'youtube' | 'external';
export type PermissionStatus = 'DISCOVERABLE' | 'EMBEDDABLE' | 'PLAYABLE' | 'LICENSED';

export interface MediaItem {
  id: string;
  title: string;
  titleAr: string;
  category: MediaCategory;
  region: MediaRegion;
  country: string;
  countryAr: string;
  language: string;
  artistOrHost: string;
  description: string;
  descriptionAr: string;
  streamUrl: string;
  fallbackUrl: string;
  youtubeId: string;
  playbackKind: PlaybackKind;
  providerName: string;
  isLive: boolean;
  isVip: boolean;
  isFeatured: boolean;
  isActive: boolean;
  viewsCount: number;
  createdAt: string;
  permissionStatus?: PermissionStatus;
  lastCheckedAt?: string | null;
  alternativeStreamUrl?: string;
  subtitlesUrl?: string;
  isDownloadable?: boolean;
  downloadLicenseNote?: string;
  seriesId?: string;
  currentSeason?: number;
  currentEpisode?: number;
  thumbnailUrl?: string;
  contentFormat?: ContentFormat;
}

export interface ContinueWatchingItem {
  mediaId: string;
  title: string;
  titleAr: string;
  category: MediaCategory;
  region: MediaRegion;
  country: string;
  countryAr: string;
  providerName: string;
  thumbnailUrl?: string;
  playbackKind: PlaybackKind;
  streamUrl: string;
  fallbackUrl: string;
  youtubeId: string;
  description: string;
  descriptionAr: string;
  language: string;
  artistOrHost: string;
  progressSeconds: number;
  durationSeconds: number;
  percent: number;
  updatedAt: string;
}

export interface CategoryRecord {
  id: string;
  slug: string;
  nameEn: string;
  nameAr: string;
  kind: 'video' | 'music' | 'directory';
  sortOrder: number;
  isActive: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: UserRole;
  isVip: boolean;
  isPrivate: boolean;
  isSuspended: boolean;
  avatarUrl: string;
  bio: string;
  country: string;
  preferredLanguage: LanguageCode;
  preferredTheme: ThemeMode;
  linkedProviders: string[];
  emailVerified?: boolean;
  mfaEnabled?: boolean;
  createdAt: string;
}

export interface PublicCreator {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isVip: boolean;
  isPrivate: boolean;
  avatarUrl: string;
  bio: string;
  country: string;
  followersCount: number;
  followStatus?: 'none' | 'pending' | 'accepted';
}

export interface CommunityPage {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  category: string;
  region: MediaRegion;
  country: string;
  description: string;
  descriptionAr: string;
  ownerId: string;
  ownerName?: string;
  isPrivate: boolean;
  isActive: boolean;
  followersCount: number;
  followStatus?: 'none' | 'pending' | 'accepted';
  createdAt: string;
}

export interface PostItem {
  id: string;
  authorId: string;
  authorName: string;
  authorUsername: string;
  authorRole: UserRole;
  authorAvatar: string;
  pageId: string | null;
  pageName?: string | null;
  kind: 'post' | 'photo' | 'video' | 'story';
  content: string;
  mediaUrl: string;
  mediaType: 'none' | 'image' | 'video' | 'audio';
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  viewerHasLiked: boolean;
  viewerHasSaved: boolean;
  isHidden: boolean;
  createdAt: string;
  expiresAt: string | null;
}

export interface CommentItem {
  id: string;
  postId: string | null;
  mediaId: string | null;
  parentId?: string | null;
  authorId: string;
  authorName: string;
  authorUsername: string;
  content: string;
  isHidden: boolean;
  createdAt: string;
}

export interface FollowRequestItem {
  id: string;
  followerId: string;
  followerName: string;
  followerUsername: string;
  targetType: 'user' | 'page';
  targetId: string;
  targetName: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string | null;
  kind: string;
  title: string;
  titleAr: string;
  body: string;
  bodyAr: string;
  targetType: string | null;
  targetId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AnnouncementItem {
  id: string;
  title: string;
  titleAr: string;
  body: string;
  bodyAr: string;
  kind: 'announcement' | 'ad' | 'event';
  linkUrl: string;
  imageUrl?: string;
  isActive: boolean;
  createdAt: string;
}

export interface VipPlan {
  id: string;
  name: string;
  nameAr: string;
  priceLabel: string;
  billingCycle: string;
  features: string[];
  isActive: boolean;
}

export interface CompanyInfo {
  platformName: string;
  sloganEn: string;
  sloganAr: string;
  aboutEn: string;
  aboutAr: string;
  contactEmail: string;
  contactPhone?: string;
  whatsapp?: string;
  headquarters: string;
  copyrightText: string;
}

export interface PlatformSettings {
  defaultLanguage: LanguageCode;
  defaultTheme: ThemeMode;
  allowPublicRegistration: boolean;
  offlineSyncEnabled: boolean;
  autoBackupIntervalHours: number;
  featuredHeroMediaId: string;
  showCommunityStories: boolean;
  showAnnouncementsBar: boolean;
}

export interface OAuthProviderStatus {
  provider: 'google' | 'facebook' | 'tiktok' | 'instagram';
  label: string;
  configured: boolean;
  requiredEnvVars: string[];
  callbackPath: string;
  requirementsNote: string;
}

export interface BackupSnapshotMeta {
  id: string;
  filename: string;
  sha256: string;
  recordCount: number;
  createdBy: string;
  createdAt: string;
  kind: 'auto' | 'manual' | 'restore' | 'pre-migration';
}

export interface IntegrityReport {
  ok: boolean;
  sqliteIntegrity: string;
  checkedAt: string;
  counts: {
    users: number;
    mediaItems: number;
    communityPages: number;
    posts: number;
    comments: number;
    follows: number;
    notifications: number;
    backups: number;
  };
  orphanedRecords: number;
  latestBackupValid: boolean | null;
}

export interface SearchResultsBundle {
  query: string;
  totalCount: number;
  tvChannels: MediaItem[];
  radioStations: MediaItem[];
  countries: { country: string; countryAr: string; region: MediaRegion; count: number }[];
  movies: MediaItem[];
  series: MediaItem[];
  music: MediaItem[];
  artists: { name: string; count: number; sampleMediaId: string }[];
  youtubeChannels: MediaItem[];
  youtubeVideos: MediaItem[];
  podcasts: MediaItem[];
  sports: MediaItem[];
  liveEvents: MediaItem[];
  news: MediaItem[];
  creators: PublicCreator[];
  communityPages: CommunityPage[];
}

export type UniverseDomain =
  | 'tv'
  | 'radio'
  | 'movie'
  | 'series'
  | 'music'
  | 'podcast'
  | 'video'
  | 'football'
  | 'sports'
  | 'news'
  | 'tech'
  | 'business'
  | 'event'
  | 'creator'
  | 'company';

export type MediaClassificationType =
  | 'TV_CHANNEL'
  | 'RADIO'
  | 'MOVIE'
  | 'SERIES'
  | 'EPISODE'
  | 'MUSIC'
  | 'MUSIC_VIDEO'
  | 'PODCAST'
  | 'SPORTS_EVENT'
  | 'SPORTS_VIDEO'
  | 'LIVE_EVENT'
  | 'YOUTUBE_VIDEO'
  | 'DOCUMENTARY'
  | 'KIDS_CONTENT';

export type ContentFormat =
  | 'full_feature'
  | 'trailer'
  | 'live_stream'
  | 'clip'
  | 'directory_only';

export type ProviderStatus = 'connected' | 'degraded' | 'disabled' | 'awaiting_key';

export interface ProviderRegistryRecord {
  slug: string;
  name: string;
  adapterType: string;
  domain: UniverseDomain | 'multi';
  baseUrl: string;
  requiresKey: boolean;
  keyEnvVars: string[];
  hasStoredSecret: boolean;
  secretHint: string;
  isEnabled: boolean;
  isApproved: boolean;
  status: ProviderStatus;
  lastSyncAt: string | null;
  lastError: string | null;
  retryCount: number;
  itemsIndexed: number;
  quotaUsed: number;
  quotaLimit: number;
}

export type MediaAuditStatus =
  | 'VERIFIED_WORKING'
  | 'OFFICIAL_WEBSITE_AVAILABLE'
  | 'EXTERNAL_PLAYER_REQUIRED'
  | 'TEMPORARILY_UNAVAILABLE'
  | 'STREAM_ERROR'
  | 'OFFLINE'
  | 'UNDER_INVESTIGATION'
  | 'DUPLICATE';

export type FaultLayer =
  | 'one_junubi_app'
  | 'database'
  | 'internet_connectivity'
  | 'external_broadcaster'
  | 'browser_embed_restriction'
  | '';

export interface UniverseItem {
  id: string;
  externalId: string;
  dedupHash: string;
  domain: UniverseDomain;
  mediaType?: MediaClassificationType;
  contentFormat?: ContentFormat;
  genres?: string[];
  releaseYear?: number | null;
  ageRating?: string;
  castOrDirector?: string;
  subCategory: string;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  region: MediaRegion;
  country: string;
  countryAr: string;
  language: string;
  creatorOrPublisher: string;
  sourceProvider: string;
  sourceUrl: string;
  playbackUrl: string;
  youtubeId: string;
  playbackKind: PlaybackKind;
  isPlayable: boolean;
  isLive: boolean;
  streamHealth: 'verified' | 'intermittent' | 'untested' | 'failed' | 'external_only' | 'duplicate' | 'retired';
  auditStatus?: MediaAuditStatus;
  responseTimeMs?: number | null;
  startupTimeMs?: number | null;
  interruptionCount?: number;
  embedAllowed?: boolean;
  faultLayer?: FaultLayer;
  consecutiveFailures?: number;
  lastVerifiedAt?: string | null;
  duplicateOfId?: string;
  officialWebsiteStatus?: string;
  lastCheckedAt?: string | null;
  failureReason?: string;
  alternativeStreamUrl?: string;
  subtitlesUrl?: string;
  isDownloadable?: boolean;
  permissionStatus?: PermissionStatus;
  thumbnailUrl: string;
  publishedAt: string;
  eventDate: string;
  locationText: string;
  watchProviders: string[];
  metricLabel: string;
  metricValue: number | null;
  isTrending: boolean;
  isFeatured: boolean;
  isApproved: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MediaAuditCategoryReport {
  group: 'tv' | 'radio' | 'movie_series' | 'sports' | 'other' | 'total';
  labelEn: string;
  labelAr: string;
  total: number;
  verifiedWorking: number;
  officialWebsiteAvailable: number;
  externalPlayerRequired: number;
  temporarilyUnavailable: number;
  streamError: number;
  offline: number;
  underInvestigation: number;
  duplicate: number;
  missingLogos: number;
  missingDescriptions: number;
  avgResponseTimeMs: number | null;
}

export interface ProviderHealthStat {
  providerSlug: string;
  avgResponseTimeMs: number | null;
  lastResponseTimeMs: number | null;
  avgStartupTimeMs?: number | null;
  lastStartupTimeMs?: number | null;
  interruptionCount?: number;
  playbackSamplesCount?: number;
  totalChecks: number;
  successCount: number;
  failureCount: number;
  timeoutMs: number;
  cooldownUntil: string | null;
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastErrorMessage: string;
  faultLayer: FaultLayer;
  updatedAt: string;
}

export interface MediaAuditRunRecord {
  id: string;
  scope: string;
  checkedCount: number;
  verifiedCount: number;
  websiteOnlyCount: number;
  externalRequiredCount: number;
  unavailableCount: number;
  errorCount: number;
  offlineCount: number;
  duplicatesDetected: number;
  logosRepaired: number;
  avgResponseTimeMs: number | null;
  durationMs: number;
  startedAt: string;
  finishedAt: string;
}

export interface MediaAuditSummaryResponse {
  generatedAt: string;
  totalRecords: number;
  curatedMediaCount: number;
  uniqueRecords: number;
  countriesCount: number;
  avgStartupTimeMs?: number | null;
  totalInterruptions?: number;
  slowProvidersCount?: number;
  countries?: string[];
  providers?: string[];
  categories: MediaAuditCategoryReport[];
  providerHealth: ProviderHealthStat[];
  faultBreakdown: { faultLayer: string; label: string; count: number }[];
  recentRuns: MediaAuditRunRecord[];
}

export interface ArtistProfile {
  id: string;
  slug: string;
  name: string;
  stageName: string;
  roleType: 'musician' | 'comedian' | 'actor' | 'producer' | 'dj' | 'creator' | 'broadcaster';
  country: string;
  region: MediaRegion;
  bio: string;
  bioAr: string;
  avatarUrl: string;
  socialLinks: {
    youtube?: string;
    facebook?: string;
    tiktok?: string;
    instagram?: string;
    website?: string;
  };
  latestRelease: string;
  verificationStatus: 'verified' | 'official_channel' | 'candidate_unverified';
  categoryTags: string[];
  isFeatured: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SeriesEpisode {
  id: string;
  seriesId: string;
  externalId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  airDate: string;
  runtimeMinutes: number | null;
  summary: string;
  streamOrSourceUrl: string;
  playbackKind: PlaybackKind;
  thumbnailUrl: string;
  updatedAt: string;
}

export interface CompanySocialAccount {
  id: string;
  platform: 'youtube' | 'facebook' | 'tiktok' | 'whatsapp' | 'instagram';
  handle: string;
  displayName: string;
  officialUrl: string;
  channelId: string;
  connectionStatus: 'rss_connected' | 'oauth_connected' | 'direct_contact' | 'awaiting_oauth_app' | 'awaiting_profile_link' | 'error';
  syncError: string;
  lastSyncAt: string | null;
  itemsSynced: number;
  notes: string;
}

export type CompanySocialCategory =
  | 'Music'
  | 'Comedy'
  | 'Entertainment'
  | 'News'
  | 'Events'
  | 'Artists'
  | 'Promotions'
  | 'Company Updates'
  | 'Interviews'
  | 'Announcements';

export interface CompanySocialPost {
  id: string;
  platform: 'youtube' | 'facebook' | 'tiktok' | 'whatsapp' | 'instagram' | 'one_junubi';
  accountId: string;
  externalId: string;
  category: CompanySocialCategory;
  title: string;
  titleAr: string;
  summary: string;
  summaryAr: string;
  mediaUrl: string;
  playbackUrl: string;
  youtubeId: string;
  thumbnailUrl: string;
  status: 'published' | 'draft';
  isFeatured: boolean;
  publishedAt: string;
  createdAt: string;
}

export interface CategoryStatRow {
  key: string;
  labelEn: string;
  labelAr: string;
  total: number;
  visible: number;
  verifiedWorking: number;
  intermittent?: number;
  externalOnly: number;
  untested: number;
  failed: number;
}

export interface UniverseStatsSummary {
  generatedAt: string;
  totalCountries: number;
  fullMoviesCount: number;
  movieTrailersCount: number;
  seriesCount: number;
  seriesEpisodesCount: number;
  kidsContentCount: number;
  artistsCount: number;
  verifiedArtistsCount: number;
  liveEventsCount: number;
  companySocialPostsCount: number;
  southSudanRadioCount: number;
  southSudanTvCount: number;
  categories: CategoryStatRow[];
}

export interface SportsFixture {
  id: string;
  externalId: string;
  sport: string;
  leagueSlug: string;
  leagueName: string;
  region: MediaRegion;
  country: string;
  homeTeam: string;
  awayTeam: string;
  homeScore: string;
  awayScore: string;
  status: 'scheduled' | 'live' | 'finished';
  statusDetail: string;
  kickoffAt: string;
  venue: string;
  broadcasterName: string;
  broadcasterUrl: string;
  isStreamAvailable: boolean;
  sourceProvider: string;
  updatedAt: string;
}

export interface SportsStanding {
  id: string;
  leagueSlug: string;
  leagueName: string;
  region: MediaRegion;
  country: string;
  rank: number;
  teamName: string;
  teamLogo: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  updatedAt: string;
}

export interface SyncLogEntry {
  id: string;
  providerSlug: string;
  startedAt: string;
  finishedAt: string;
  status: 'ok' | 'partial' | 'error';
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  dedupedCount: number;
  errorMessage: string;
}

export interface CountryDirectoryEntry {
  code: string;
  nameEn: string;
  nameAr: string;
  region: MediaRegion;
  isActive: boolean;
  featuredOrder: number;
}

export interface PaginatedUniverseResponse {
  items: UniverseItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  availableCountries: string[];
  availableLanguages: string[];
  availableProviders: string[];
}

export interface UserSessionItem {
  id: string;
  userId: string;
  userAgent: string;
  ipAddress: string;
  createdAt: string;
  lastActiveAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent?: boolean;
}

export interface AuditLogItem {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  status: 'ok' | 'denied' | 'alert';
  detail: string;
  ipAddress: string;
  createdAt: string;
}

export interface BackupAlertItem {
  id: string;
  kind: 'failure' | 'integrity_warning' | 'recovery' | 'encrypted_export';
  message: string;
  createdAt: string;
  resolved: boolean;
}

export interface EncryptedBackupEnvelope {
  format: 'ONE_JUNUBI_ENC_V1';
  algorithm: 'aes-256-gcm';
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  plainSha256: string;
  createdAt: string;
  createdBy: string;
  recordCount: number;
}

export interface ContactMessageItem {
  id: string;
  senderName: string;
  senderEmail: string;
  topic: 'general' | 'support' | 'bug_report' | 'artist_submission' | 'partnership' | 'security';
  subject: string;
  message: string;
  status: 'new' | 'in_review' | 'resolved';
  userId: string | null;
  createdAt: string;
}

export interface EventTicketItem {
  id: string;
  eventTitle: string;
  eventTitleAr: string;
  eventDate: string;
  venue: string;
  country: string;
  category: 'music' | 'sports' | 'culture' | 'community';
  ticketStatus: 'official_partner' | 'one_junubi_reservation' | 'external_box_office';
  priceLabel: string;
  officialTicketUrl: string;
  availableCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface OfficialAnthemConfig {
  title: string;
  titleAr: string;
  artist: string;
  summary: string;
  summaryAr: string;
  audioOrVideoUrl: string;
  playbackKind: 'audio' | 'mp4' | 'youtube';
  youtubeId: string;
  posterUrl: string;
  isDownloadable: boolean;
  updatedAt: string;
}

export interface MessagingDeliveryStatus {
  email: {
    configured: boolean;
    provider: 'smtp' | 'resend' | 'not_configured';
    isProductionDelivery: boolean;
    modeLabel: string;
    requiredEnvVars: string[];
    note: string;
  };
  sms: {
    configured: boolean;
    provider: 'not_configured' | 'twilio_env_present_unwired';
    isProductionDelivery: boolean;
    modeLabel: string;
    requiredEnvVars: string[];
    note: string;
  };
}


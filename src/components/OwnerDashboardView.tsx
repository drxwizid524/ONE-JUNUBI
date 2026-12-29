import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Edit2,
  Globe2,
  Inbox,
  KeyRound,
  Lock,
  Megaphone,
  Mic2,
  Music,
  Plus,
  RefreshCw,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type {
  AnnouncementItem,
  ArtistProfile,
  AuditLogItem,
  BackupAlertItem,
  BackupSnapshotMeta,
  CategoryRecord,
  CommunityPage,
  CompanyInfo,
  CompanySocialAccount,
  CompanySocialCategory,
  CompanySocialPost,
  ContactMessageItem,
  ContentFormat,
  CountryDirectoryEntry,
  EncryptedBackupEnvelope,
  IntegrityReport,
  LanguageCode,
  MediaCategory,
  MediaItem,
  MediaRegion,
  MessagingDeliveryStatus,
  OAuthProviderStatus,
  OfficialAnthemConfig,
  PlatformSettings,
  ProviderRegistryRecord,
  SyncLogEntry,
  UniverseDomain,
  UniverseItem,
  UniverseStatsSummary,
  UserProfile,
  UserRole,
  VipPlan,
} from '../shared/types.ts';
import { apiRequest, setMemorySessionToken } from '../utils/apiClient.ts';
import { LiveStatsBar } from './LiveStatsBar.tsx';
import { MediaAuditDashboard } from './MediaAuditDashboard.tsx';

interface OwnerDashboardViewProps {
  lang: LanguageCode;
  user: UserProfile | null;
  ownerClaimed: boolean;
  ownerPasscodeConfigured: boolean;
  settings: PlatformSettings;
  company: CompanyInfo;
  onUserUpdated: (u: UserProfile) => void;
  onRefreshBootstrap: () => Promise<void>;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

interface OwnerStateResponse {
  allMedia: MediaItem[];
  allUsers: UserProfile[];
  allCategories: CategoryRecord[];
  allAnnouncements: AnnouncementItem[];
  allPages: CommunityPage[];
  reports: { id: string; reporter_username: string; target_type: string; target_id: string; reason: string; status: string; created_at: string }[];
  recentComments: { id: string; authorName: string; authorUsername: string; content: string; isHidden: boolean; createdAt: string }[];
  vipPlans: VipPlan[];
  analytics: {
    totalMedia: number;
    activeMedia: number;
    totalUsers: number;
    vipUsers: number;
    totalViews: number;
    totalLikes: number;
    totalComments: number;
    totalPosts: number;
    playsTotal?: number;
    searchesTotal?: number;
    topDomains?: { domain: string; count: number }[];
    topCountries?: { country: string; count: number }[];
  };
  integrity: IntegrityReport;
  backups: BackupSnapshotMeta[];
  backupAlerts?: BackupAlertItem[];
  auditLogs?: AuditLogItem[];
  contactMessages?: ContactMessageItem[];
  officialAnthem?: OfficialAnthemConfig;
  oauthProviders: OAuthProviderStatus[];
  messagingStatus?: MessagingDeliveryStatus;
}

interface OwnerUniverseStateResponse {
  providers: ProviderRegistryRecord[];
  syncLogs: SyncLogEntry[];
  countries: CountryDirectoryEntry[];
  failedStreams: UniverseItem[];
  latestUniverse: UniverseItem[];
  artists: ArtistProfile[];
  companySocialAccounts: CompanySocialAccount[];
  companySocialPosts: CompanySocialPost[];
  universeStats?: UniverseStatsSummary;
  stats: {
    totalUniverse: number;
    playableCount: number;
    failedCount: number;
    fixturesCount: number;
  };
}

interface BackupRestoreVerificationReport {
  ok: boolean;
  checkedAt: string;
  archiveSha256: string;
  exportedRecords: number;
  restoredRecords: number;
  tableCounts: Record<string, { source: number; restored: number }>;
  error?: string;
}

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  lang,
  user,
  ownerClaimed,
  ownerPasscodeConfigured,
  settings,
  company,
  onUserUpdated,
  onRefreshBootstrap,
  onOpenAuth,
  onNotify,
}) => {
  const [ownerTab, setOwnerTab] = useState<
    | 'overview'
    | 'engine'
    | 'audit'
    | 'artists'
    | 'company_social'
    | 'media'
    | 'categories'
    | 'community'
    | 'announcements'
    | 'moderation'
    | 'inbox'
    | 'security'
    | 'settings'
    | 'backups'
  >('overview');
  const [state, setState] = useState<OwnerStateResponse | null>(null);
  const [universeState, setUniverseState] = useState<OwnerUniverseStateResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncingSlug, setSyncingSlug] = useState<string | null>(null);
  const [healthChecking, setHealthChecking] = useState(false);
  const [claimPasscode, setClaimPasscode] = useState('');
  const [probeResults, setProbeResults] = useState<Record<string, string>>({});

  // Encrypted backup passphrase & restore state
  const [backupPassphrase, setBackupPassphrase] = useState('');

  // Official Anthem editor state
  const [anthemForm, setAnthemForm] = useState<OfficialAnthemConfig>({
    title: 'ONE JUNUBI — Official Anthem',
    titleAr: 'النشيد الرسمي لمنصة ون جنوبي',
    artist: 'ONE JUNUBI Official Sound · Cairo & Juba',
    summary: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
    summaryAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
    audioOrVideoUrl: '/assets/aistudio/ONE_JUNUBI_9204ddf5.mp3',
    playbackKind: 'audio',
    youtubeId: '',
    posterUrl: '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png',
    isDownloadable: false,
    updatedAt: '',
  });

  // Event ticket publisher state
  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketVenue, setTicketVenue] = useState('');
  const [ticketDate, setTicketDate] = useState('');
  const [ticketCountry, setTicketCountry] = useState('South Sudan');
  const [ticketPrice, setTicketPrice] = useState('Community RSVP');
  const [ticketUrl, setTicketUrl] = useState('');
  const [ticketQty, setTicketQty] = useState('50');

  // Universe inline edit modal
  const [editingUniverseItem, setEditingUniverseItem] = useState<UniverseItem | null>(null);

  // Artists CRUD state
  const [editingArtistId, setEditingArtistId] = useState<string | null>(null);
  const [artName, setArtName] = useState('');
  const [artStageName, setArtStageName] = useState('');
  const [artRole, setArtRole] = useState<ArtistProfile['roleType']>('musician');
  const [artCountry, setArtCountry] = useState('South Sudan');
  const [artBio, setArtBio] = useState('');
  const [artYoutube, setArtYoutube] = useState('');
  const [artStatus, setArtStatus] = useState<ArtistProfile['verificationStatus']>('verified');

  // ONE JUNUBI Official Social Control Centre state
  const [syncingBrandYt, setSyncingBrandYt] = useState(false);
  const [editingSocialAccountId, setEditingSocialAccountId] = useState<string | null>(null);
  const [socialAccHandle, setSocialAccHandle] = useState('');
  const [socialAccUrl, setSocialAccUrl] = useState('');
  const [socialPostTitle, setSocialPostTitle] = useState('');
  const [socialPostCategory, setSocialPostCategory] = useState<CompanySocialCategory>('Company Updates');
  const [socialPostPlatform, setSocialPostPlatform] = useState<CompanySocialPost['platform']>('one_junubi');
  const [socialPostMediaUrl, setSocialPostMediaUrl] = useState('');
  const [socialPostThumbnailUrl, setSocialPostThumbnailUrl] = useState('');
  const [socialPostSummary, setSocialPostSummary] = useState('');
  const [socialPostStatus, setSocialPostStatus] = useState<'published' | 'draft'>('published');
  const [editingSocialPostId, setEditingSocialPostId] = useState<string | null>(null);
  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);

  // Backup restore dry-run test state
  const [verifyingRestore, setVerifyingRestore] = useState(false);
  const [restoreReport, setRestoreReport] = useState<BackupRestoreVerificationReport | null>(null);

  // Provider encrypted secret form state
  const [editingSecretSlug, setEditingSecretSlug] = useState<string | null>(null);
  const [secretInputs, setSecretInputs] = useState<Record<string, string>>({});

  // Country add form
  const [countryCode, setCountryCode] = useState('');
  const [countryNameEn, setCountryNameEn] = useState('');
  const [countryNameAr, setCountryNameAr] = useState('');
  const [countryRegion, setCountryRegion] = useState<MediaRegion>('africa');
  const [cloudBackup, setCloudBackup] = useState<{
    configured: boolean;
    providerLabel: string;
    bucket: string;
    retentionCount: number;
    missingEnvVars: string[];
    lastUploadAt: string | null;
    lastUploadKey: string | null;
    lastUploadRecords: number | null;
    lastRemoteRestoreTestAt: string | null;
    lastRemoteRestoreOk: boolean | null;
    lastError: string | null;
  } | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);

  // Manual universe entry form
  const [uniTitle, setUniTitle] = useState('');
  const [uniDomain, setUniDomain] = useState<UniverseDomain>('news');
  const [uniCountry, setUniCountry] = useState('South Sudan');
  const [uniSourceUrl, setUniSourceUrl] = useState('');
  const [uniPlaybackUrl, setUniPlaybackUrl] = useState('');
  const [uniSummary, setUniSummary] = useState('');

  // Media creation / edit form
  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaTitleAr, setMediaTitleAr] = useState('');
  const [mediaCategory, setMediaCategory] = useState<MediaCategory>('tv');
  const [mediaRegion, setMediaRegion] = useState<MediaRegion>('south_sudan');
  const [mediaCountry, setMediaCountry] = useState('South Sudan');
  const [mediaProvider, setMediaProvider] = useState('');
  const [mediaStreamUrl, setMediaStreamUrl] = useState('');
  const [mediaFallbackUrl, setMediaFallbackUrl] = useState('');
  const [mediaYoutubeId, setMediaYoutubeId] = useState('');
  const [mediaThumbnailUrl, setMediaThumbnailUrl] = useState('');
  const [mediaDescription, setMediaDescription] = useState('');
  const [mediaDescriptionAr, setMediaDescriptionAr] = useState('');
  const [mediaIsLive, setMediaIsLive] = useState(true);
  const [mediaIsVip, setMediaIsVip] = useState(false);

  const resetMediaForm = () => {
    setEditingMediaId(null);
    setMediaTitle('');
    setMediaTitleAr('');
    setMediaCategory('tv');
    setMediaRegion('south_sudan');
    setMediaCountry('South Sudan');
    setMediaProvider('');
    setMediaStreamUrl('');
    setMediaFallbackUrl('');
    setMediaYoutubeId('');
    setMediaThumbnailUrl('');
    setMediaDescription('');
    setMediaDescriptionAr('');
    setMediaIsLive(true);
    setMediaIsVip(false);
  };

  const handleStartEditMedia = (item: MediaItem) => {
    setEditingMediaId(item.id);
    setMediaTitle(item.title);
    setMediaTitleAr(item.titleAr);
    setMediaCategory(item.category);
    setMediaRegion(item.region);
    setMediaCountry(item.country);
    setMediaProvider(item.providerName);
    setMediaStreamUrl(item.streamUrl);
    setMediaFallbackUrl(item.fallbackUrl);
    setMediaYoutubeId(item.youtubeId);
    setMediaThumbnailUrl(item.thumbnailUrl || '');
    setMediaDescription(item.description || '');
    setMediaDescriptionAr(item.descriptionAr || '');
    setMediaIsLive(item.isLive);
    setMediaIsVip(item.isVip);
  };

  // Category form
  const [catSlug, setCatSlug] = useState('');
  const [catNameEn, setCatNameEn] = useState('');
  const [catNameAr, setCatNameAr] = useState('');
  const [catKind, setCatKind] = useState<'video' | 'music' | 'directory'>('video');

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annTitleAr, setAnnTitleAr] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annKind, setAnnKind] = useState<'announcement' | 'ad' | 'event'>('announcement');
  const [annImageUrl, setAnnImageUrl] = useState('');

  // Editable Settings & Company
  const [editSettings, setEditSettings] = useState<PlatformSettings>(settings);
  const [editCompany, setEditCompany] = useState<CompanyInfo>(company);

  useEffect(() => {
    setEditSettings(settings);
    setEditCompany(company);
  }, [settings, company]);

  const isOwnerOrMod = Boolean(user && ['owner', 'admin', 'editor', 'moderator'].includes(user.role));

  const loadOwnerState = async () => {
    if (!isOwnerOrMod) return;
    setLoading(true);
    try {
      const [coreRes, uniRes, cloudRes] = await Promise.all([
        apiRequest<OwnerStateResponse>('/api/owner/state'),
        apiRequest<OwnerUniverseStateResponse>('/api/owner/universe-state').catch(() => null),
        user?.role === 'owner'
          ? apiRequest<{ cloudBackup: NonNullable<typeof cloudBackup> }>('/api/owner/backups/cloud-status').catch(() => null)
          : Promise.resolve(null),
      ]);
      setState(coreRes);
      if (coreRes.officialAnthem) {
        setAnthemForm(coreRes.officialAnthem);
      }
      if (uniRes) setUniverseState(uniRes);
      if (cloudRes?.cloudBackup) setCloudBackup(cloudRes.cloudBackup);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load owner console');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOwnerState();
  }, [user?.id, user?.role]);

  const handleClaimOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ user: UserProfile; sessionToken: string }>('/api/owner/claim', {
        method: 'POST',
        body: JSON.stringify({ passcode: claimPasscode }),
      });
      setMemorySessionToken(res.sessionToken);
      onUserUpdated(res.user);
      await onRefreshBootstrap();
      onNotify(lang === 'ar' ? 'تم تفعيل صلاحيات المالك بنجاح' : 'Owner permissions activated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Claim failed');
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-8 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-amber-500 mx-auto" />
        <h2 className="text-xl font-display font-bold text-slate-900 dark:text-white">
          {lang === 'ar' ? 'لوحة تحكم المالك المحمية' : 'Private Owner Management Console'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          {lang === 'ar'
            ? 'يرجى تسجيل الدخول بحساب المالك أو المشرف لإدارة المنصة.'
            : 'Sign in with an Owner account to manage directories, users, announcements, settings, and cloud backups.'}
        </p>
        <button
          type="button"
          onClick={onOpenAuth}
          className="px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
        >
          {lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}
        </button>
      </div>
    );
  }

  if (!isOwnerOrMod) {
    return (
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-8 max-w-lg mx-auto space-y-4">
        <div className="flex items-center gap-2.5 text-amber-500">
          <ShieldCheck className="w-6 h-6" />
          <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white">
            {ownerClaimed
              ? lang === 'ar'
                ? 'صلاحيات المالك مطلوبة'
                : 'Owner Access Verification'
              : lang === 'ar'
                ? 'تفعيل حساب المالك الأول للمنصة'
                : 'First-Run Owner Setup'}
          </h2>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {ownerClaimed
            ? ownerPasscodeConfigured
              ? 'An owner already exists. Enter the configured OWNER_PASSCODE secret to elevate this account.'
              : 'This dashboard is restricted to the verified platform Owner.'
            : 'No owner has claimed this deployment yet. You can claim primary Owner management for your signed-in account now.'}
        </p>
        {(!ownerClaimed || ownerPasscodeConfigured) && (
          <form onSubmit={handleClaimOwner} className="space-y-3">
            {ownerPasscodeConfigured && (
              <input
                type="password"
                value={claimPasscode}
                onChange={(e) => setClaimPasscode(e.target.value)}
                placeholder="OWNER_PASSCODE"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            )}
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400"
            >
              {lang === 'ar' ? 'تأكيد ملكية المنصة' : 'Claim Owner Management Access'}
            </button>
          </form>
        )}
      </div>
    );
  }

  const handleAddOrSaveMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      title: mediaTitle,
      titleAr: mediaTitleAr || mediaTitle,
      category: mediaCategory,
      region: mediaRegion,
      country: mediaCountry,
      countryAr: mediaCountry,
      providerName: mediaProvider || 'ONE JUNUBI',
      streamUrl: mediaStreamUrl,
      fallbackUrl: mediaFallbackUrl,
      youtubeId: mediaYoutubeId,
      thumbnailUrl: mediaThumbnailUrl.trim(),
      description: mediaDescription.trim(),
      descriptionAr: mediaDescriptionAr.trim() || mediaDescription.trim(),
      isLive: mediaIsLive,
      isVip: mediaIsVip,
      isActive: true,
    };
    try {
      if (editingMediaId) {
        await apiRequest(`/api/owner/media/${editingMediaId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/owner/media', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      resetMediaForm();
      await loadOwnerState();
      await onRefreshBootstrap();
      onNotify(
        editingMediaId
          ? lang === 'ar'
            ? 'تم تحديث العنصر الإعلامي ونشره'
            : 'Media record updated live'
          : lang === 'ar'
            ? 'تمت إضافة الوسائط وتحديث المنصة'
            : 'Media published to live platform',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save media');
    }
  };

  const handleToggleMediaField = async (item: MediaItem, field: 'isActive' | 'isVip' | 'isFeatured') => {
    try {
      await apiRequest(`/api/owner/media/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !item[field] }),
      });
      await loadOwnerState();
      await onRefreshBootstrap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleDeleteMedia = async (id: string) => {
    try {
      await apiRequest(`/api/owner/media/${id}`, { method: 'DELETE' });
      await loadOwnerState();
      await onRefreshBootstrap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleProbeStream = async (item: MediaItem) => {
    const targetUrl = item.streamUrl || item.fallbackUrl;
    if (!targetUrl) return;
    setProbeResults((prev) => ({ ...prev, [item.id]: 'Checking...' }));
    try {
      const res = await apiRequest<{ ok: boolean; status: number; contentType?: string; error?: string }>('/api/media/probe', {
        method: 'POST',
        body: JSON.stringify({ url: targetUrl }),
      });
      setProbeResults((prev) => ({
        ...prev,
        [item.id]: res.ok ? `OK (${res.status}) ${res.contentType || ''}` : `HTTP ${res.status} ${res.error || ''}`,
      }));
    } catch (err) {
      setProbeResults((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? err.message : 'Unreachable',
      }));
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/categories', {
        method: 'POST',
        body: JSON.stringify({ slug: catSlug, nameEn: catNameEn, nameAr: catNameAr || catNameEn, kind: catKind }),
      });
      setCatSlug('');
      setCatNameEn('');
      setCatNameAr('');
      await loadOwnerState();
      await onRefreshBootstrap();
      onNotify('Category added');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleAddAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/announcements', {
        method: 'POST',
        body: JSON.stringify({
          title: annTitle,
          titleAr: annTitleAr || annTitle,
          body: annBody,
          kind: annKind,
          imageUrl: annImageUrl.trim(),
        }),
      });
      setAnnTitle('');
      setAnnTitleAr('');
      setAnnBody('');
      setAnnImageUrl('');
      await loadOwnerState();
      await onRefreshBootstrap();
      onNotify('Announcement published to homepage');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleUpdateUser = async (uid: string, patch: { role?: UserRole; isVip?: boolean; isSuspended?: boolean }) => {
    try {
      await apiRequest(`/api/owner/users/${uid}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadOwnerState();
      await onRefreshBootstrap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update user');
    }
  };

  const handleSaveSettingsAndCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/settings', { method: 'PUT', body: JSON.stringify(editSettings) });
      await apiRequest('/api/owner/company', { method: 'PUT', body: JSON.stringify(editCompany) });
      await onRefreshBootstrap();
      onNotify(lang === 'ar' ? 'تم نشر إعدادات المنصة' : 'Platform settings & company info published');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings');
    }
  };

  const handleCreateBackup = async () => {
    try {
      await apiRequest('/api/owner/backups', { method: 'POST' });
      await loadOwnerState();
      onNotify(lang === 'ar' ? 'تم إنشاء نسخة احتياطية سحابية' : 'Backup snapshot created & checksummed');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Backup failed');
    }
  };

  const handleExportBackup = async () => {
    try {
      const archive = await apiRequest<Record<string, unknown>>('/api/owner/backups/export');
      const blob = new Blob([JSON.stringify(archive, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `one-junubi-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await loadOwnerState();
      onNotify(lang === 'ar' ? 'تم تصدير النسخة الاحتياطية' : 'Backup archive downloaded');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const handleRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await apiRequest<{ restoredRecords: number }>('/api/owner/backups/restore', {
        method: 'POST',
        body: JSON.stringify(parsed),
      });
      await loadOwnerState();
      await onRefreshBootstrap();
      onNotify(`Database restored (${res.restoredRecords} records verified).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invalid backup file');
    }
  };

  const handleExportEncryptedBackup = async () => {
    try {
      const res = await apiRequest<{ envelope: EncryptedBackupEnvelope }>('/api/owner/backups/export-encrypted', {
        method: 'POST',
        body: JSON.stringify({ passphrase: backupPassphrase.trim() || undefined }),
      });
      const blob = new Blob([JSON.stringify(res.envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `one-junubi-encrypted-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.ojenc.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      await loadOwnerState();
      onNotify('AES-256-GCM encrypted backup exported');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Encrypted export failed (enter passphrase or configure BACKUP_ENCRYPTION_KEY)');
    }
  };

  const handleRestoreEncryptedFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const envelope = JSON.parse(text) as EncryptedBackupEnvelope;
      const res = await apiRequest<{ restoredRecords: number }>('/api/owner/backups/restore-encrypted', {
        method: 'POST',
        body: JSON.stringify({ envelope, passphrase: backupPassphrase }),
      });
      await loadOwnerState();
      await onRefreshBootstrap();
      onNotify(`Encrypted backup restored (${res.restoredRecords} records verified)`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to decrypt/restore backup');
    }
  };

  const handleExportOfflinePack = () => {
    window.open('/api/owner/backups/export-offline-pack', '_blank', 'noopener');
    onNotify('Downloading offline recovery pack (database + instructions)');
  };

  const handleSaveAnthem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/anthem', {
        method: 'PUT',
        body: JSON.stringify(anthemForm),
      });
      await loadOwnerState();
      await onRefreshBootstrap();
      onNotify('Official ONE JUNUBI Anthem & Showcase updated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update anthem');
    }
  };

  const handleCreateEventTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/events/tickets', {
        method: 'POST',
        body: JSON.stringify({
          eventTitle: ticketTitle,
          venue: ticketVenue,
          eventDate: ticketDate || new Date().toISOString().slice(0, 10),
          country: ticketCountry,
          priceLabel: ticketPrice,
          officialTicketUrl: ticketUrl,
          ticketStatus: ticketUrl.trim() ? 'external_box_office' : 'one_junubi_reservation',
          availableCount: Number(ticketQty || 50),
        }),
      });
      setTicketTitle('');
      setTicketVenue('');
      setTicketUrl('');
      onNotify('Event ticket listing published');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create ticket listing');
    }
  };

  const handleRunIntegrity = async () => {
    try {
      const res = await apiRequest<{ integrity: IntegrityReport }>('/api/owner/integrity');
      setState((prev) => (prev ? { ...prev, integrity: res.integrity } : prev));
      onNotify(res.integrity.ok ? 'Database integrity check passed (OK)' : 'Integrity check found issues');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Integrity check failed');
    }
  };

  const handleSyncProvider = async (slug: string) => {
    setSyncingSlug(slug);
    try {
      const res = await apiRequest<{
        ok?: boolean;
        inserted?: number;
        updated?: number;
        error?: string;
        results?: { ok: boolean; slug: string; inserted: number; updated: number; error?: string }[];
      }>(`/api/owner/providers/${slug}/sync`, { method: 'POST' });
      await loadOwnerState();
      if (slug === 'all') {
        const totalInserted = (res.results || []).reduce((acc, r) => acc + (r.inserted || 0), 0);
        onNotify(
          lang === 'ar'
            ? `اكتملت المزامنة العالمية (+${totalInserted} عنصر جديد)`
            : `All providers synced (+${totalInserted} new items indexed)`,
        );
      } else {
        onNotify(
          res.ok
            ? `${slug}: +${res.inserted ?? 0} inserted, ~${res.updated ?? 0} updated`
            : res.error || `Sync failed for ${slug}`,
        );
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Provider sync failed');
    } finally {
      setSyncingSlug(null);
    }
  };

  const handleToggleProvider = async (prov: ProviderRegistryRecord, field: 'isEnabled' | 'isApproved') => {
    try {
      await apiRequest(`/api/owner/providers/${prov.slug}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !prov[field] }),
      });
      await loadOwnerState();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update provider');
    }
  };

  const handleSaveProviderSecrets = async (e: React.FormEvent, prov: ProviderRegistryRecord) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/owner/providers/${prov.slug}/secrets`, {
        method: 'PUT',
        body: JSON.stringify({ secrets: secretInputs }),
      });
      setEditingSecretSlug(null);
      setSecretInputs({});
      await loadOwnerState();
      onNotify(`Encrypted credentials saved for ${prov.name}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save encrypted credentials');
    }
  };

  const handleDeleteProviderSecrets = async (slug: string) => {
    try {
      await apiRequest(`/api/owner/providers/${slug}/secrets`, { method: 'DELETE' });
      await loadOwnerState();
      onNotify(`Cleared stored credentials for ${slug}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to clear credentials');
    }
  };

  const handleRunStreamHealth = async () => {
    setHealthChecking(true);
    try {
      const res = await apiRequest<{ checked: number; verified: number; failed: number }>('/api/owner/streams/health-check', {
        method: 'POST',
      });
      await loadOwnerState();
      onNotify(`Stream probe complete: ${res.verified}/${res.checked} healthy (${res.failed} failed)`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Health check failed');
    } finally {
      setHealthChecking(false);
    }
  };

  const handleAddCountry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/countries', {
        method: 'POST',
        body: JSON.stringify({
          code: countryCode,
          nameEn: countryNameEn,
          nameAr: countryNameAr || countryNameEn,
          region: countryRegion,
        }),
      });
      setCountryCode('');
      setCountryNameEn('');
      setCountryNameAr('');
      await loadOwnerState();
      onNotify('Country directory updated');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add country');
    }
  };

  const handleAddUniverseItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/owner/universe', {
        method: 'POST',
        body: JSON.stringify({
          title: uniTitle,
          domain: uniDomain,
          country: uniCountry,
          sourceUrl: uniSourceUrl,
          playbackUrl: uniPlaybackUrl,
          summary: uniSummary,
          isFeatured: true,
        }),
      });
      setUniTitle('');
      setUniSourceUrl('');
      setUniPlaybackUrl('');
      setUniSummary('');
      await loadOwnerState();
      onNotify('Published item to Worldwide Universe Index');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to publish item');
    }
  };

  const handleToggleUniverseFlag = async (item: UniverseItem, field: 'isApproved' | 'isActive' | 'isTrending' | 'isFeatured') => {
    try {
      await apiRequest(`/api/owner/universe/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !item[field] }),
      });
      await loadOwnerState();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update item');
    }
  };

  const handleSaveUniverseEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUniverseItem) return;
    try {
      await apiRequest(`/api/owner/universe/${editingUniverseItem.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editingUniverseItem.title,
          domain: editingUniverseItem.domain,
          mediaType: editingUniverseItem.mediaType,
          contentFormat: editingUniverseItem.contentFormat,
          country: editingUniverseItem.country,
          language: editingUniverseItem.language,
          ageRating: editingUniverseItem.ageRating,
          castOrDirector: editingUniverseItem.castOrDirector,
          summary: editingUniverseItem.summary,
          sourceUrl: editingUniverseItem.sourceUrl,
          playbackUrl: editingUniverseItem.playbackUrl,
          thumbnailUrl: editingUniverseItem.thumbnailUrl || '',
        }),
      });
      setEditingUniverseItem(null);
      await loadOwnerState();
      onNotify('Universe record updated live');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update record');
    }
  };

  const handleSaveArtist = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: artName,
      stageName: artStageName || artName,
      roleType: artRole,
      country: artCountry,
      bio: artBio,
      verificationStatus: artStatus,
      socialLinks: artYoutube ? { youtube: artYoutube } : {},
      isFeatured: artStatus !== 'candidate_unverified',
    };
    try {
      if (editingArtistId) {
        await apiRequest(`/api/owner/artists/${editingArtistId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiRequest('/api/owner/artists', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setEditingArtistId(null);
      setArtName('');
      setArtStageName('');
      setArtBio('');
      setArtYoutube('');
      await loadOwnerState();
      onNotify(editingArtistId ? 'Artist profile updated' : 'Artist profile added to directory');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save artist');
    }
  };

  const handleSyncBrandYoutube = async () => {
    setSyncingBrandYt(true);
    try {
      const res = await apiRequest<{ ok: boolean; syncedCount: number; error?: string }>(
        '/api/owner/company-social/sync-youtube',
        { method: 'POST' },
      );
      await loadOwnerState();
      onNotify(res.ok ? `Synced ${res.syncedCount} @onejunubi YouTube videos` : res.error || 'Sync failed');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to sync YouTube');
    } finally {
      setSyncingBrandYt(false);
    }
  };

  const uploadAssetFile = async (
    file: File,
    targetKey: string,
    onUrl: (url: string) => void,
  ) => {
    if (file.size > 8 * 1024 * 1024) {
      onNotify('File must be 8 MB or smaller.');
      return;
    }
    setUploadingTarget(targetKey);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });
      const res = await apiRequest<{ url: string }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({ mimeType: file.type, dataBase64: dataUrl }),
      });
      onUrl(res.url);
      onNotify(`Uploaded file successfully (${res.url})`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploadingTarget(null);
    }
  };

  const resetSocialPostForm = () => {
    setEditingSocialPostId(null);
    setSocialPostTitle('');
    setSocialPostMediaUrl('');
    setSocialPostThumbnailUrl('');
    setSocialPostSummary('');
    setSocialPostStatus('published');
  };

  const handleStartEditSocialPost = (p: CompanySocialPost) => {
    setEditingSocialPostId(p.id);
    setSocialPostTitle(p.title);
    setSocialPostCategory(p.category);
    setSocialPostPlatform(p.platform);
    setSocialPostMediaUrl(p.mediaUrl || '');
    setSocialPostThumbnailUrl(p.thumbnailUrl || '');
    setSocialPostSummary(p.summary || '');
    setSocialPostStatus(p.status === 'draft' ? 'draft' : 'published');
  };

  const handleCreateCompanyPost = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title: socialPostTitle,
        category: socialPostCategory,
        platform: socialPostPlatform,
        mediaUrl: socialPostMediaUrl,
        thumbnailUrl: socialPostThumbnailUrl,
        summary: socialPostSummary,
        status: socialPostStatus,
        isFeatured: true,
      };
      if (editingSocialPostId) {
        await apiRequest(`/api/owner/company-social/posts/${editingSocialPostId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify('Official ONE JUNUBI social post updated');
      } else {
        await apiRequest('/api/owner/company-social/posts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('Official ONE JUNUBI social post published');
      }
      resetSocialPostForm();
      await loadOwnerState();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save post');
    }
  };

  const handleVerifyBackupRestore = async () => {
    setVerifyingRestore(true);
    try {
      const report = await apiRequest<BackupRestoreVerificationReport>('/api/owner/backups/verify-restore', {
        method: 'POST',
      });
      setRestoreReport(report);
      onNotify(
        report.ok
          ? `Backup restore round-trip verified (${report.restoredRecords} records parity OK)`
          : report.error || 'Verification failed',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Restore verification failed');
    } finally {
      setVerifyingRestore(false);
    }
  };

  const handleCloudUpload = async () => {
    setCloudBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        result: { key: string; recordCount: number; prunedKeys: string[] };
        cloudBackup: NonNullable<typeof cloudBackup>;
      }>('/api/owner/backups/cloud-upload', { method: 'POST' });
      setCloudBackup(res.cloudBackup);
      onNotify(`Encrypted backup uploaded to cloud (${res.result.recordCount} records, ${res.result.prunedKeys.length} pruned)`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Cloud upload failed');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleCloudVerifyRestore = async () => {
    setCloudBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        objectKey: string;
        restoredRecords: number;
        error?: string;
        cloudBackup: NonNullable<typeof cloudBackup>;
      }>('/api/owner/backups/cloud-verify-restore', { method: 'POST', body: JSON.stringify({}) });
      setCloudBackup(res.cloudBackup);
      onNotify(
        res.ok
          ? `Remote cloud restore PASSED (${res.restoredRecords} records from ${res.objectKey})`
          : res.error || 'Remote cloud restore failed',
      );
      await loadOwnerState();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Remote cloud restore failed');
    } finally {
      setCloudBusy(false);
    }
  };

  const tabs = [
    { id: 'overview', label: lang === 'ar' ? 'التحليلات' : 'Analytics' },
    { id: 'engine', label: lang === 'ar' ? 'المحرك العالمي والمزودون' : 'World Content Engine' },
    { id: 'audit', label: lang === 'ar' ? 'التدقيق والسرعة' : 'Media Audit & Speed' },
    { id: 'artists', label: lang === 'ar' ? 'الفنانون والمواهب' : 'Artists & Talent' },
    { id: 'company_social', label: lang === 'ar' ? 'حسابات الشركة' : 'ONE JUNUBI Social' },
    { id: 'media', label: lang === 'ar' ? 'الدليل والقنوات' : 'TV, Radio & Media' },
    { id: 'categories', label: lang === 'ar' ? 'الفئات' : 'Categories' },
    { id: 'community', label: lang === 'ar' ? 'المستخدمون والأدوار' : 'Users, Roles & VIP' },
    { id: 'announcements', label: lang === 'ar' ? 'الإعلانات' : 'Ads & Announcements' },
    { id: 'moderation', label: lang === 'ar' ? 'الإشراف والبلاغات' : 'Moderation' },
    { id: 'inbox', label: lang === 'ar' ? 'الرسائل والنشيد والتذاكر' : 'Inbox, Anthem & Tickets' },
    { id: 'security', label: lang === 'ar' ? 'الأمان وسجل التدقيق' : 'Security & Audit' },
    { id: 'settings', label: lang === 'ar' ? 'الإعدادات والشركة' : 'Settings & Social APIs' },
    { id: 'backups', label: lang === 'ar' ? 'النسخ الاحتياطي' : 'Backups & Integrity' },
  ] as const;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'استوديو إدارة المالك — ONE JUNUBI' : 'ONE JUNUBI Owner Control Studio'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'ar' ? 'كل تعديل ينعكس مباشرة على التطبيق العام.' : 'All published changes update the live worldwide platform immediately.'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadOwnerState}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {lang === 'ar' ? 'تحديث' : 'Refresh'}
        </button>
      </div>

      {/* Tab strip */}
      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#13151C] border border-slate-200 dark:border-slate-800">
        {tabs.map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setOwnerTab(tb.id)}
            className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              ownerTab === tb.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {tb.label}
          </button>
        ))}
      </div>

      {!state ? (
        <p className="text-sm text-slate-500">Loading management state...</p>
      ) : (
        <>
          {ownerTab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: lang === 'ar' ? 'إجمالي الوسائط المميزة' : 'Core Media Records', value: state.analytics.totalMedia },
                  { label: lang === 'ar' ? 'القنوات النشطة' : 'Active Core Streams', value: state.analytics.activeMedia },
                  { label: lang === 'ar' ? 'المستخدمون المسجلون' : 'Registered Users', value: state.analytics.totalUsers },
                  { label: lang === 'ar' ? 'أعضاء VIP' : 'VIP Members', value: state.analytics.vipUsers },
                  { label: lang === 'ar' ? 'تشغيل مسجل داخلياً' : 'Platform Plays (Events)', value: state.analytics.playsTotal ?? state.analytics.totalViews },
                  { label: lang === 'ar' ? 'عمليات البحث المسجلة' : 'Platform Searches Logged', value: state.analytics.searchesTotal ?? 0 },
                  { label: lang === 'ar' ? 'المنشورات' : 'Community Posts', value: state.analytics.totalPosts },
                  { label: lang === 'ar' ? 'التعليقات والإعجابات' : 'Likes & Comments', value: state.analytics.totalLikes + state.analytics.totalComments },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4"
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</p>
                    <p className="mt-1 text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {(state.analytics.topDomains?.length || state.analytics.topCountries?.length) ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                    <h4 className="text-xs font-display font-bold uppercase text-slate-500">Top Internal Activity by Category</h4>
                    <div className="space-y-1 text-xs">
                      {(state.analytics.topDomains || []).map((d) => (
                        <div key={d.domain} className="flex justify-between">
                          <span className="font-semibold text-slate-900 dark:text-white">{d.domain}</span>
                          <span className="font-mono tabular-nums text-amber-500">{d.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                    <h4 className="text-xs font-display font-bold uppercase text-slate-500">Top Internal Activity by Country</h4>
                    <div className="space-y-1 text-xs">
                      {(state.analytics.topCountries || []).map((c) => (
                        <div key={c.country} className="flex justify-between">
                          <span className="font-semibold text-slate-900 dark:text-white">{c.country}</span>
                          <span className="font-mono tabular-nums text-amber-500">{c.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              <LiveStatsBar lang={lang} />
            </div>
          )}

          {ownerTab === 'engine' && universeState && (
            <div className="space-y-6">
              {/* Engine KPIs & Primary Sync Controls */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: lang === 'ar' ? 'إجمالي العناصر المفهرسة' : 'Indexed Universe Items', value: universeState.stats.totalUniverse },
                  { label: lang === 'ar' ? 'روابط تشغيل مباشرة' : 'Playable Streams', value: universeState.stats.playableCount },
                  { label: lang === 'ar' ? 'مباريات وبطولات' : 'Sports Fixtures', value: universeState.stats.fixturesCount },
                  { label: lang === 'ar' ? 'روابط معطلة' : 'Failed Streams', value: universeState.stats.failedCount },
                ].map((k) => (
                  <div key={k.label} className="rounded-xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">{k.label}</p>
                    <p className="mt-1 text-2xl font-display font-bold text-slate-900 dark:text-white tabular-nums">{k.value}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <Globe2 className="w-4 h-4 text-amber-500" />
                      {lang === 'ar' ? 'إدارة مزودي المحتوى العالميين والمفاتيح المشفرة' : 'External Content Providers & Encrypted API Credentials'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      AES-256-GCM encrypted server-side credential storage. Keyless public feeds operate automatically; key-backed adapters activate immediately once saved.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={healthChecking}
                      onClick={handleRunStreamHealth}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:border-amber-500 disabled:opacity-50"
                    >
                      <Activity className="w-3.5 h-3.5 text-emerald-500" />
                      {healthChecking ? 'Probing...' : 'Verify Stream Health'}
                    </button>
                    <button
                      type="button"
                      disabled={syncingSlug !== null}
                      onClick={() => handleSyncProvider('all')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingSlug === 'all' ? 'animate-spin' : ''}`} />
                      {syncingSlug === 'all' ? 'Syncing All...' : 'Sync All Providers Now'}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="p-2.5 text-start">Provider</th>
                        <th className="p-2.5 text-start">Domain</th>
                        <th className="p-2.5 text-start">Status</th>
                        <th className="p-2.5 text-end">Indexed</th>
                        <th className="p-2.5 text-end">Quota</th>
                        <th className="p-2.5 text-start">Controls & Keys</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {universeState.providers.map((p) => (
                        <React.Fragment key={p.slug}>
                          <tr className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                            <td className="p-2.5">
                              <p className="font-semibold text-slate-900 dark:text-white">{p.name}</p>
                              {p.lastError && <p className="text-[11px] text-red-500 line-clamp-1">{p.lastError}</p>}
                              {p.lastSyncAt && (
                                <p className="text-[11px] text-slate-400 tabular-nums">
                                  Synced {new Date(p.lastSyncAt).toLocaleString()}
                                </p>
                              )}
                            </td>
                            <td className="p-2.5 text-slate-600 dark:text-slate-300">{p.domain}</td>
                            <td className="p-2.5">
                              <span
                                className={`font-semibold ${
                                  p.status === 'connected'
                                    ? 'text-emerald-500'
                                    : p.status === 'awaiting_key'
                                      ? 'text-amber-500'
                                      : p.status === 'degraded'
                                        ? 'text-red-500'
                                        : 'text-slate-400'
                                }`}
                              >
                                {p.status}
                              </span>
                            </td>
                            <td className="p-2.5 text-end font-mono tabular-nums">{p.itemsIndexed}</td>
                            <td className="p-2.5 text-end font-mono tabular-nums text-slate-500">
                              {p.quotaUsed}/{p.quotaLimit}
                            </td>
                            <td className="p-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={syncingSlug !== null}
                                  onClick={() => handleSyncProvider(p.slug)}
                                  className="px-2 py-1 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold hover:bg-amber-500/25 disabled:opacity-50"
                                >
                                  {syncingSlug === p.slug ? 'Syncing...' : 'Sync'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleProvider(p, 'isEnabled')}
                                  className={`px-2 py-1 rounded font-semibold ${
                                    p.isEnabled ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                  }`}
                                >
                                  {p.isEnabled ? 'Enabled' : 'Disabled'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleProvider(p, 'isApproved')}
                                  className={`px-2 py-1 rounded font-semibold ${
                                    p.isApproved ? 'bg-sky-500/15 text-sky-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                  }`}
                                >
                                  {p.isApproved ? 'Approved' : 'Unapproved'}
                                </button>
                                {p.requiresKey && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (editingSecretSlug === p.slug) {
                                        setEditingSecretSlug(null);
                                      } else {
                                        setEditingSecretSlug(p.slug);
                                        const initial: Record<string, string> = {};
                                        p.keyEnvVars.forEach((v) => {
                                          initial[v] = '';
                                        });
                                        setSecretInputs(initial);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                                  >
                                    <KeyRound className="w-3 h-3 text-amber-500" />
                                    {p.hasStoredSecret ? `Key (${p.secretHint})` : 'Set API Key'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                          {editingSecretSlug === p.slug && (
                            <tr>
                              <td colSpan={6} className="p-3 bg-slate-50 dark:bg-slate-900/70">
                                <form onSubmit={(e) => handleSaveProviderSecrets(e, p)} className="flex flex-wrap items-end gap-2">
                                  {p.keyEnvVars.map((envVar) => (
                                    <div key={envVar} className="flex-1 min-w-[200px]">
                                      <label className="block text-[11px] font-mono text-slate-500 mb-1">{envVar}</label>
                                      <input
                                        type="password"
                                        required
                                        value={secretInputs[envVar] || ''}
                                        onChange={(e) =>
                                          setSecretInputs((prev) => ({ ...prev, [envVar]: e.target.value }))
                                        }
                                        placeholder={`Enter ${envVar}`}
                                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs"
                                      />
                                    </div>
                                  ))}
                                  <button
                                    type="submit"
                                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
                                  >
                                    Encrypt & Save
                                  </button>
                                  {p.hasStoredSecret && (
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteProviderSecrets(p.slug)}
                                      className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold"
                                    >
                                      Delete Key
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setEditingSecretSlug(null)}
                                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                                  >
                                    Cancel
                                  </button>
                                </form>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Manual Universe Curated Publish + Country Directory Manager */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <form
                  onSubmit={handleAddUniverseItem}
                  className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                >
                  <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Plus className="w-4 h-4 text-amber-500" />
                    Curate & Publish Entry to Worldwide Index
                  </h4>
                  <input
                    type="text"
                    required
                    value={uniTitle}
                    onChange={(e) => setUniTitle(e.target.value)}
                    placeholder="Title (News, Tech, Football, Movie, Event...)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={uniDomain}
                      onChange={(e) => setUniDomain(e.target.value as UniverseDomain)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    >
                      <option value="news">News</option>
                      <option value="football">Football</option>
                      <option value="sports">Sports</option>
                      <option value="tech">Technology</option>
                      <option value="business">Business</option>
                      <option value="event">Live Event</option>
                      <option value="movie">Cinema / Movie</option>
                      <option value="series">Series</option>
                      <option value="music">Music</option>
                      <option value="tv">Television</option>
                      <option value="radio">Radio</option>
                    </select>
                    <input
                      type="text"
                      value={uniCountry}
                      onChange={(e) => setUniCountry(e.target.value)}
                      placeholder="Country"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                  </div>
                  <input
                    type="url"
                    required
                    value={uniSourceUrl}
                    onChange={(e) => setUniSourceUrl(e.target.value)}
                    placeholder="Official Source URL (https://...)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="url"
                    value={uniPlaybackUrl}
                    onChange={(e) => setUniPlaybackUrl(e.target.value)}
                    placeholder="Direct Stream / Audio / Video URL (optional)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <textarea
                    rows={2}
                    value={uniSummary}
                    onChange={(e) => setUniSummary(e.target.value)}
                    placeholder="Editorial description..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold">
                    Publish to Universe
                  </button>
                </form>

                <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                  <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    Country Directories ({universeState.countries.length})
                  </h4>
                  <form onSubmit={handleAddCountry} className="grid grid-cols-4 gap-2">
                    <input
                      type="text"
                      required
                      maxLength={4}
                      value={countryCode}
                      onChange={(e) => setCountryCode(e.target.value)}
                      placeholder="Code (SS)"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      required
                      value={countryNameEn}
                      onChange={(e) => setCountryNameEn(e.target.value)}
                      placeholder="Country (EN)"
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs"
                    />
                    <select
                      value={countryRegion}
                      onChange={(e) => setCountryRegion(e.target.value as MediaRegion)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs"
                    >
                      <option value="south_sudan">South Sudan</option>
                      <option value="africa">Africa</option>
                      <option value="arabic">Arabic</option>
                      <option value="europe">Europe</option>
                      <option value="asia">Asia</option>
                      <option value="north_america">North America</option>
                      <option value="south_america">South America</option>
                      <option value="oceania">Oceania</option>
                      <option value="international">Global</option>
                    </select>
                    <button type="submit" className="rounded-lg bg-amber-500 text-slate-950 text-xs font-bold">
                      Add
                    </button>
                  </form>
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {universeState.countries.map((c) => (
                      <div key={c.code} className="py-2 flex items-center justify-between text-xs">
                        <span>
                          <strong>{c.code}</strong> · {c.nameEn} ({c.nameAr})
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/owner/countries/${c.code}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ isActive: !c.isActive }),
                            });
                            await loadOwnerState();
                          }}
                          className={`px-2 py-0.5 rounded font-semibold ${
                            c.isActive ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          {c.isActive ? 'Active' : 'Hidden'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Latest Indexed Items & Trending Curation + Failed Streams */}
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Latest Indexed Content & Trending Curation ({universeState.latestUniverse.length})
                </h4>
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {universeState.latestUniverse.slice(0, 30).map((item) => (
                    <div key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500">
                          {item.domain} · {item.country} · {item.sourceProvider} · {item.streamHealth}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingUniverseItem(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-semibold hover:text-amber-500"
                        >
                          <Edit2 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUniverseFlag(item, 'isTrending')}
                          className={`px-2 py-1 rounded font-semibold ${
                            item.isTrending ? 'bg-amber-500 text-slate-950' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          Trending
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUniverseFlag(item, 'isFeatured')}
                          className={`px-2 py-1 rounded font-semibold ${
                            item.isFeatured ? 'bg-emerald-500/20 text-emerald-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                          }`}
                        >
                          Featured
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleUniverseFlag(item, 'isActive')}
                          className={`px-2 py-1 rounded font-semibold ${
                            item.isActive ? 'bg-sky-500/15 text-sky-500' : 'bg-red-500/15 text-red-500'
                          }`}
                        >
                          {item.isActive ? 'Active' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/owner/universe/${item.id}`, { method: 'DELETE' });
                            await loadOwnerState();
                          }}
                          className="p-1 text-red-500 hover:bg-red-500/10 rounded"
                          aria-label={`Delete ${item.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Sync Logs */}
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h4 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Recent Provider Sync Logs ({universeState.syncLogs.length})
                </h4>
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {universeState.syncLogs.map((log) => (
                    <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">{log.providerSlug}</span>
                        <span
                          className={`ms-2 font-semibold ${
                            log.status === 'ok' ? 'text-emerald-500' : log.status === 'partial' ? 'text-amber-500' : 'text-red-500'
                          }`}
                        >
                          {log.status}
                        </span>
                        {log.errorMessage && <span className="ms-2 text-red-500">{log.errorMessage}</span>}
                      </div>
                      <span className="font-mono text-slate-500 tabular-nums">
                        fetched {log.fetchedCount} · +{log.insertedCount} · ~{log.updatedCount} · {new Date(log.startedAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Universe Inline Metadata Edit Modal */}
              {editingUniverseItem && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
                >
                  <form
                    onSubmit={handleSaveUniverseEdit}
                    className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-2xl"
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-display font-bold">Edit Universe Record</h4>
                      <button type="button" onClick={() => setEditingUniverseItem(null)} aria-label="Close">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <input
                      type="text"
                      required
                      value={editingUniverseItem.title}
                      onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, title: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={editingUniverseItem.domain}
                        onChange={(e) =>
                          setEditingUniverseItem({ ...editingUniverseItem, domain: e.target.value as UniverseDomain })
                        }
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-xs"
                      >
                        <option value="tv">TV</option>
                        <option value="radio">Radio</option>
                        <option value="movie">Movie</option>
                        <option value="series">Series</option>
                        <option value="music">Music</option>
                        <option value="podcast">Podcast</option>
                        <option value="football">Football</option>
                        <option value="sports">Sports</option>
                        <option value="news">News</option>
                        <option value="tech">Tech</option>
                        <option value="business">Business</option>
                        <option value="event">Event</option>
                        <option value="video">Video</option>
                      </select>
                      <select
                        value={editingUniverseItem.contentFormat || 'directory_only'}
                        onChange={(e) =>
                          setEditingUniverseItem({
                            ...editingUniverseItem,
                            contentFormat: e.target.value as ContentFormat,
                          })
                        }
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-xs"
                      >
                        <option value="live_stream">live_stream</option>
                        <option value="full_feature">full_feature</option>
                        <option value="trailer">trailer</option>
                        <option value="clip">clip</option>
                        <option value="directory_only">directory_only</option>
                      </select>
                      <input
                        type="text"
                        value={editingUniverseItem.country}
                        onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, country: e.target.value })}
                        placeholder="Country"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={editingUniverseItem.ageRating || ''}
                        onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, ageRating: e.target.value })}
                        placeholder="Age Rating (e.g. Kids Safe)"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      />
                      <input
                        type="text"
                        value={editingUniverseItem.language}
                        onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, language: e.target.value })}
                        placeholder="Language"
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      />
                    </div>
                    <input
                      type="url"
                      value={editingUniverseItem.playbackUrl}
                      onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, playbackUrl: e.target.value })}
                      placeholder="Playback Stream URL (optional)"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Poster / Thumbnail / Channel Logo URL
                      </label>
                      <div className="flex items-center gap-2">
                        {editingUniverseItem.thumbnailUrl ? (
                          <img
                            src={editingUniverseItem.thumbnailUrl}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-16 h-10 rounded bg-slate-900 object-contain shrink-0 border border-slate-700"
                          />
                        ) : (
                          <div className="w-16 h-10 rounded bg-slate-900/60 border border-dashed border-slate-700 flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                            None
                          </div>
                        )}
                        <input
                          type="text"
                          value={editingUniverseItem.thumbnailUrl || ''}
                          onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, thumbnailUrl: e.target.value })}
                          placeholder="https://... or /uploads/..."
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                        />
                        <label className="cursor-pointer px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-[11px] font-semibold whitespace-nowrap">
                          {uploadingTarget === 'uni-artwork' ? '...' : 'Upload'}
                          <input
                            type="file"
                            accept="image/*"
                            className="sr-only"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                uploadAssetFile(file, 'uni-artwork', (url) =>
                                  setEditingUniverseItem((prev) => (prev ? { ...prev, thumbnailUrl: url } : prev)),
                                );
                              }
                            }}
                          />
                        </label>
                        {editingUniverseItem.thumbnailUrl && (
                          <button
                            type="button"
                            onClick={() => setEditingUniverseItem({ ...editingUniverseItem, thumbnailUrl: '' })}
                            className="px-2 py-1.5 rounded-lg bg-red-500/15 text-red-500 text-[11px] font-semibold"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                    <textarea
                      rows={2}
                      value={editingUniverseItem.summary}
                      onChange={(e) => setEditingUniverseItem({ ...editingUniverseItem, summary: e.target.value })}
                      placeholder="Description / Summary"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingUniverseItem(null)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                      >
                        Cancel
                      </button>
                      <button type="submit" className="px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold">
                        Save Metadata
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {ownerTab === 'artists' && universeState && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveArtist}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-display font-bold flex items-center gap-2">
                    <Mic2 className="w-4 h-4 text-amber-500" />
                    {editingArtistId ? `Editing Artist: ${artName}` : 'Add or Verify Artist / Comedian / Creator'}
                  </h3>
                  {editingArtistId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingArtistId(null);
                        setArtName('');
                        setArtStageName('');
                        setArtBio('');
                        setArtYoutube('');
                      }}
                      className="text-xs underline text-slate-500"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    value={artName}
                    onChange={(e) => setArtName(e.target.value)}
                    placeholder="Full / Legal Name"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={artStageName}
                    onChange={(e) => setArtStageName(e.target.value)}
                    placeholder="Stage Name"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <select
                    value={artRole}
                    onChange={(e) => setArtRole(e.target.value as ArtistProfile['roleType'])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="musician">Musician</option>
                    <option value="comedian">Comedian</option>
                    <option value="dj">DJ</option>
                    <option value="producer">Producer</option>
                    <option value="creator">Creator</option>
                    <option value="actor">Actor</option>
                  </select>
                  <input
                    type="text"
                    value={artCountry}
                    onChange={(e) => setArtCountry(e.target.value)}
                    placeholder="Country (e.g. South Sudan)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="url"
                    value={artYoutube}
                    onChange={(e) => setArtYoutube(e.target.value)}
                    placeholder="Verified YouTube Channel URL (optional)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <select
                    value={artStatus}
                    onChange={(e) => setArtStatus(e.target.value as ArtistProfile['verificationStatus'])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="official_channel">Official Channel (Verified)</option>
                    <option value="verified">Verified Profile</option>
                    <option value="candidate_unverified">Candidate (Awaiting Verification)</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  value={artBio}
                  onChange={(e) => setArtBio(e.target.value)}
                  placeholder="Verified biography or editorial notes..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold">
                  {editingArtistId ? 'Update Artist' : 'Add to Directory'}
                </button>
              </form>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {(universeState.artists || []).map((a) => (
                  <div key={a.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {a.stageName} ({a.country} · {a.roleType})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Status: <strong>{a.verificationStatus}</strong> · {a.bio.slice(0, 120)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/artists/${a.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({
                              verificationStatus:
                                a.verificationStatus === 'candidate_unverified' ? 'verified' : 'candidate_unverified',
                            }),
                          });
                          await loadOwnerState();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold"
                      >
                        {a.verificationStatus === 'candidate_unverified' ? 'Approve Verified' : 'Set Candidate'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingArtistId(a.id);
                          setArtName(a.name);
                          setArtStageName(a.stageName);
                          setArtRole(a.roleType);
                          setArtCountry(a.country);
                          setArtBio(a.bio);
                          setArtYoutube(a.socialLinks.youtube || '');
                          setArtStatus(a.verificationStatus);
                        }}
                        className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/artists/${a.id}`, { method: 'DELETE' });
                          await loadOwnerState();
                        }}
                        className="text-red-500 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ownerTab === 'company_social' && universeState && (
            <div className="space-y-6">
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-bold flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-amber-500" />
                      Official ONE JUNUBI Social Accounts Control
                    </h3>
                    <p className="text-xs text-slate-500">
                      Manage official YouTube RSS sync (@onejunubi), Facebook, TikTok (@onejunubi64), WhatsApp, and Instagram profile link.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={syncingBrandYt}
                    onClick={handleSyncBrandYoutube}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingBrandYt ? 'animate-spin' : ''}`} />
                    {syncingBrandYt ? 'Syncing @onejunubi...' : 'Sync @onejunubi YouTube RSS'}
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(universeState.companySocialAccounts || []).map((acc) => (
                    <div key={acc.id} className="py-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold uppercase text-amber-600 dark:text-amber-400">{acc.platform}</span>{' '}
                          · <span className="font-semibold text-slate-900 dark:text-white">{acc.handle || acc.displayName}</span>{' '}
                          · <span className="text-slate-500">{acc.connectionStatus}</span>
                          {acc.lastSyncAt && (
                            <span className="ms-2 text-[11px] text-slate-400">Synced {acc.lastSyncAt.slice(0, 16)}</span>
                          )}
                          {acc.syncError && <span className="ms-2 text-red-500">{acc.syncError}</span>}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingSocialAccountId === acc.id) {
                              setEditingSocialAccountId(null);
                            } else {
                              setEditingSocialAccountId(acc.id);
                              setSocialAccHandle(acc.handle);
                              setSocialAccUrl(acc.officialUrl);
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold"
                        >
                          {editingSocialAccountId === acc.id ? 'Close' : 'Edit Handle / Link'}
                        </button>
                      </div>
                      {editingSocialAccountId === acc.id && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <input
                            type="text"
                            value={socialAccHandle}
                            onChange={(e) => setSocialAccHandle(e.target.value)}
                            placeholder="@handle"
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                          />
                          <input
                            type="url"
                            value={socialAccUrl}
                            onChange={(e) => setSocialAccUrl(e.target.value)}
                            placeholder="https://..."
                            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/owner/company-social/accounts/${acc.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ handle: socialAccHandle, officialUrl: socialAccUrl }),
                              });
                              setEditingSocialAccountId(null);
                              await loadOwnerState();
                              onNotify('Official social account updated');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <form
                onSubmit={handleCreateCompanyPost}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-display font-bold">
                    {editingSocialPostId
                      ? 'Edit Official ONE JUNUBI Social Post'
                      : 'Publish Official ONE JUNUBI Manual Post (Facebook / TikTok / Instagram / YouTube)'}
                  </h4>
                  {editingSocialPostId && (
                    <button
                      type="button"
                      onClick={resetSocialPostForm}
                      className="text-xs text-slate-500 hover:text-amber-500"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500">
                  Manual publishing works immediately across all platforms even while automated Meta/TikTok API credentials are awaiting approval.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    required
                    value={socialPostTitle}
                    onChange={(e) => setSocialPostTitle(e.target.value)}
                    placeholder="Post Title"
                    className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <select
                    value={socialPostCategory}
                    onChange={(e) => setSocialPostCategory(e.target.value as CompanySocialCategory)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    {(
                      [
                        'Music',
                        'Comedy',
                        'Entertainment',
                        'News',
                        'Events',
                        'Artists',
                        'Promotions',
                        'Company Updates',
                        'Interviews',
                        'Announcements',
                      ] as const
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <select
                    value={socialPostPlatform}
                    onChange={(e) => setSocialPostPlatform(e.target.value as CompanySocialPost['platform'])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="one_junubi">ONE JUNUBI Official</option>
                    <option value="youtube">YouTube (@onejunubi)</option>
                    <option value="tiktok">TikTok (@onejunubi64)</option>
                    <option value="facebook">Facebook</option>
                    <option value="instagram">Instagram</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={socialPostMediaUrl}
                    onChange={(e) => setSocialPostMediaUrl(e.target.value)}
                    placeholder="Official Post Link URL (https://...)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={socialPostThumbnailUrl}
                      onChange={(e) => setSocialPostThumbnailUrl(e.target.value)}
                      placeholder="Image / Poster URL (/uploads/... or https://...)"
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <label className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:border-amber-500 shrink-0">
                      <Upload className="w-3.5 h-3.5 text-amber-500" />
                      {uploadingTarget === 'social' ? '...' : 'Upload'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) uploadAssetFile(file, 'social', setSocialPostThumbnailUrl);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={socialPostSummary}
                  onChange={(e) => setSocialPostSummary(e.target.value)}
                  placeholder="Update text / announcement summary..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    value={socialPostStatus}
                    onChange={(e) => setSocialPostStatus(e.target.value as 'published' | 'draft')}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                  >
                    <option value="published">Published Live</option>
                    <option value="draft">Save as Draft</option>
                  </select>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold">
                    {editingSocialPostId ? 'Save Changes' : 'Publish Official Post'}
                  </button>
                </div>
              </form>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {(universeState.companySocialPosts || []).map((p) => (
                  <div key={p.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {p.thumbnailUrl && (
                        <img
                          src={p.thumbnailUrl}
                          alt={p.title}
                          className="w-14 h-9 rounded object-cover bg-slate-950 border border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <span className="font-bold text-amber-500">[{p.category}]</span>{' '}
                        <span className="font-semibold text-slate-900 dark:text-white">{p.title}</span>{' '}
                        <span className="text-slate-400">
                          ({p.platform} · {p.youtubeId ? 'RSS Synced' : 'Manual Entry'} · {p.status})
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStartEditSocialPost(p)}
                        className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold hover:text-amber-500"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/company-social/posts/${p.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: p.status === 'published' ? 'draft' : 'published' }),
                          });
                          await loadOwnerState();
                        }}
                        className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 font-semibold"
                      >
                        {p.status === 'published' ? 'Hide' : 'Publish'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/company-social/posts/${p.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isFeatured: !p.isFeatured }),
                          });
                          await loadOwnerState();
                        }}
                        className={`px-2 py-1 rounded font-semibold ${
                          p.isFeatured ? 'bg-amber-500 text-slate-950' : 'bg-slate-100 dark:bg-slate-800'
                        }`}
                      >
                        {p.isFeatured ? 'Featured' : 'Feature'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/company-social/posts/${p.id}`, { method: 'DELETE' });
                          await loadOwnerState();
                        }}
                        className="text-red-500 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ownerTab === 'media' && (
            <div className="space-y-6">
              <form
                onSubmit={handleAddOrSaveMedia}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <Plus className="w-4 h-4 text-amber-500" />
                    {editingMediaId
                      ? lang === 'ar'
                        ? 'تعديل بيانات القناة أو الوسائط'
                        : `Editing Media: ${mediaTitle}`
                      : lang === 'ar'
                        ? 'إضافة قناة تلفزيون أو إذاعة أو فيلم أو يوتيوب'
                        : 'Publish New TV, Radio, Cinema, Music, or YouTube Item'}
                  </h3>
                  {editingMediaId && (
                    <button
                      type="button"
                      onClick={resetMediaForm}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white underline"
                    >
                      {lang === 'ar' ? 'إلغاء التعديل' : 'Cancel Edit'}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={mediaTitle}
                    onChange={(e) => setMediaTitle(e.target.value)}
                    placeholder="Title (English)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={mediaTitleAr}
                    onChange={(e) => setMediaTitleAr(e.target.value)}
                    placeholder="العنوان بالعربية"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={mediaProvider}
                    onChange={(e) => setMediaProvider(e.target.value)}
                    placeholder="Provider / Broadcaster"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <select
                    value={mediaCategory}
                    onChange={(e) => setMediaCategory(e.target.value as MediaCategory)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="tv">Live TV</option>
                    <option value="radio">Radio</option>
                    <option value="movie">Movie</option>
                    <option value="series">Series</option>
                    <option value="music">Music</option>
                    <option value="podcast">Podcast</option>
                    <option value="sports">Sports</option>
                    <option value="event">Live Event</option>
                    <option value="news">News</option>
                    <option value="youtube_channel">YouTube Channel</option>
                    <option value="youtube_video">YouTube Video</option>
                  </select>
                  <select
                    value={mediaRegion}
                    onChange={(e) => setMediaRegion(e.target.value as MediaRegion)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="south_sudan">South Sudan</option>
                    <option value="africa">Africa</option>
                    <option value="arabic">Arabic / MENA</option>
                    <option value="europe">Europe</option>
                    <option value="asia">Asia</option>
                    <option value="north_america">North America</option>
                    <option value="south_america">South America</option>
                    <option value="oceania">Oceania</option>
                    <option value="international">International</option>
                  </select>
                  <input
                    type="text"
                    value={mediaCountry}
                    onChange={(e) => setMediaCountry(e.target.value)}
                    placeholder="Country"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="url"
                    value={mediaStreamUrl}
                    onChange={(e) => setMediaStreamUrl(e.target.value)}
                    placeholder="HLS (.m3u8) / MP3 / MP4 Stream URL"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <input
                    type="url"
                    value={mediaFallbackUrl}
                    onChange={(e) => setMediaFallbackUrl(e.target.value)}
                    placeholder="Official Broadcaster URL"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={mediaYoutubeId}
                    onChange={(e) => setMediaYoutubeId(e.target.value)}
                    placeholder="YouTube Video ID or URL"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/60 dark:bg-slate-900/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Poster / Thumbnail / Channel Logo
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="cursor-pointer px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-700">
                        {uploadingTarget === 'media-artwork' ? 'Uploading...' : 'Upload Image'}
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) uploadAssetFile(file, 'media-artwork', setMediaThumbnailUrl);
                          }}
                        />
                      </label>
                      {mediaThumbnailUrl && (
                        <button
                          type="button"
                          onClick={() => setMediaThumbnailUrl('')}
                          className="px-3 py-1.5 rounded-lg bg-red-500/15 text-red-500 text-xs font-semibold hover:bg-red-500/25"
                        >
                          Remove Artwork
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {mediaThumbnailUrl ? (
                      <img
                        src={mediaThumbnailUrl}
                        alt="Media artwork preview"
                        referrerPolicy="no-referrer"
                        className="w-20 h-12 rounded-lg bg-slate-900 object-contain border border-slate-700 shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-12 rounded-lg bg-slate-900/60 border border-dashed border-slate-600 flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                        No Image
                      </div>
                    )}
                    <input
                      type="text"
                      value={mediaThumbnailUrl}
                      onChange={(e) => setMediaThumbnailUrl(e.target.value)}
                      placeholder="Official Poster or Logo URL (https://... or /uploads/...)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <textarea
                    rows={2}
                    value={mediaDescription}
                    onChange={(e) => setMediaDescription(e.target.value)}
                    placeholder="Description (English)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                  <textarea
                    rows={2}
                    dir="rtl"
                    value={mediaDescriptionAr}
                    onChange={(e) => setMediaDescriptionAr(e.target.value)}
                    placeholder="الوصف (بالعربية)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-4 text-xs">
                    <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <input type="checkbox" checked={mediaIsLive} onChange={(e) => setMediaIsLive(e.target.checked)} className="accent-amber-500" />
                      Live Broadcast
                    </label>
                    <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                      <input type="checkbox" checked={mediaIsVip} onChange={(e) => setMediaIsVip(e.target.checked)} className="accent-amber-500" />
                      VIP Only
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    {editingMediaId && (
                      <button
                        type="button"
                        onClick={resetMediaForm}
                        className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400"
                    >
                      {editingMediaId ? 'Save Media Changes' : 'Publish Media'}
                    </button>
                  </div>
                </div>
              </form>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-x-auto">
                <table className="w-full text-xs text-start">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="p-3 text-start">Title</th>
                      <th className="p-3 text-start">Category / Mode</th>
                      <th className="p-3 text-start">Country</th>
                      <th className="p-3 text-end">Plays</th>
                      <th className="p-3 text-start">Status / Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {state.allMedia.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/50">
                        <td className="p-3 font-medium text-slate-900 dark:text-white">
                          <div className="flex items-center gap-2.5">
                            {m.thumbnailUrl ? (
                              <img
                                src={m.thumbnailUrl}
                                alt=""
                                referrerPolicy="no-referrer"
                                className="w-12 h-8 rounded bg-slate-900 object-contain shrink-0 border border-slate-700/60"
                              />
                            ) : (
                              <div
                                title="Missing artwork"
                                className="w-12 h-8 rounded bg-slate-200 dark:bg-slate-800 border border-dashed border-amber-500/50 flex items-center justify-center text-[9px] text-amber-500 shrink-0"
                              >
                                NONE
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="truncate">{m.title}</p>
                              {probeResults[m.id] && (
                                <p className="text-[11px] font-mono text-amber-500 mt-0.5">{probeResults[m.id]}</p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">
                          {m.category} · {m.playbackKind}
                          {m.permissionStatus ? ` (${m.permissionStatus})` : ''}
                        </td>
                        <td className="p-3 text-slate-600 dark:text-slate-300">{m.country}</td>
                        <td className="p-3 text-end font-mono tabular-nums text-slate-600 dark:text-slate-300">{m.viewsCount}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleMediaField(m, 'isActive')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold ${
                                m.isActive ? 'bg-emerald-500/15 text-emerald-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {m.isActive ? 'Active' : 'Hidden'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleMediaField(m, 'isFeatured')}
                              className={`px-2 py-1 rounded text-[11px] font-semibold ${
                                m.isFeatured ? 'bg-amber-500/15 text-amber-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              Featured
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStartEditMedia(m)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] hover:text-amber-500"
                            >
                              <Edit2 className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleProbeStream(m)}
                              className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px]"
                            >
                              Verify Stream
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMedia(m.id)}
                              aria-label={`Delete ${m.title}`}
                              className="p-1 text-red-500 hover:bg-red-500/10 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {ownerTab === 'categories' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddCategory}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-5 gap-3"
              >
                <input
                  type="text"
                  required
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="slug (e.g. kids)"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={catNameEn}
                  onChange={(e) => setCatNameEn(e.target.value)}
                  placeholder="English Name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={catNameAr}
                  onChange={(e) => setCatNameAr(e.target.value)}
                  placeholder="الاسم بالعربية"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
                <select
                  value={catKind}
                  onChange={(e) => setCatKind(e.target.value as CategoryRecord['kind'])}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                >
                  <option value="video">Video</option>
                  <option value="music">Music</option>
                  <option value="directory">Directory</option>
                </select>
                <button type="submit" className="rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs px-4 py-2">
                  Add Category
                </button>
              </form>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {state.allCategories.map((c) => (
                  <div key={c.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-white">{c.nameEn} / {c.nameAr}</span>
                      <span className="text-slate-500 ms-2">({c.slug} · {c.kind})</span>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/owner/categories/${c.id}`, { method: 'DELETE' });
                        await loadOwnerState();
                        await onRefreshBootstrap();
                      }}
                      className="text-red-500 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ownerTab === 'community' && (
            <div className="space-y-6">
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 overflow-x-auto">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    Users, Roles & VIP Membership ({state.allUsers.length})
                  </h3>
                </div>
                <table className="w-full text-xs text-start">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="p-3 text-start">User</th>
                      <th className="p-3 text-start">Email</th>
                      <th className="p-3 text-start">Role</th>
                      <th className="p-3 text-start">VIP / Account Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {state.allUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="p-3 font-medium text-slate-900 dark:text-white">
                          {u.displayName} (@{u.username})
                        </td>
                        <td className="p-3 text-slate-500">{u.email}</td>
                        <td className="p-3">
                          <select
                            value={u.role}
                            onChange={(e) => handleUpdateUser(u.id, { role: e.target.value as UserRole })}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                          >
                            <option value="user">user</option>
                            <option value="creator">creator</option>
                            <option value="editor">editor</option>
                            <option value="moderator">moderator</option>
                            <option value="admin">admin</option>
                            <option value="owner">owner</option>
                          </select>
                        </td>
                        <td className="p-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleUpdateUser(u.id, { isVip: !u.isVip })}
                            className={`px-2 py-1 rounded text-[11px] font-semibold ${
                              u.isVip ? 'bg-amber-500 text-slate-950' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                            }`}
                          >
                            {u.isVip ? 'VIP Active' : 'Grant VIP'}
                          </button>
                          {u.id !== user.id && (
                            <button
                              type="button"
                              onClick={() => handleUpdateUser(u.id, { isSuspended: !u.isSuspended })}
                              className={`px-2 py-1 rounded text-[11px] font-semibold ${
                                u.isSuspended ? 'bg-red-600 text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                              }`}
                            >
                              {u.isSuspended ? 'Suspended' : 'Suspend'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Community Pages ({state.allPages.length})
                </h3>
                {state.allPages.length === 0 ? (
                  <p className="text-xs text-slate-500">No community pages created yet.</p>
                ) : (
                  state.allPages.map((pg) => (
                    <div key={pg.id} className="flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-3 text-xs">
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-white">{pg.name}</span>
                        <span className="text-slate-500 ms-2">Owner: {pg.ownerName || pg.ownerId}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/pages/${pg.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isActive: !pg.isActive }),
                          });
                          await loadOwnerState();
                          await onRefreshBootstrap();
                        }}
                        className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold"
                      >
                        {pg.isActive ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {ownerTab === 'announcements' && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddAnnouncement}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-amber-500" />
                  Publish Homepage Announcement or Advertisement
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    placeholder="Title (English)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={annTitleAr}
                    onChange={(e) => setAnnTitleAr(e.target.value)}
                    placeholder="العنوان بالعربية"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                  <select
                    value={annKind}
                    onChange={(e) => setAnnKind(e.target.value as AnnouncementItem['kind'])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="announcement">Announcement</option>
                    <option value="ad">Sponsor / Ad</option>
                    <option value="event">Live Event Banner</option>
                  </select>
                </div>
                <textarea
                  rows={2}
                  required
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Message body..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={annImageUrl}
                    onChange={(e) => setAnnImageUrl(e.target.value)}
                    placeholder="Poster / Banner URL (optional, e.g. /assets/aistudio/... or /uploads/...)"
                    className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                  <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:border-amber-500 shrink-0">
                    <Upload className="w-3.5 h-3.5 text-amber-500" />
                    {uploadingTarget === 'announcement' ? 'Uploading...' : 'Upload Banner Image'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) uploadAssetFile(file, 'announcement', setAnnImageUrl);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
                {annImageUrl && (
                  <img
                    src={annImageUrl}
                    alt="Announcement banner preview"
                    className="h-20 w-auto rounded-lg object-cover border border-slate-700 bg-slate-950"
                  />
                )}
                <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold">
                  Publish Live
                </button>
              </form>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                {state.allAnnouncements.map((a) => (
                  <div key={a.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-3 min-w-0">
                      {a.imageUrl && (
                        <img
                          src={a.imageUrl}
                          alt={a.title}
                          className="w-20 h-10 rounded-lg object-cover bg-slate-950 border border-slate-700 shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">
                          [{a.kind.toUpperCase()}] {a.title}
                        </p>
                        <p className="text-slate-500 mt-0.5 line-clamp-2">{a.body}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/announcements/${a.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isActive: !a.isActive }),
                          });
                          await loadOwnerState();
                          await onRefreshBootstrap();
                        }}
                        className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold"
                      >
                        {a.isActive ? 'Active' : 'Paused'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/announcements/${a.id}`, { method: 'DELETE' });
                          await loadOwnerState();
                          await onRefreshBootstrap();
                        }}
                        className="text-red-500 hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {ownerTab === 'moderation' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  User Reports ({state.reports.length})
                </h3>
                {state.reports.length === 0 ? (
                  <p className="text-xs text-slate-500">No open reports.</p>
                ) : (
                  state.reports.map((r) => (
                    <div key={r.id} className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {r.target_type}: {r.target_id} ({r.status})
                        </p>
                        <p className="text-slate-500">By @{r.reporter_username} — {r.reason}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/moderation/reports/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'resolved' }),
                          });
                          await loadOwnerState();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                      >
                        Resolve
                      </button>
                    </div>
                  ))
                )}
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Recent Comments ({state.recentComments.length})
                </h3>
                {state.recentComments.length === 0 ? (
                  <p className="text-xs text-slate-500">No comments recorded yet.</p>
                ) : (
                  state.recentComments.map((c) => (
                    <div key={c.id} className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">@{c.authorUsername}</p>
                        <p className="text-slate-500">{c.content}</p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/owner/moderation/comments/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ isHidden: !c.isHidden }),
                          });
                          await loadOwnerState();
                        }}
                        className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold"
                      >
                        {c.isHidden ? 'Restore' : 'Hide'}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {ownerTab === 'settings' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveSettingsAndCompany}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  Homepage, Languages, Company Info & Platform Settings
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Featured Hero Broadcast</label>
                    <select
                      value={editSettings.featuredHeroMediaId}
                      onChange={(e) => setEditSettings({ ...editSettings, featuredHeroMediaId: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      {state.allMedia.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Default Language</label>
                    <select
                      value={editSettings.defaultLanguage}
                      onChange={(e) => setEditSettings({ ...editSettings, defaultLanguage: e.target.value as LanguageCode })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="en">English (LTR)</option>
                      <option value="ar">العربية (RTL)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Contact Email</label>
                    <input
                      type="email"
                      value={editCompany.contactEmail}
                      onChange={(e) => setEditCompany({ ...editCompany, contactEmail: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Headquarters / Location</label>
                    <input
                      type="text"
                      value={editCompany.headquarters}
                      onChange={(e) => setEditCompany({ ...editCompany, headquarters: e.target.value })}
                      placeholder="Cairo, Egypt"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Official Phone</label>
                    <input
                      type="text"
                      value={editCompany.contactPhone || ''}
                      onChange={(e) => setEditCompany({ ...editCompany, contactPhone: e.target.value })}
                      placeholder="+20 114 948 3721"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">WhatsApp</label>
                    <input
                      type="text"
                      value={editCompany.whatsapp || ''}
                      onChange={(e) => setEditCompany({ ...editCompany, whatsapp: e.target.value })}
                      placeholder="+20 114 948 3721"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={editCompany.sloganEn}
                    onChange={(e) => setEditCompany({ ...editCompany, sloganEn: e.target.value })}
                    placeholder="Official Slogan (EN)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                  <input
                    type="text"
                    value={editCompany.sloganAr}
                    onChange={(e) => setEditCompany({ ...editCompany, sloganAr: e.target.value })}
                    placeholder="الشعار الرسمي (AR)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>

                <textarea
                  rows={2}
                  value={editCompany.aboutEn}
                  onChange={(e) => setEditCompany({ ...editCompany, aboutEn: e.target.value })}
                  placeholder="Company About (English)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />

                <div className="flex flex-wrap gap-4 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editSettings.allowPublicRegistration}
                      onChange={(e) => setEditSettings({ ...editSettings, allowPublicRegistration: e.target.checked })}
                      className="accent-amber-500"
                    />
                    Allow Public Registration
                  </label>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={editSettings.showAnnouncementsBar}
                      onChange={(e) => setEditSettings({ ...editSettings, showAnnouncementsBar: e.target.checked })}
                      className="accent-amber-500"
                    />
                    Show Announcements Banner
                  </label>
                </div>

                <button type="submit" className="px-5 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold">
                  Publish Settings & Company Info
                </button>
              </form>

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Social Integrations & OAuth Configuration Status
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {state.oauthProviders.map((prov) => (
                    <div key={prov.provider} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900 dark:text-white">{prov.label}</span>
                        <span className={prov.configured ? 'text-emerald-500 font-semibold' : 'text-amber-500 font-semibold'}>
                          {prov.configured ? 'Configured' : 'Awaiting Secrets'}
                        </span>
                      </div>
                      <p className="text-slate-500">{prov.requirementsNote}</p>
                      <p className="font-mono text-[11px] text-slate-400 break-all">
                        Callback: {window.location.origin}{prov.callbackPath}
                      </p>
                      <p className="font-mono text-[11px] text-slate-400">
                        Env: {prov.requiredEnvVars.join(', ')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {state.messagingStatus && (
                <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    Production OTP Verification & Messaging Readiness
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">Email OTP (6-Digit)</span>
                        <span
                          className={
                            state.messagingStatus.email.isProductionDelivery
                              ? 'text-emerald-500 font-semibold'
                              : 'text-amber-500 font-semibold'
                          }
                        >
                          {state.messagingStatus.email.isProductionDelivery ? 'Production Ready' : 'Preview Mode Only'}
                        </span>
                      </div>
                      <p className="font-medium text-slate-700 dark:text-slate-300">
                        {state.messagingStatus.email.modeLabel}
                      </p>
                      <p className="text-slate-500">{state.messagingStatus.email.note}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        Env: {state.messagingStatus.email.requiredEnvVars.join(', ')} (or RESEND_API_KEY)
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">SMS OTP Verification</span>
                        <span className="text-amber-500 font-semibold">Not Configured</span>
                      </div>
                      <p className="font-medium text-slate-700 dark:text-slate-300">
                        {state.messagingStatus.sms.modeLabel}
                      </p>
                      <p className="text-slate-500">{state.messagingStatus.sms.note}</p>
                      <p className="font-mono text-[11px] text-slate-400">
                        Env: {state.messagingStatus.sms.requiredEnvVars.join(', ')}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {ownerTab === 'inbox' && (
            <div className="space-y-6">
              {/* Contact Messages Inbox */}
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Inbox className="w-4 h-4 text-amber-500" />
                  Contact Messages & Submissions Inbox ({(state.contactMessages || []).length})
                </h3>
                {(state.contactMessages || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No messages received yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(state.contactMessages || []).map((msg) => (
                      <div key={msg.id} className="py-3 flex flex-wrap items-start justify-between gap-3 text-xs">
                        <div className="space-y-1 min-w-[220px] flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-amber-600 dark:text-amber-400 uppercase">{msg.topic}</span>
                            <span className="font-semibold text-slate-900 dark:text-white">{msg.subject}</span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono">
                              {msg.status}
                            </span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">{msg.message}</p>
                          <p className="text-[11px] text-slate-500">
                            From {msg.senderName} ({msg.senderEmail}) · {new Date(msg.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/owner/contact-messages/${msg.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'in_review' }),
                              });
                              await loadOwnerState();
                            }}
                            className="px-2.5 py-1 rounded bg-slate-200 dark:bg-slate-800 font-semibold"
                          >
                            Review
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/owner/contact-messages/${msg.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: 'resolved' }),
                              });
                              await loadOwnerState();
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold"
                          >
                            Resolve
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Official ONE JUNUBI Anthem Showcase Configuration */}
              <form
                onSubmit={handleSaveAnthem}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Music className="w-4 h-4 text-amber-500" />
                  Official ONE JUNUBI Anthem & Brand Showcase
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={anthemForm.title}
                    onChange={(e) => setAnthemForm({ ...anthemForm, title: e.target.value })}
                    placeholder="Anthem Title (EN)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={anthemForm.titleAr}
                    onChange={(e) => setAnthemForm({ ...anthemForm, titleAr: e.target.value })}
                    placeholder="العنوان بالعربية"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={anthemForm.artist}
                    onChange={(e) => setAnthemForm({ ...anthemForm, artist: e.target.value })}
                    placeholder="Artist / Collective"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={anthemForm.audioOrVideoUrl}
                      onChange={(e) => setAnthemForm({ ...anthemForm, audioOrVideoUrl: e.target.value })}
                      placeholder="Direct Audio/Video URL (or /uploads/...)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <label className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:border-amber-500 shrink-0">
                      <Upload className="w-3.5 h-3.5 text-amber-500" />
                      {uploadingTarget === 'anthem-media' ? '...' : 'Audio'}
                      <input
                        type="file"
                        accept="audio/mpeg,audio/mp4,video/mp4"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            uploadAssetFile(file, 'anthem-media', (url) =>
                              setAnthemForm((prev) => ({
                                ...prev,
                                audioOrVideoUrl: url,
                                playbackKind: file.type === 'video/mp4' ? 'mp4' : 'audio',
                              })),
                            );
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={anthemForm.youtubeId}
                    onChange={(e) => setAnthemForm({ ...anthemForm, youtubeId: e.target.value })}
                    placeholder="Official YouTube Video ID or URL"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <select
                    value={anthemForm.playbackKind}
                    onChange={(e) =>
                      setAnthemForm({ ...anthemForm, playbackKind: e.target.value as OfficialAnthemConfig['playbackKind'] })
                    }
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="audio">Audio Master</option>
                    <option value="mp4">Video (MP4)</option>
                    <option value="youtube">Official YouTube</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <div className="sm:col-span-6 flex items-center gap-1.5">
                    <input
                      type="text"
                      value={anthemForm.posterUrl}
                      onChange={(e) => setAnthemForm({ ...anthemForm, posterUrl: e.target.value })}
                      placeholder="Poster Artwork URL (/assets/aistudio/... or /uploads/...)"
                      className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <label className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer hover:border-amber-500 shrink-0">
                      <Upload className="w-3.5 h-3.5 text-amber-500" />
                      {uploadingTarget === 'anthem-poster' ? '...' : 'Poster'}
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            uploadAssetFile(file, 'anthem-poster', (url) =>
                              setAnthemForm((prev) => ({ ...prev, posterUrl: url })),
                            );
                          }
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <select
                    value=""
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      const [url, poster, title] = val.split('|');
                      setAnthemForm({
                        ...anthemForm,
                        audioOrVideoUrl: url,
                        posterUrl: poster,
                        title: title || anthemForm.title,
                        playbackKind: 'audio',
                      });
                    }}
                    className="sm:col-span-4 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="">Quick-pick Official Supplied Track...</option>
                    <option value="/assets/aistudio/ONE_JUNUBI_9204ddf5.mp3|/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png|ONE JUNUBI — Official Anthem">
                      ONE JUNUBI — Official Anthem (4:08)
                    </option>
                    <option value="/assets/aistudio/One_Junubi__1__cdb3b9f3.mp3|/assets/aistudio/One_Junubi__More_Than_Media_f98cc6b7.png|One Junubi / Ana Junubi">
                      One Junubi / Ana Junubi (3:18)
                    </option>
                    <option value="/assets/aistudio/Afrobeat_Anthem_36e218a0.mp3|/assets/aistudio/One_Junubi__One_World__One_Sound_993d9820.png|ONE JUNUBI Afrobeat Orchestra Anthem">
                      Afrobeat Orchestra Anthem (1:37)
                    </option>
                    <option value="/assets/aistudio/Afrobeat_Anthem__1__a383d404.mp3|/assets/aistudio/One_Junubi__A_Global_Media_Family-2_47f223e2.png|ONE JUNUBI Afrobeat Anthem (Alt)">
                      Afrobeat Anthem Alt Mix (1:37)
                    </option>
                    <option value="/assets/aistudio/Juba_Street_Dance_27ec0771.mp3|/assets/aistudio/One_Junubi__More_Than_Media-1_d23fd4c9.png|Juba Street Dance">
                      Juba Street Dance (1:56)
                    </option>
                    <option value="/assets/aistudio/Juba_Street_Dance__1__9f055ff0.mp3|/assets/aistudio/One_Junubi__Unified_Creative_World_90afae12.png|Juba Street Dance (Extended)">
                      Juba Street Dance Extended (2:24)
                    </option>
                  </select>
                  <div className="sm:col-span-2 flex justify-end">
                    {anthemForm.posterUrl && (
                      <img
                        src={anthemForm.posterUrl}
                        alt="Anthem poster preview"
                        className="h-9 w-16 rounded object-cover bg-black border border-slate-700"
                      />
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={anthemForm.isDownloadable}
                      onChange={(e) => setAnthemForm({ ...anthemForm, isDownloadable: e.target.checked })}
                      className="accent-amber-500"
                    />
                    Allow Authorized Fan Download (direct ONE JUNUBI master only)
                  </label>
                  <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold">
                    Save Official Anthem
                  </button>
                </div>
              </form>

              {/* Event Ticket Publisher */}
              <form
                onSubmit={handleCreateEventTicket}
                className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3"
              >
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-amber-500" />
                  Publish Official Matchday Ticket / Event Pass
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    value={ticketTitle}
                    onChange={(e) => setTicketTitle(e.target.value)}
                    placeholder="Event Title"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={ticketVenue}
                    onChange={(e) => setTicketVenue(e.target.value)}
                    placeholder="Stadium / Venue"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="date"
                    value={ticketDate}
                    onChange={(e) => setTicketDate(e.target.value)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <input
                    type="text"
                    value={ticketCountry}
                    onChange={(e) => setTicketCountry(e.target.value)}
                    placeholder="Country"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={ticketPrice}
                    onChange={(e) => setTicketPrice(e.target.value)}
                    placeholder="Price Label (e.g. Free RSVP)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="url"
                    value={ticketUrl}
                    onChange={(e) => setTicketUrl(e.target.value)}
                    placeholder="Official Box Office URL (blank = RSVP)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    value={ticketQty}
                    onChange={(e) => setTicketQty(e.target.value)}
                    placeholder="Pass Count"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>
                <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold">
                  Publish Ticket Listing
                </button>
              </form>
            </div>
          )}

          {ownerTab === 'security' && (
            <div className="space-y-6">
              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
                <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-500" />
                  Security, Authentication & Admin Audit Trail ({(state.auditLogs || []).length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tracks logins, lockouts, OTP verification events, role changes, session revocations, and backup restores.
                </p>
                {(state.auditLogs || []).length === 0 ? (
                  <p className="text-xs text-slate-500">No security audit events logged yet.</p>
                ) : (
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(state.auditLogs || []).map((log) => (
                      <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-amber-600 dark:text-amber-400">{log.action}</span>{' '}
                          <span className="text-slate-700 dark:text-slate-200">
                            · {log.actorRole} ({log.actorId || 'anonymous'})
                          </span>
                          {log.detail && <span className="ms-2 text-slate-500">{log.detail}</span>}
                        </div>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {log.ipAddress} · {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {ownerTab === 'backups' && (
            <div className="space-y-6">
              {/* Backup Alerts */}
              {(state.backupAlerts || []).some((a) => !a.resolved) && (
                <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2">
                  <h4 className="text-xs font-display font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" />
                    Backup & Recovery Notifications
                  </h4>
                  {(state.backupAlerts || [])
                    .filter((a) => !a.resolved)
                    .map((al) => (
                      <div key={al.id} className="flex items-center justify-between gap-2 text-xs">
                        <span>
                          <strong>[{al.kind}]</strong> {al.message} ({new Date(al.createdAt).toLocaleString()})
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/owner/backups/alerts/${al.id}/resolve`, { method: 'PATCH' });
                            await loadOwnerState();
                          }}
                          className="px-2 py-0.5 rounded bg-white dark:bg-slate-800 text-[11px] font-semibold"
                        >
                          Dismiss
                        </button>
                      </div>
                    ))}
                </div>
              )}

              <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Database className="w-5 h-5 text-amber-500" />
                    <div>
                      <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                        4-Layer Backup, Encrypted Cloud Archive & Offline Recovery Pack
                      </h3>
                      <p className="text-xs text-slate-500">
                        Automatic scheduled ({settings.autoBackupIntervalHours}h) + Pre-Migration + AES-256-GCM Encrypted + Offline Pack + GitHub Hygiene
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRunIntegrity}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      <Activity className="w-3.5 h-3.5 text-emerald-500" />
                      Verify Integrity
                    </button>
                    <button
                      type="button"
                      disabled={verifyingRestore}
                      onClick={handleVerifyBackupRestore}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-semibold disabled:opacity-50"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {verifyingRestore ? 'Testing Restore...' : 'Verify Restore Round-Trip'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCreateBackup}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold"
                    >
                      Create Backup Now
                    </button>
                    <button
                      type="button"
                      onClick={handleExportBackup}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export JSON
                    </button>
                    <button
                      type="button"
                      onClick={handleExportOfflinePack}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                    >
                      <Download className="w-3.5 h-3.5 text-amber-500" />
                      Offline Recovery Pack
                    </button>
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                      <Upload className="w-3.5 h-3.5" />
                      Restore JSON
                      <input type="file" accept="application/json" className="hidden" onChange={handleRestoreFile} />
                    </label>
                  </div>
                </div>

                {/* 4-Layer Backup Status Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                      Layer A · Local Snapshot
                    </p>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      {state.backups.length > 0
                        ? `${state.backups.length} snapshot${state.backups.length === 1 ? '' : 's'} · ${state.backups[0].recordCount} records`
                        : 'No snapshots yet'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 truncate">
                      {state.backups.length > 0
                        ? `SHA-256: ${state.backups[0].sha256.slice(0, 12)}...`
                        : 'Click Create Backup Now'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                      Layer B · Offline Pack
                    </p>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      Ready to export
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Includes DB archive, asset manifest & recovery guide
                    </p>
                  </div>
                  <div
                    className={`rounded-xl border p-3 space-y-1.5 ${
                      cloudBackup?.configured
                        ? 'border-emerald-500/30 bg-emerald-500/5'
                        : 'border-amber-500/30 bg-amber-500/5'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-bold uppercase tracking-wide ${
                        cloudBackup?.configured
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      Layer C · Cloud Object Storage
                    </p>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      {cloudBackup?.configured
                        ? `${cloudBackup.providerLabel} · ${cloudBackup.bucket}`
                        : 'Not Connected (Secrets Required)'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {cloudBackup?.configured
                        ? cloudBackup.lastUploadAt
                          ? `Last upload: ${new Date(cloudBackup.lastUploadAt).toLocaleString()} (${cloudBackup.lastUploadRecords ?? 0} records · retain ${cloudBackup.retentionCount})`
                          : `Ready · Retention ${cloudBackup.retentionCount} snapshots`
                        : `Set: ${(cloudBackup?.missingEnvVars || ['CLOUD_BACKUP_ENDPOINT', 'CLOUD_BACKUP_BUCKET', 'BACKUP_ENCRYPTION_KEY']).slice(0, 3).join(', ')}`}
                    </p>
                    {cloudBackup?.lastRemoteRestoreTestAt && (
                      <p className={`text-[10px] font-mono ${cloudBackup.lastRemoteRestoreOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>
                        Remote restore: {cloudBackup.lastRemoteRestoreOk ? 'PASSED' : 'FAILED'} ({new Date(cloudBackup.lastRemoteRestoreTestAt).toLocaleDateString()})
                      </p>
                    )}
                    {cloudBackup?.lastError && (
                      <p className="text-[10px] text-red-500 truncate" title={cloudBackup.lastError}>
                        {cloudBackup.lastError}
                      </p>
                    )}
                    {user?.role === 'owner' && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={cloudBusy || !cloudBackup?.configured}
                          onClick={handleCloudUpload}
                          className="px-2 py-1 rounded bg-amber-500 text-slate-950 text-[10px] font-bold disabled:opacity-40"
                        >
                          Upload Now
                        </button>
                        <button
                          type="button"
                          disabled={cloudBusy || !cloudBackup?.configured}
                          onClick={handleCloudVerifyRestore}
                          className="px-2 py-1 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold disabled:opacity-40"
                        >
                          Test Remote Restore
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-1">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                      Layer D · GitHub Source
                    </p>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">
                      CI Workflows Ready
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Connect company repo via AI Studio GitHub button (.env & data excluded)
                    </p>
                  </div>
                </div>

                {/* Encrypted Cloud Backup & Cross-Device Recovery */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-display font-bold text-slate-900 dark:text-white">
                    <Lock className="w-4 h-4 text-amber-500" />
                    Encrypted Online / Cross-Device Recovery (AES-256-GCM + scrypt)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="password"
                      value={backupPassphrase}
                      onChange={(e) => setBackupPassphrase(e.target.value)}
                      placeholder="Encryption passphrase (min 8 chars, or uses BACKUP_ENCRYPTION_KEY)"
                      className="flex-1 min-w-[240px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleExportEncryptedBackup}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Encrypted (.ojenc)
                    </button>
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold">
                      <Upload className="w-3.5 h-3.5" />
                      Restore Encrypted (.ojenc)
                      <input type="file" accept=".json,.ojenc,application/json" className="hidden" onChange={handleRestoreEncryptedFile} />
                    </label>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    GitHub Repository Backup Policy: keep source code &amp; schema in GitHub while keeping <code>.env</code>, <code>data/</code>, and live secrets strictly outside Git.
                  </p>
                  <details className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/70 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <summary className="cursor-pointer font-semibold text-slate-900 dark:text-white select-none">
                      Disaster Recovery Instructions (Owner Runbook)
                    </summary>
                    <ol className="mt-2 space-y-1.5 list-decimal list-inside leading-relaxed">
                      <li>
                        <strong>Check Health First:</strong> Click <em>Verify Integrity</em> / <em>Test Restore</em> above to verify SQLite integrity, zero orphans, and 33-table round-trip parity without modifying live data.
                      </li>
                      <li>
                        <strong>Layer A (Local Snapshot):</strong> Snapshots are saved automatically to <code>data/backups/</code> (latest 25 kept). Click <em>Restore Backup</em> to load a verified snapshot JSON; a safety snapshot is captured beforehand.
                      </li>
                      <li>
                        <strong>Layer B (Offline Recovery Pack):</strong> Download the <code>ONE_JUNUBI_OFFLINE_PACK_V1</code> file and store it off-device with <code>data/uploads/</code>. Restore its <code>archive</code> object via <em>Restore Backup</em> on a fresh server.
                      </li>
                      <li>
                        <strong>Layer C (Encrypted Cloud S3/R2/B2):</strong> Set <code>CLOUD_BACKUP_ENDPOINT</code>, <code>CLOUD_BACKUP_BUCKET</code>, <code>CLOUD_BACKUP_ACCESS_KEY_ID</code>, <code>CLOUD_BACKUP_SECRET_ACCESS_KEY</code>, and <code>BACKUP_ENCRYPTION_KEY</code> in server secrets. Use <em>Upload Now</em> and <em>Test Remote Restore</em> to verify remote decryption and full 33-table restore parity.
                      </li>
                      <li>
                        <strong>Encrypted File Restore (.ojenc):</strong> Upload an exported <code>.ojenc</code> archive above with its passphrase (or matching <code>BACKUP_ENCRYPTION_KEY</code>). Tampered files are rejected automatically.
                      </li>
                      <li>
                        <strong>Failure Alerts &amp; GitHub Recovery:</strong> Any snapshot or cloud upload failure logs an alert in <code>backup_alerts</code> (shown above) and should be resolved before pruning old archives. To rebuild the server from GitHub, clone the private company repository, configure server environment secrets, start the app, and restore the latest verified backup archive.
                      </li>
                    </ol>
                    <p className="mt-2 text-[10px] text-slate-500">
                      Transient/secret tables (<code>otp_challenges</code>, <code>user_sessions</code>, <code>rate_limits</code>, <code>provider_secrets</code>) are intentionally excluded from backups for security. Full runbook: <code>docs/BACKUP_AND_RECOVERY.md</code>.
                    </p>
                  </details>
                </div>

                {/* Integrity status */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`w-4 h-4 ${state.integrity.ok ? 'text-emerald-500' : 'text-red-500'}`} />
                    <span className="font-semibold text-slate-900 dark:text-white">
                      SQLite Integrity: {state.integrity.sqliteIntegrity} · Orphaned Records: {state.integrity.orphanedRecords}
                    </span>
                  </div>
                  <span className="font-mono text-slate-500 tabular-nums">
                    Checked {new Date(state.integrity.checkedAt).toLocaleString()}
                  </span>
                </div>

                {restoreReport && (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-4 space-y-2 text-xs">
                    <p className="font-bold text-emerald-700 dark:text-emerald-300">
                      {restoreReport.ok
                        ? `Round-Trip Restore Parity PASSED (${restoreReport.restoredRecords} records verified · SHA-256 ${restoreReport.archiveSha256.slice(0, 12)}... at ${new Date(restoreReport.checkedAt).toLocaleTimeString()})`
                        : `Round-Trip Verification Error: ${restoreReport.error || 'Mismatch detected'}`}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 font-mono text-[11px]">
                      {Object.entries(restoreReport.tableCounts).map(([tableName, counts]) => (
                        <div key={tableName} className="rounded bg-white dark:bg-slate-900 px-2 py-1 border border-slate-200 dark:border-slate-800">
                          {tableName}: {counts.restored}/{counts.source} {counts.restored === counts.source ? 'OK' : 'DIFF'}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Backup logs */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {state.backups.map((b) => (
                    <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-mono font-semibold text-slate-900 dark:text-white">{b.filename}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          SHA-256: {b.sha256.slice(0, 24)}... · {b.recordCount} records · {b.kind}
                        </p>
                      </div>
                      <span className="text-slate-500 tabular-nums">{new Date(b.createdAt).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {ownerTab === 'audit' && (
            <MediaAuditDashboard
              lang={lang}
              isOwner={user?.role === 'owner'}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </div>
  );
};

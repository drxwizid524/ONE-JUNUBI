import { CheckCircle2, Clock, ExternalLink, MessageCircle, Music, Play, PlaySquare, Share2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type {
  CompanySocialAccount,
  CompanySocialCategory,
  CompanySocialPost,
  LanguageCode,
  OfficialAnthemConfig,
  UniverseItem,
} from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';
import { UniverseThumbnail } from './MediaArtwork.tsx';

interface CompanySocialHubViewProps {
  lang: LanguageCode;
  lowDataMode?: boolean;
  officialAnthem?: OfficialAnthemConfig | null;
  onPlayAnthem?: () => void;
  onPlayUniverseItem: (item: UniverseItem) => Promise<void>;
}

const POST_CATEGORIES: (CompanySocialCategory | 'all')[] = [
  'all',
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
];

export const CompanySocialHubView: React.FC<CompanySocialHubViewProps> = ({
  lang,
  lowDataMode = false,
  officialAnthem,
  onPlayAnthem,
  onPlayUniverseItem,
}) => {
  const [accounts, setAccounts] = useState<CompanySocialAccount[]>([]);
  const [posts, setPosts] = useState<CompanySocialPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [platform, setPlatform] = useState('all');
  const [category, setCategory] = useState<CompanySocialCategory | 'all'>('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    const params = new URLSearchParams();
    if (platform !== 'all') params.set('platform', platform);
    if (category !== 'all') params.set('category', category);

    apiRequest<{ accounts: CompanySocialAccount[]; posts: CompanySocialPost[] }>(
      `/api/universe/social-hub?${params}`,
    )
      .then((res) => {
        if (!active) return;
        setAccounts(res.accounts);
        setPosts(res.posts);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [platform, category]);

  const handlePlaySocialPost = async (post: CompanySocialPost) => {
    const item: UniverseItem = {
      id: `uni-social-${post.id}`,
      externalId: post.externalId || post.id,
      dedupHash: post.id,
      domain: 'video',
      mediaType: 'YOUTUBE_VIDEO',
      contentFormat: post.youtubeId ? 'clip' : 'directory_only',
      subCategory: post.category,
      title: post.title,
      titleAr: post.titleAr || post.title,
      summary: post.summary,
      summaryAr: post.summaryAr || post.summary,
      region: 'south_sudan',
      country: 'South Sudan / Egypt',
      countryAr: 'جنوب السودان / مصر',
      language: 'English / Arabic',
      creatorOrPublisher: 'ONE JUNUBI Official',
      sourceProvider: post.platform === 'youtube' ? 'YouTube @onejunubi' : 'ONE JUNUBI Official',
      sourceUrl: post.mediaUrl || 'https://www.youtube.com/@onejunubi',
      playbackUrl: post.playbackUrl,
      youtubeId: post.youtubeId,
      playbackKind: post.youtubeId ? 'youtube' : 'external',
      isPlayable: Boolean(post.youtubeId || post.playbackUrl),
      isLive: false,
      streamHealth: post.youtubeId ? 'verified' : 'external_only',
      thumbnailUrl: post.thumbnailUrl,
      publishedAt: post.publishedAt,
      eventDate: '',
      locationText: 'Cairo, Egypt',
      watchProviders: ['ONE JUNUBI Official'],
      metricLabel: post.category,
      metricValue: null,
      isTrending: post.isFeatured,
      isFeatured: post.isFeatured,
      isApproved: true,
      isActive: true,
      createdAt: post.createdAt,
      updatedAt: post.publishedAt,
    };
    await onPlayUniverseItem(item);
  };

  const statusBadge = (acc: CompanySocialAccount) => {
    if (acc.connectionStatus === 'rss_connected' || acc.connectionStatus === 'oauth_connected') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
          <CheckCircle2 className="w-3 h-3" />
          {lang === 'ar' ? 'متصل ومزامن' : 'Live RSS Connected'}
        </span>
      );
    }
    if (acc.connectionStatus === 'direct_contact') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
          <MessageCircle className="w-3 h-3" />
          {lang === 'ar' ? 'قناة تواصل مباشرة' : 'Verified Direct Channel'}
        </span>
      );
    }
    if (acc.connectionStatus === 'awaiting_profile_link') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold">
          <Clock className="w-3 h-3" />
          {lang === 'ar' ? 'بانتظار تأكيد الرابط الرسمي' : 'Awaiting Official Link'}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
        <Clock className="w-3 h-3" />
        {lang === 'ar' ? 'رابط رسمي · بانتظار API' : 'Official Link · API Optional'}
      </span>
    );
  };

  return (
    <section className="space-y-6">
      {/* Official ONE JUNUBI Anthem & Brand Showcase */}
      {officialAnthem && (
        <div className="rounded-2xl overflow-hidden bg-slate-950 border border-amber-500/30 grid grid-cols-1 md:grid-cols-12 items-center">
          <div className="md:col-span-5 bg-black flex items-center justify-center">
            <img
              src={officialAnthem.posterUrl || '/assets/aistudio/One_Junubi__One_Sound_d0a57bb0.png'}
              alt={lang === 'ar' ? officialAnthem.titleAr : officialAnthem.title}
              className="w-full max-h-64 object-cover"
            />
          </div>
          <div className="md:col-span-7 p-6 space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400">
              <Music className="w-4 h-4" />
              <span>{lang === 'ar' ? 'النشيد الرسمي والهوية الصوتية' : 'Official ONE JUNUBI Theme & Sound Showcase'}</span>
            </div>
            <h3 className="text-xl font-display font-bold text-white">
              {lang === 'ar' ? officialAnthem.titleAr : officialAnthem.title}
            </h3>
            <p className="text-xs text-slate-300">
              {officialAnthem.artist} · {lang === 'ar' ? officialAnthem.summaryAr : officialAnthem.summary}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {(officialAnthem.audioOrVideoUrl || officialAnthem.youtubeId) && onPlayAnthem ? (
                <button
                  type="button"
                  onClick={onPlayAnthem}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {lang === 'ar' ? 'تشغيل النشيد الرسمي' : 'Play Official Anthem'}
                </button>
              ) : (
                <span className="text-xs text-slate-400">
                  {lang === 'ar'
                    ? 'يمكن للمالك أو المحرر رفع ملف الصوت/الفيديو من لوحة المالك.'
                    : 'Upload or link the official audio/video master in Owner Studio.'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Official Company Identity Poster & Emblem Showcase */}
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
        <div className="md:col-span-5 rounded-xl overflow-hidden bg-slate-950 border border-slate-800">
          <img
            src="/assets/aistudio/One_Junubi__Unified_Creative_World_90afae12.png"
            alt="ONE JUNUBI — A Creative Media & Development Company"
            className="w-full aspect-square object-cover"
          />
        </div>
        <div className="md:col-span-7 space-y-4">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/Glossy_One_Junubi_Emblem__1__-_Copy_3d43bf28.png"
              alt="ONE JUNUBI Official Emblem"
              className="w-14 h-14 rounded-xl bg-black object-contain border border-amber-500/40 shrink-0"
            />
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                {lang === 'ar' ? 'شركة إعلام وتطوير إبداعي · القاهرة، مصر' : 'A Creative Media & Development Company · Cairo, Egypt'}
              </p>
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-white">
                ONE JUNUBI — ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME
              </h3>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {lang === 'ar'
              ? 'نقدم خدمات الإعلام الرقمي والموسيقى والصوتيات وإنتاج الفيديو والتسويق والترويج والمشاريع الإبداعية والأخبار والمعلومات وترويج المواهب والتقنية الرقمية.'
              : 'Digital Media · Music & Audio · Video Production · Marketing & Promotion · Creative Projects · News & Information · Talent Promotion · Digital Technology.'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <a
              href="mailto:onejunubi.2020@gmail.com"
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 font-medium text-slate-800 dark:text-slate-200 hover:border-amber-500 truncate"
            >
              onejunubi.2020@gmail.com
            </a>
            <a
              href="https://wa.me/201149483721"
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 truncate"
            >
              WhatsApp / Call: +20 114 948 3721
            </a>
          </div>
        </div>
      </div>

      {/* Header */}
      <div className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl md:text-2xl font-display font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <Share2 className="w-5 h-5 text-amber-500" />
              {lang === 'ar' ? 'المركز الاجتماعي الرسمي لشركة ون جنوبي' : 'ONE JUNUBI Official Social Media Hub'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'ar'
                ? 'الحسابات الرسمية لشركة ONE JUNUBI ومنشورات الموسيقى والكوميديا والترفيه والأخبار والفعاليات والتحديثات.'
                : 'Verified ONE JUNUBI official channels — @onejunubi YouTube live sync, Facebook, TikTok (@onejunubi64), and WhatsApp (+20 114 948 3721).'}
            </p>
          </div>
        </div>

        {/* Official Brand Channels Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-display font-bold uppercase text-slate-900 dark:text-white">
                    {acc.platform}
                  </span>
                  {acc.itemsSynced > 0 && (
                    <span className="text-[11px] font-mono tabular-nums text-slate-500">{acc.itemsSynced}</span>
                  )}
                </div>
                <p className="text-xs font-semibold text-amber-600 dark:text-amber-400 truncate">
                  {acc.handle || acc.displayName}
                </p>
                <div>{statusBadge(acc)}</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{acc.notes}</p>
              </div>

              {acc.officialUrl ? (
                <a
                  href={acc.officialUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:text-amber-500"
                >
                  <span>{lang === 'ar' ? 'فتح الحساب الرسمي' : 'Open Official'}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ) : (
                <span className="text-[11px] text-slate-400 italic">
                  {lang === 'ar' ? 'يُضاف من لوحة المالك' : 'Configure in Owner Studio'}
                </span>
              )}
            </div>
          ))}
        </div>

        {/* Category & Platform Filters */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {POST_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  category === cat
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {cat === 'all' ? (lang === 'ar' ? 'كل التصنيفات' : 'All Categories') : cat}
              </button>
            ))}
          </div>

          <select
            aria-label={lang === 'ar' ? 'المنصة' : 'Platform'}
            value={platform}
            onChange={(e) => setPlatform(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs"
          >
            <option value="all">{lang === 'ar' ? 'جميع المنصات' : 'All Platforms'}</option>
            <option value="youtube">YouTube (@onejunubi)</option>
            <option value="tiktok">TikTok (@onejunubi64)</option>
            <option value="facebook">Facebook</option>
            <option value="instagram">Instagram</option>
            <option value="one_junubi">ONE JUNUBI Direct</option>
          </select>
        </div>
      </div>

      {/* Categorized Official Posts & Videos */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-8 text-center text-xs text-slate-500">
          {lang === 'ar' ? 'جارٍ تحميل المنشورات الرسمية...' : 'Loading official brand updates...'}
        </div>
      ) : posts.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] p-8 text-center text-xs text-slate-500">
          {lang === 'ar'
            ? 'لا توجد منشورات في هذا التصنيف حالياً.'
            : 'No published posts in this category yet. Sync @onejunubi YouTube or publish posts in Owner Studio.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {posts.map((post) => {
            const title = lang === 'ar' ? post.titleAr || post.title : post.title;
            const summary = lang === 'ar' ? post.summaryAr || post.summary : post.summary;
            return (
              <article
                key={post.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <UniverseThumbnail
                    src={post.thumbnailUrl}
                    alt={title}
                    title={title}
                    category={post.youtubeId ? 'youtube_video' : 'event'}
                    region="south_sudan"
                    providerName={`ONE JUNUBI · ${post.platform}`}
                    lowDataMode={lowDataMode}
                    className="h-40 w-full"
                  />
                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-amber-600 dark:text-amber-400">{post.category}</span>
                      <span className="uppercase font-mono text-slate-500">{post.platform}</span>
                    </div>
                    <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white line-clamp-2">
                      {title}
                    </h3>
                    {summary && <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-3">{summary}</p>}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  {post.youtubeId || post.playbackUrl ? (
                    <button
                      type="button"
                      onClick={() => handlePlaySocialPost(post)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {lang === 'ar' ? 'تشغيل' : 'Watch'}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <PlaySquare className="w-3.5 h-3.5 text-amber-500" />
                      {post.category}
                    </span>
                  )}

                  {post.mediaUrl && (
                    <a
                      href={post.mediaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                    >
                      <span>{lang === 'ar' ? 'المصدر الرسمي' : 'Official Link'}</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};

import {
  Bell,
  Bookmark,
  Check,
  Flag,
  Heart,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  Plus,
  Send,
  Share2,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { t } from '../i18n/translations.ts';
import type {
  CommentItem,
  CommunityPage,
  FollowRequestItem,
  LanguageCode,
  MediaRegion,
  NotificationItem,
  PostItem,
  PublicCreator,
  UserProfile,
} from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';

interface SocialCommunityViewProps {
  lang: LanguageCode;
  user: UserProfile | null;
  creators: PublicCreator[];
  communityPages: CommunityPage[];
  notifications: NotificationItem[];
  followRequests: FollowRequestItem[];
  onRefreshBootstrap: () => Promise<void>;
  onOpenAuth: () => void;
  onNotify: (msg: string) => void;
}

export const SocialCommunityView: React.FC<SocialCommunityViewProps> = ({
  lang,
  user,
  creators,
  communityPages,
  notifications,
  followRequests,
  onRefreshBootstrap,
  onOpenAuth,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<'feed' | 'pages' | 'requests' | 'notifications'>('feed');
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);

  // Composer state
  const [postKind, setPostKind] = useState<'post' | 'photo' | 'video' | 'story'>('post');
  const [content, setContent] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video' | 'audio'>('none');
  const [targetPageId, setTargetPageId] = useState<string>('');
  const [publishing, setPublishing] = useState(false);

  // Active Story Viewer
  const [activeStory, setActiveStory] = useState<PostItem | null>(null);

  // Comments Drawer
  const [openCommentsPostId, setOpenCommentsPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommentItem[]>>({});
  const [commentDraft, setCommentDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ postId: string; comment: CommentItem } | null>(null);

  // Create Page Form
  const [showCreatePage, setShowCreatePage] = useState(false);
  const [pageName, setPageName] = useState('');
  const [pageCategory, setPageCategory] = useState('Culture & Music');
  const [pageRegion, setPageRegion] = useState<MediaRegion>('south_sudan');
  const [pageCountry, setPageCountry] = useState('South Sudan');
  const [pageDesc, setPageDesc] = useState('');
  const [pagePrivate, setPagePrivate] = useState(false);

  const loadFeed = async () => {
    setLoadingFeed(true);
    try {
      const res = await apiRequest<{ posts: PostItem[] }>('/api/social/feed');
      setPosts(res.posts);
    } catch {
      setPosts([]);
    } finally {
      setLoadingFeed(false);
    }
  };

  useEffect(() => {
    loadFeed();
  }, [user?.id]);

  const stories = posts.filter((p) => p.kind === 'story');
  const feedPosts = posts.filter((p) => p.kind !== 'story');

  const handleUploadMedia = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await apiRequest<{ url: string }>('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({ mimeType: file.type, dataBase64: reader.result }),
        });
        setMediaUrl(res.url);
        if (file.type.startsWith('video/')) {
          setMediaType('video');
          if (postKind === 'post') setPostKind('video');
        } else if (file.type.startsWith('audio/')) {
          setMediaType('audio');
        } else {
          setMediaType('image');
          if (postKind === 'post') setPostKind('photo');
        }
        onNotify(lang === 'ar' ? 'تم رفع الملف بنجاح' : 'Media uploaded');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Upload failed');
      }
    };
    reader.readAsDataURL(file);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!content.trim() && !mediaUrl.trim()) return;
    setPublishing(true);
    try {
      const res = await apiRequest<{ post: PostItem }>('/api/social/posts', {
        method: 'POST',
        body: JSON.stringify({
          kind: postKind,
          content,
          mediaUrl,
          mediaType: mediaUrl ? (mediaType === 'none' ? 'image' : mediaType) : 'none',
          pageId: targetPageId || null,
        }),
      });
      setPosts((prev) => [res.post, ...prev]);
      setContent('');
      setMediaUrl('');
      setMediaType('none');
      onNotify(lang === 'ar' ? 'تم النشر بنجاح' : 'Published to ONE JUNUBI Community');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Publish failed');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleLike = async (postId: string) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      const res = await apiRequest<{ liked: boolean }>(`/api/social/posts/${postId}/like`, { method: 'POST' });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                viewerHasLiked: res.liked,
                likesCount: res.liked ? p.likesCount + 1 : Math.max(0, p.likesCount - 1),
              }
            : p,
        ),
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleSharePost = async (post: PostItem) => {
    try {
      await apiRequest(`/api/social/posts/${post.id}/share`, { method: 'POST' });
      setPosts((prev) => prev.map((p) => (p.id === post.id ? { ...p, sharesCount: p.sharesCount + 1 } : p)));
      if (navigator.share) {
        await navigator.share({ title: post.authorName, text: post.content, url: window.location.href }).catch(() => {});
      } else {
        await navigator.clipboard?.writeText(`${post.authorName}: ${post.content}`).catch(() => {});
      }
      onNotify(lang === 'ar' ? 'تمت المشاركة' : 'Post shared');
    } catch {
      // ignore
    }
  };

  const handleSavePost = async (postId: string) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      const res = await apiRequest<{ saved: boolean }>('/api/social/save', {
        method: 'POST',
        body: JSON.stringify({ itemType: 'post', itemId: postId }),
      });
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, viewerHasSaved: res.saved } : p)));
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handleToggleComments = async (postId: string) => {
    if (openCommentsPostId === postId) {
      setOpenCommentsPostId(null);
      return;
    }
    setOpenCommentsPostId(postId);
    try {
      const res = await apiRequest<{ comments: CommentItem[] }>(`/api/social/comments?postId=${postId}`);
      setCommentsByPost((prev) => ({ ...prev, [postId]: res.comments }));
    } catch {
      // ignore
    }
  };

  const handleAddComment = async (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    if (!commentDraft.trim()) return;
    try {
      const parentId = replyingTo?.postId === postId ? replyingTo.comment.id : null;
      const res = await apiRequest<{ comment: CommentItem }>('/api/social/comments', {
        method: 'POST',
        body: JSON.stringify({ postId, parentId, content: commentDraft }),
      });
      setCommentsByPost((prev) => ({ ...prev, [postId]: [...(prev[postId] || []), res.comment] }));
      setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, commentsCount: p.commentsCount + 1 } : p)));
      setCommentDraft('');
      setReplyingTo(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Comment failed');
    }
  };

  const handleReportPost = async (postId: string) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      await apiRequest('/api/social/report', {
        method: 'POST',
        body: JSON.stringify({ targetType: 'post', targetId: postId, reason: 'Community moderation review requested' }),
      });
      onNotify(lang === 'ar' ? 'تم إرسال البلاغ للمراجعة' : 'Report submitted for moderation review');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Report failed');
    }
  };

  const handleFollow = async (targetType: 'user' | 'page', targetId: string) => {
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      const res = await apiRequest<{ status: string }>('/api/social/follow', {
        method: 'POST',
        body: JSON.stringify({ targetType, targetId }),
      });
      await onRefreshBootstrap();
      await loadFeed();
      onNotify(
        res.status === 'pending'
          ? lang === 'ar'
            ? 'تم إرسال طلب المتابعة'
            : 'Follow request sent'
          : res.status === 'accepted'
            ? lang === 'ar'
              ? 'تمت المتابعة'
              : 'Following'
            : lang === 'ar'
              ? 'تم إلغاء المتابعة'
              : 'Unfollowed',
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Follow action failed');
    }
  };

  const handleRespondRequest = async (id: string, decision: 'accepted' | 'rejected') => {
    try {
      await apiRequest(`/api/social/follow-requests/${id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await onRefreshBootstrap();
      onNotify(decision === 'accepted' ? 'Request accepted' : 'Request declined');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onOpenAuth();
      return;
    }
    try {
      await apiRequest('/api/social/pages', {
        method: 'POST',
        body: JSON.stringify({
          name: pageName,
          nameAr: pageName,
          category: pageCategory,
          region: pageRegion,
          country: pageCountry,
          description: pageDesc,
          descriptionAr: pageDesc,
          isPrivate: pagePrivate,
        }),
      });
      setShowCreatePage(false);
      setPageName('');
      setPageDesc('');
      await onRefreshBootstrap();
      onNotify(lang === 'ar' ? 'تم إنشاء الصفحة' : 'Community page created');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create page');
    }
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/social/notifications/read', { method: 'POST' });
      await onRefreshBootstrap();
    } catch {
      // ignore
    }
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#13151C] border border-slate-200 dark:border-slate-800">
          {(
            [
              { id: 'feed', label: lang === 'ar' ? 'الخلاصة والقصص' : 'Feed & Stories' },
              { id: 'pages', label: `${t(lang, 'creatorsAndPages')} (${communityPages.length + creators.length})` },
              { id: 'requests', label: `${t(lang, 'followRequests')} (${followRequests.length})` },
              { id: 'notifications', label: `${t(lang, 'notifications')} (${unreadCount})` },
            ] as const
          ).map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setSubTab(tabItem.id)}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === tabItem.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => (user ? setShowCreatePage((s) => !s) : onOpenAuth())}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400"
        >
          <Plus className="w-4 h-4" />
          {lang === 'ar' ? 'إنشاء صفحة مجتمعية' : 'Create Community Page'}
        </button>
      </div>

      {/* Create Community Page Form */}
      {showCreatePage && (
        <form
          onSubmit={handleCreatePage}
          className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'إنشاء صفحة عامة أو خاصة' : 'Create Public or Private Community Page'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={pageName}
              onChange={(e) => setPageName(e.target.value)}
              placeholder={lang === 'ar' ? 'اسم الصفحة' : 'Page Name'}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={pageCategory}
              onChange={(e) => setPageCategory(e.target.value)}
              placeholder={lang === 'ar' ? 'الفئة' : 'Category'}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <select
              value={pageRegion}
              onChange={(e) => setPageRegion(e.target.value as MediaRegion)}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="south_sudan">South Sudan</option>
              <option value="africa">Africa</option>
              <option value="arabic">Arabic / MENA</option>
              <option value="europe">Europe</option>
              <option value="asia">Asia</option>
              <option value="international">International</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={pageCountry}
              onChange={(e) => setPageCountry(e.target.value)}
              placeholder={lang === 'ar' ? 'الدولة' : 'Country'}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={pagePrivate}
                onChange={(e) => setPagePrivate(e.target.checked)}
                className="w-4 h-4 accent-amber-500"
              />
              {lang === 'ar' ? 'صفحة خاصة (تتطلب موافقة للمتابعة والمحتوى)' : 'Private Page (requires follow request approval)'}
            </label>
          </div>
          <textarea
            rows={2}
            value={pageDesc}
            onChange={(e) => setPageDesc(e.target.value)}
            placeholder={lang === 'ar' ? 'وصف الصفحة...' : 'Page description...'}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreatePage(false)}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400"
            >
              {lang === 'ar' ? 'حفظ ونشر الصفحة' : 'Publish Page'}
            </button>
          </div>
        </form>
      )}

      {subTab === 'feed' && (
        <div className="space-y-6">
          {/* 24h Stories Strip */}
          <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-500" />
                {t(lang, 'stories')}
              </h3>
              <button
                type="button"
                onClick={() => {
                  if (!user) {
                    onOpenAuth();
                    return;
                  }
                  setPostKind('story');
                }}
                className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
              >
                + {lang === 'ar' ? 'أضف قصة (24 ساعة)' : 'Add 24h Story'}
              </button>
            </div>
            {stories.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'ar' ? 'لا توجد قصص نشطة حالياً. انشر أول قصة من النموذج أدناه.' : 'No active 24h stories yet. Publish a story using the composer below.'}
              </p>
            ) : (
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {stories.map((story) => (
                  <button
                    key={story.id}
                    type="button"
                    onClick={() => setActiveStory(story)}
                    className="flex flex-col items-center gap-1.5 shrink-0 w-20 text-center group"
                  >
                    <span className="w-14 h-14 rounded-full p-0.5 bg-gradient-to-tr from-amber-500 to-red-600 flex items-center justify-center">
                      <span className="w-full h-full rounded-full bg-slate-900 text-amber-400 flex items-center justify-center font-display font-bold text-base overflow-hidden">
                        {story.mediaUrl && story.mediaType === 'image' ? (
                          <img src={story.mediaUrl} alt={story.authorName} className="w-full h-full object-cover" />
                        ) : (
                          story.authorName[0]?.toUpperCase()
                        )}
                      </span>
                    </span>
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 truncate w-full">
                      {story.authorName}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Story Viewer Modal */}
          {activeStory && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
            >
              <div className="w-full max-w-md rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden">
                <div className="px-4 py-3 flex items-center justify-between border-b border-slate-800">
                  <div>
                    <p className="text-sm font-semibold text-white">{activeStory.authorName}</p>
                    <p className="text-xs text-slate-400">@{activeStory.authorUsername} · 24h Story</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveStory(null)}
                    aria-label="Close story"
                    className="w-8 h-8 rounded-lg text-slate-400 hover:text-white flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-6 space-y-4">
                  {activeStory.mediaUrl && activeStory.mediaType === 'image' && (
                    <img src={activeStory.mediaUrl} alt={activeStory.content} className="w-full rounded-xl max-h-80 object-cover" />
                  )}
                  {activeStory.mediaUrl && activeStory.mediaType === 'video' && (
                    <video src={activeStory.mediaUrl} controls autoPlay className="w-full rounded-xl max-h-80 bg-black" />
                  )}
                  <p className="text-base text-white">{activeStory.content}</p>
                </div>
              </div>
            </div>
          )}

          {/* Post / Photo / Video / Story Composer */}
          <form
            onSubmit={handlePublish}
            className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
                {(
                  [
                    { id: 'post', label: lang === 'ar' ? 'منشور' : 'Post' },
                    { id: 'photo', label: lang === 'ar' ? 'صورة' : 'Photo' },
                    { id: 'video', label: lang === 'ar' ? 'فيديو' : 'Video' },
                    { id: 'story', label: lang === 'ar' ? 'قصة' : 'Story' },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => setPostKind(k.id)}
                    className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                      postKind === k.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              {communityPages.length > 0 && (
                <select
                  aria-label="Publish target page"
                  value={targetPageId}
                  onChange={(e) => setTargetPageId(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="">{lang === 'ar' ? 'حسابي الشخصي' : 'Personal Feed'}</option>
                  {communityPages.map((pg) => (
                    <option key={pg.id} value={pg.id}>
                      {lang === 'ar' ? pg.nameAr : pg.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                user
                  ? lang === 'ar'
                    ? 'شارك خبراً أو صورة أو فيديو مع عائلة ون جنوبي...'
                    : 'Share a story, photo, video, or update with the ONE JUNUBI community...'
                  : lang === 'ar'
                    ? 'سجل الدخول للنشر في المجتمع...'
                    : 'Sign in to publish posts, photos, videos, and 24h stories...'
              }
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
            />

            {mediaUrl && (
              <div className="flex items-center justify-between rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                <span className="truncate">Attached ({mediaType}): {mediaUrl}</span>
                <button type="button" onClick={() => setMediaUrl('')} className="text-red-500 font-semibold ms-2">
                  Remove
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'رفع صورة / فيديو' : 'Upload Photo / Video'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,video/mp4,audio/mpeg"
                    className="hidden"
                    onChange={handleUploadMedia}
                  />
                </label>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-500">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <Video className="w-3.5 h-3.5" />
                  <span>PNG / JPG / MP4</span>
                </span>
              </div>

              <button
                type="submit"
                disabled={publishing}
                className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 disabled:opacity-50"
              >
                {publishing ? '...' : t(lang, 'publishPost')}
              </button>
            </div>
          </form>

          {/* Feed Posts */}
          {loadingFeed ? (
            <p className="text-sm text-slate-500">{t(lang, 'loading')}</p>
          ) : feedPosts.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center text-sm text-slate-500">
              {lang === 'ar' ? 'لا توجد منشورات بعد. كن أول من ينشر في المجتمع!' : 'No community posts yet. Publish the first update above.'}
            </div>
          ) : (
            <div className="space-y-4">
              {feedPosts.map((post) => (
                <article
                  key={post.id}
                  className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {post.authorAvatar ? (
                        <img src={post.authorAvatar} alt={post.authorName} className="w-10 h-10 rounded-full object-cover" />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-amber-500/15 text-amber-500 flex items-center justify-center font-display font-bold">
                          {post.authorName[0]?.toUpperCase()}
                        </div>
                      )}
                      <div>
                        <p className="text-sm font-display font-semibold text-slate-900 dark:text-white">
                          {post.authorName}
                          {post.pageName && (
                            <span className="font-normal text-amber-600 dark:text-amber-400"> → {post.pageName}</span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          @{post.authorUsername} · {new Date(post.createdAt).toLocaleString()}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleReportPost(post.id)}
                      aria-label="Report post"
                      className="text-slate-400 hover:text-red-500 p-1.5 rounded-lg"
                    >
                      <Flag className="w-4 h-4" />
                    </button>
                  </div>

                  {post.content && <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{post.content}</p>}

                  {post.mediaUrl && post.mediaType === 'image' && (
                    <img src={post.mediaUrl} alt="Post attachment" className="w-full max-h-96 object-cover rounded-xl border border-slate-200 dark:border-slate-800" />
                  )}
                  {post.mediaUrl && post.mediaType === 'video' && (
                    <video src={post.mediaUrl} controls className="w-full max-h-96 rounded-xl bg-black" />
                  )}
                  {post.mediaUrl && post.mediaType === 'audio' && (
                    <audio src={post.mediaUrl} controls className="w-full" />
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleLike(post.id)}
                        aria-label={`${t(lang, 'like')} (${post.likesCount})`}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors tabular-nums ${
                          post.viewerHasLiked
                            ? 'bg-red-500/10 text-red-500 font-semibold'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Heart className={`w-4 h-4 ${post.viewerHasLiked ? 'fill-current' : ''}`} />
                        <span>{post.likesCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleComments(post.id)}
                        aria-label={`${t(lang, 'comments')} (${post.commentsCount})`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 tabular-nums"
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>{post.commentsCount}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSharePost(post)}
                        aria-label={`${t(lang, 'share')} (${post.sharesCount})`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 tabular-nums"
                      >
                        <Share2 className="w-4 h-4" />
                        <span>{post.sharesCount}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSavePost(post.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-colors ${
                        post.viewerHasSaved
                          ? 'bg-amber-500/10 text-amber-500 font-semibold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Bookmark className={`w-4 h-4 ${post.viewerHasSaved ? 'fill-current' : ''}`} />
                      <span>{post.viewerHasSaved ? t(lang, 'saved') : t(lang, 'save')}</span>
                    </button>
                  </div>

                  {openCommentsPostId === post.id && (() => {
                    const list = commentsByPost[post.id] || [];
                    const knownIds = new Set(list.map((c) => c.id));
                    const childrenMap = new Map<string, CommentItem[]>();
                    for (const item of list) {
                      if (item.parentId && knownIds.has(item.parentId) && item.parentId !== item.id) {
                        const arr = childrenMap.get(item.parentId) || [];
                        arr.push(item);
                        childrenMap.set(item.parentId, arr);
                      }
                    }
                    const roots = list.filter((c) => !c.parentId || !knownIds.has(c.parentId) || c.parentId === c.id);
                    const visited = new Set<string>();
                    const renderNode = (c: CommentItem, depth: number): React.ReactNode => {
                      if (visited.has(c.id)) return null;
                      visited.add(c.id);
                      const replies = childrenMap.get(c.id) || [];
                      return (
                        <div key={c.id} className={depth > 0 ? 'ms-5 ps-3 border-s-2 border-amber-500/30 space-y-1.5' : 'space-y-1.5'}>
                          <div className="rounded-lg bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <span className="font-semibold text-slate-900 dark:text-amber-400">{c.authorName} </span>
                              <span className="text-slate-700 dark:text-slate-300 break-words">{c.content}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setReplyingTo({ postId: post.id, comment: c })}
                              className="shrink-0 text-[11px] font-semibold text-amber-600 dark:text-amber-400 hover:underline"
                            >
                              {lang === 'ar' ? 'رد' : 'Reply'}
                            </button>
                          </div>
                          {replies.map((r) => renderNode(r, depth + 1))}
                        </div>
                      );
                    };
                    return (
                      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                        {list.length === 0 ? (
                          <p className="text-xs text-slate-500">{t(lang, 'noComments')}</p>
                        ) : (
                          roots.map((c) => renderNode(c, 0))
                        )}
                        {replyingTo?.postId === post.id && (
                          <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                            <span className="truncate">
                              {lang === 'ar'
                                ? `الرد على @${replyingTo.comment.authorUsername}`
                                : `Replying to @${replyingTo.comment.authorUsername}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => setReplyingTo(null)}
                              className="font-semibold hover:underline shrink-0"
                            >
                              {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                            </button>
                          </div>
                        )}
                        <form onSubmit={(e) => handleAddComment(post.id, e)} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={commentDraft}
                            onChange={(e) => setCommentDraft(e.target.value)}
                            placeholder={
                              replyingTo?.postId === post.id
                                ? lang === 'ar'
                                  ? `اكتب رداً على @${replyingTo.comment.authorUsername}...`
                                  : `Write a reply to @${replyingTo.comment.authorUsername}...`
                                : t(lang, 'writeComment')
                            }
                            className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                          />
                          <button
                            type="submit"
                            aria-label={t(lang, 'send')}
                            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold"
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      </div>
                    );
                  })()}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'pages' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-500" />
              {lang === 'ar' ? 'صفحات المجتمع العامة والخاصة' : 'Public & Private Community Pages'}
            </h3>
            {communityPages.length === 0 ? (
              <p className="text-xs text-slate-500">
                {lang === 'ar' ? 'لا توجد صفحات مجتمعية بعد. أنشئ أول صفحة!' : 'No community pages created yet. Create the first page above.'}
              </p>
            ) : (
              <div className="space-y-3">
                {communityPages.map((pg) => (
                  <div key={pg.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          {lang === 'ar' ? pg.nameAr : pg.name}
                        </p>
                        {pg.isPrivate && <Lock className="w-3.5 h-3.5 text-amber-500" />}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {pg.category} · {pg.country} · <span className="tabular-nums">{pg.followersCount}</span> {lang === 'ar' ? 'متابع' : 'followers'}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                        {lang === 'ar' ? pg.descriptionAr : pg.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleFollow('page', pg.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                        pg.followStatus === 'accepted'
                          ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                          : pg.followStatus === 'pending'
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : 'bg-amber-500 text-slate-950'
                      }`}
                    >
                      {pg.followStatus === 'accepted'
                        ? t(lang, 'following')
                        : pg.followStatus === 'pending'
                          ? t(lang, 'requested')
                          : t(lang, 'follow')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-amber-500" />
              {lang === 'ar' ? 'الأعضاء والمبدعون المسجلون' : 'Registered Creators & Members'}
            </h3>
            {creators.length === 0 ? (
              <p className="text-xs text-slate-500">
                {lang === 'ar' ? 'لا يوجد مستخدمون مسجلون بعد.' : 'No registered members yet.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {creators.map((c) => (
                  <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{c.displayName}</p>
                        {c.isPrivate && <Lock className="w-3.5 h-3.5 text-amber-500" />}
                      </div>
                      <p className="text-xs text-slate-500">
                        @{c.username} · {c.country} · <span className="tabular-nums">{c.followersCount}</span> {lang === 'ar' ? 'متابع' : 'followers'}
                      </p>
                    </div>
                    {user?.id !== c.id && (
                      <button
                        type="button"
                        onClick={() => handleFollow('user', c.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                          c.followStatus === 'accepted'
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                            : c.followStatus === 'pending'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-amber-500 text-slate-950'
                        }`}
                      >
                        {c.followStatus === 'accepted'
                          ? t(lang, 'following')
                          : c.followStatus === 'pending'
                            ? t(lang, 'requested')
                            : t(lang, 'follow')}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === 'requests' && (
        <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
            {t(lang, 'followRequests')}
          </h3>
          {followRequests.length === 0 ? (
            <p className="text-xs text-slate-500">
              {lang === 'ar' ? 'لا توجد طلبات متابعة معلقة.' : 'No pending follow requests.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {followRequests.map((reqItem) => (
                <div key={reqItem.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {reqItem.followerName} (@{reqItem.followerUsername})
                    </p>
                    <p className="text-xs text-slate-500">
                      {reqItem.targetType === 'page' ? `Page: ${reqItem.targetName}` : 'Your Private Profile'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRespondRequest(reqItem.id, 'accepted')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                    >
                      {t(lang, 'accept')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRespondRequest(reqItem.id, 'rejected')}
                      className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold"
                    >
                      {t(lang, 'decline')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'notifications' && (
        <section className="rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-500" />
              {t(lang, 'notifications')}
            </h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkNotificationsRead}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400"
              >
                <Check className="w-3.5 h-3.5" />
                {lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all read'}
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500">
              {lang === 'ar' ? 'لا توجد إشعارات بعد.' : 'No notifications yet.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.map((n) => (
                <div key={n.id} className={`py-3 ${n.isRead ? 'opacity-70' : ''}`}>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {lang === 'ar' ? n.titleAr : n.title}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {lang === 'ar' ? n.bodyAr : n.body}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">{new Date(n.createdAt).toLocaleString()}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};

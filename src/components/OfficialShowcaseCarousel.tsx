import { ChevronLeft, ChevronRight, Mail, Share2 } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { AnnouncementItem, LanguageCode } from '../shared/types.ts';

interface ShowcaseSlide {
  id: string;
  imageUrl: string;
  titleEn: string;
  titleAr: string;
  captionEn: string;
  captionAr: string;
  actionTarget: 'tv' | 'radio' | 'music' | 'company_social';
  actionEn: string;
  actionAr: string;
}

const OFFICIAL_BANNER_SLIDES: ShowcaseSlide[] = [
  {
    id: 'global-family',
    imageUrl: '/assets/aistudio/One_Junubi__A_Global_Media_Family-2_47f223e2.png',
    titleEn: 'Welcome to ONE JUNUBI — Your Global Media Platform',
    titleAr: 'مرحباً بكم في ONE JUNUBI — منصتك الإعلامية العالمية',
    captionEn: 'More than media — a global family uniting Radio, TV, Video, Sports, Movies, News, Learning, and Community.',
    captionAr: 'أكثر من مجرد إعلام — عائلة عالمية تجمع الإذاعة والتلفزيون والفيديو والرياضة والسينما والأخبار والمجتمع.',
    actionTarget: 'tv',
    actionEn: 'Explore Live TV',
    actionAr: 'تصفح البث التلفزيوني',
  },
  {
    id: 'more-than-media-ss',
    imageUrl: '/assets/aistudio/One_Junubi__More_Than_Media_f98cc6b7.png',
    titleEn: 'ONE JUNUBI TV — Voice of South Sudan & the World',
    titleAr: 'تلفزيون ONE JUNUBI — صوت جنوب السودان والعالم',
    captionEn: 'Connecting Juba, Cairo, Africa, the Arab world, and the global diaspora with live broadcasting.',
    captionAr: 'نربط جوبا والقاهرة وأفريقيا والعالم العربي والشتات بالبث المباشر.',
    actionTarget: 'radio',
    actionEn: 'Listen to Radio',
    actionAr: 'استمع للإذاعات',
  },
  {
    id: 'more-than-media-global',
    imageUrl: '/assets/aistudio/One_Junubi__More_Than_Media-1_d23fd4c9.png',
    titleEn: 'On Air Everywhere — Mobile, Web, Tablet & TV',
    titleAr: 'على الهواء في كل مكان — الجوال والويب واللوحي والتلفاز',
    captionEn: 'Stream live broadcasts, original music, interviews, and global entertainment from one connected home.',
    captionAr: 'تابع البث المباشر والموسيقى الأصلية واللقاءات والترفيه العالمي من بيت واحد.',
    actionTarget: 'music',
    actionEn: 'Play Official Sound',
    actionAr: 'تشغيل الهوية الصوتية',
  },
  {
    id: 'one-world-one-sound',
    imageUrl: '/assets/aistudio/One_Junubi__One_World__One_Sound_993d9820.png',
    titleEn: 'ONE WORLD • ONE FAMILY • ONE SOUND • ONE HOME',
    titleAr: 'عالم واحد • عائلة واحدة • صوت واحد • بيت واحد',
    captionEn: 'Connecting people, promoting talent, sharing information, celebrating culture, and making media discoverable.',
    captionAr: 'نربط الناس ونبرز المواهب ونشارك المعرفة ونحتفي بالثقافة.',
    actionTarget: 'company_social',
    actionEn: 'Official Channels',
    actionAr: 'القنوات الرسمية',
  },
];

interface OfficialShowcaseCarouselProps {
  lang: LanguageCode;
  onNavigate: (target: 'tv' | 'radio' | 'music' | 'company_social') => void;
  onShare: (title: string) => void;
}

export const OfficialShowcaseCarousel: React.FC<OfficialShowcaseCarouselProps> = ({
  lang,
  onNavigate,
  onShare,
}) => {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % OFFICIAL_BANNER_SLIDES.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [paused]);

  const slide = OFFICIAL_BANNER_SLIDES[index];
  const prev = () => setIndex((i) => (i - 1 + OFFICIAL_BANNER_SLIDES.length) % OFFICIAL_BANNER_SLIDES.length);
  const next = () => setIndex((i) => (i + 1) % OFFICIAL_BANNER_SLIDES.length);

  return (
    <section
      aria-label={lang === 'ar' ? 'معرض الهوية الرسمية لـ ONE JUNUBI' : 'ONE JUNUBI Official Brand Showcase'}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="rounded-2xl overflow-hidden border border-amber-500/30 bg-slate-950 shadow-lg"
    >
      <div className="relative aspect-[16/9] max-h-[480px] w-full bg-black overflow-hidden">
        <img
          src={slide.imageUrl}
          alt={lang === 'ar' ? slide.titleAr : slide.titleEn}
          className="w-full h-full object-contain transition-opacity duration-300"
        />

        <button
          type="button"
          onClick={prev}
          aria-label={lang === 'ar' ? 'الشريحة السابقة' : 'Previous banner'}
          className="absolute start-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/65 text-white border border-white/15 flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 transition-colors"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={next}
          aria-label={lang === 'ar' ? 'الشريحة التالية' : 'Next banner'}
          className="absolute end-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/65 text-white border border-white/15 flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 transition-colors"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      <div className="px-5 py-4 bg-gradient-to-r from-[#0A0B0E] via-[#13151C] to-[#0A0B0E] border-t border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
            {lang === 'ar' ? 'الهوية الرسمية · ONE JUNUBI' : 'Official Brand Showcase · ONE JUNUBI'}
          </p>
          <h2 className="text-sm sm:text-base font-display font-bold text-white truncate">
            {lang === 'ar' ? slide.titleAr : slide.titleEn}
          </h2>
          <p className="text-xs text-slate-300 line-clamp-1">
            {lang === 'ar' ? slide.captionAr : slide.captionEn}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1.5 me-2">
            {OFFICIAL_BANNER_SLIDES.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`${lang === 'ar' ? 'عرض البانر' : 'Show banner'} ${idx + 1}`}
                aria-pressed={idx === index}
                onClick={() => setIndex(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === index ? 'w-6 bg-amber-500' : 'w-2 bg-slate-600 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => onNavigate(slide.actionTarget)}
            className="px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 transition-colors"
          >
            {lang === 'ar' ? slide.actionAr : slide.actionEn}
          </button>
          <button
            type="button"
            onClick={() => onShare(lang === 'ar' ? slide.titleAr : slide.titleEn)}
            aria-label={lang === 'ar' ? 'مشاركة' : 'Share banner'}
            className="p-2 rounded-xl bg-white/10 text-white hover:bg-white/20 transition-colors"
          >
            <Share2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
};

interface OfficialPromosGridProps {
  lang: LanguageCode;
  announcements: AnnouncementItem[];
  onOpenContact: (subjectHint?: string) => void;
  onShare: (title: string) => void;
}

export const OfficialPromosGrid: React.FC<OfficialPromosGridProps> = ({
  lang,
  announcements,
  onOpenContact,
  onShare,
}) => {
  const visualPromos = announcements.filter((a) => a.imageUrl);
  if (visualPromos.length === 0) return null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-lg md:text-xl font-display font-bold text-slate-900 dark:text-white">
            {lang === 'ar' ? 'الإعلانات والخدمات الرسمية من ONE JUNUBI' : 'Official ONE JUNUBI Services & Campaigns'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {lang === 'ar'
              ? 'ملصقات وإعلانات رسمية تُدار مباشرة من لوحة المالك — للحجز والاستشارات والترويج.'
              : 'Official banners managed live from Owner Studio — book media services, consultations & artist promotion.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visualPromos.map((ann) => {
          const title = lang === 'ar' ? ann.titleAr || ann.title : ann.title;
          const body = lang === 'ar' ? ann.bodyAr || ann.body : ann.body;
          return (
            <article
              key={ann.id}
              className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#13151C] flex flex-col justify-between"
            >
              <div className="aspect-[2560/1088] w-full bg-slate-950 overflow-hidden">
                <img
                  src={ann.imageUrl}
                  alt={title}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="p-4 flex flex-col gap-3 flex-1 justify-between">
                <div className="space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    {ann.kind === 'event'
                      ? lang === 'ar'
                        ? 'فعالية واستشارة'
                        : 'Event & Consultation'
                      : ann.kind === 'ad'
                        ? lang === 'ar'
                          ? 'عرض رسمي'
                          : 'Official Service'
                        : lang === 'ar'
                          ? 'إعلان رسمي'
                          : 'Announcement'}
                  </p>
                  <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white line-clamp-1">
                    {title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">{body}</p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onOpenContact(title)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-400 transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    {lang === 'ar' ? 'احجز / تواصل معنا' : 'Book / Contact Us'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onShare(title)}
                    aria-label={`${lang === 'ar' ? 'مشاركة' : 'Share'} ${title}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:border-amber-500"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    {lang === 'ar' ? 'مشاركة' : 'Share'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

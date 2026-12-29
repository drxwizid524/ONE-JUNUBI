/**
 * Verified official sports, television, and entertainment services registry
 * plus the honest 13-platform Smart TV & device compatibility matrix.
 *
 * INTEGRITY RULES:
 * - Never invent fake connections, unofficial APKs, or pirated streams.
 * - Clearly distinguish free tiers, subscription-required services, and
 *   external official apps/DRM portals.
 * - Clearly report when an investigated name ("Mini Sport") has no verified
 *   official television streaming broadcaster.
 */

export type ServiceAccessType =
  | 'free_and_subscription'
  | 'subscription_required'
  | 'free_official_portal'
  | 'unverified_not_connected';

export interface OfficialServiceEntry {
  id: string;
  name: string;
  nameAr: string;
  owner: string;
  category: 'sports' | 'entertainment' | 'sports_and_entertainment' | 'investigation';
  accessType: ServiceAccessType;
  accessLabelEn: string;
  accessLabelAr: string;
  officialUrl: string;
  logoText: string;
  accentHex: string;
  availabilityEn: string;
  availabilityAr: string;
  devicesSummaryEn: string;
  integrationMethodEn: string;
  descriptionEn: string;
  descriptionAr: string;
  requiresExternalApp: boolean;
  drmProtected: boolean;
  canFilterInDirectory: boolean;
  directoryQuery?: string;
}

export const OFFICIAL_SERVICES: OfficialServiceEntry[] = [
  {
    id: 'svc-bein-sports',
    name: 'beIN SPORTS',
    nameAr: 'بي إن سبورتس',
    owner: 'beIN Media Group (Qatar)',
    category: 'sports_and_entertainment',
    accessType: 'free_and_subscription',
    accessLabelEn: 'Free Highlights & XTRA · Paid Live Channels',
    accessLabelAr: 'ملخصات مجانية و XTRA · اشتراك للقنوات المباشرة',
    officialUrl: 'https://www.beinsports.com/ar-mena/',
    logoText: 'beIN',
    accentHex: '#6D28D9',
    availabilityEn: 'MENA (21 countries), France, North America & Global highlights',
    availabilityAr: 'الشرق الأوسط وشمال أفريقيا (21 دولة) وفرنسا وأمريكا الشمالية',
    devicesSummaryEn: 'beIN CONNECT, Smart TVs, iOS, Android, Desktop browsers',
    integrationMethodEn: 'Authorized external portal + free beIN XTRA FAST HLS + official YouTube RSS',
    descriptionEn:
      'Flagship destination for Premier League, UEFA Champions League, La Liga, Ligue 1, CAF, tennis, basketball and motorsport. Encrypted match channels require an active official subscription.',
    descriptionAr:
      'الوجهة الرياضية الأولى للدوري الإنجليزي ودوري أبطال أوروبا والإسباني والفرنسي وأفريقيا. تتطلب القنوات المشفرة اشتراكاً رسمياً عبر beIN CONNECT أو TOD.',
    requiresExternalApp: true,
    drmProtected: true,
    canFilterInDirectory: true,
    directoryQuery: 'beIN',
  },
  {
    id: 'svc-tod',
    name: 'TOD',
    nameAr: 'TOD من beIN',
    owner: 'beIN Media Group (Qatar)',
    category: 'sports_and_entertainment',
    accessType: 'subscription_required',
    accessLabelEn: 'Subscription Required · Geo-Licensed',
    accessLabelAr: 'يتطلب اشتراكاً رسمياً · مقيد جغرافياً',
    officialUrl: 'https://www.tod.tv/en',
    logoText: 'TOD',
    accentHex: '#F59E0B',
    availabilityEn: '21 MENA countries incl. Egypt, South Sudan, Sudan, Qatar, KSA, UAE',
    availabilityAr: '21 دولة في الشرق الأوسط وأفريقيا تشمل مصر وجنوب السودان والسودان وقطر والسعودية والإمارات',
    devicesSummaryEn: 'Android TV / Google TV, Apple TV, Samsung, LG, Sony, TCL, iOS, Android, Web',
    integrationMethodEn: 'Official external OTT app/portal (DRM & WAF protected — no direct embed)',
    descriptionEn:
      'Official streaming app by beIN Media Group carrying live beIN SPORTS matches, movies and series across licensed MENA territories. Requires an active TOD account in your registered country.',
    descriptionAr:
      'منصة البث الرقمي الرسمية من مجموعة beIN للمباريات والأفلام والمسلسلات في 21 دولة مرخصة. تتطلب اشتراكاً رسمياً في الدولة المسجلة.',
    requiresExternalApp: true,
    drmProtected: true,
    canFilterInDirectory: true,
    directoryQuery: 'TOD',
  },
  {
    id: 'svc-shahid-vip',
    name: 'Shahid VIP (MBC Shahid)',
    nameAr: 'شاهد VIP (MBC Shahid)',
    owner: 'MBC Group (Saudi Arabia / MENA)',
    category: 'entertainment',
    accessType: 'free_and_subscription',
    accessLabelEn: 'Free Ad-Supported Tier · Paid VIP & Sports',
    accessLabelAr: 'باقة مجانية بإعلانات · اشتراك VIP والرياضة',
    officialUrl: 'https://shahid.mbc.net/',
    logoText: 'SHAHID',
    accentHex: '#10B981',
    availabilityEn: 'Available worldwide (regional rights vary for live sports)',
    availabilityAr: 'متاح عالمياً (تختلف حقوق البث الرياضي المباشر حسب الدولة)',
    devicesSummaryEn: 'Samsung Tizen 2.4+, LG webOS 3.0+, Android TV 7+, Hisense VIDAA, Apple TV, Chromecast, Fire TV, PS4/PS5, iOS 16+, Android 9+, Web',
    integrationMethodEn: 'Official external app & web destination (DRM protected — no unauthorized embed)',
    descriptionEn:
      'Leading Arabic streaming platform for original series, movies, live MBC channels, kids content, documentaries and selected live sports packages worldwide.',
    descriptionAr:
      'أكبر منصة ترفيهية عربية للأفلام والمسلسلات الأصلية وبرامج MBC ومحتوى الأطفال والرياضة عالمياً.',
    requiresExternalApp: true,
    drmProtected: true,
    canFilterInDirectory: true,
    directoryQuery: 'Shahid',
  },
  {
    id: 'svc-mini-sport',
    name: 'Mini Sport (Investigated)',
    nameAr: 'ميني سبورت (تم التحقق)',
    owner: 'No Verified Official TV Broadcaster',
    category: 'investigation',
    accessType: 'unverified_not_connected',
    accessLabelEn: 'Not Connected · No Official TV Broadcaster Found',
    accessLabelAr: 'غير متصل · لا توجد قناة تلفزيونية رسمية موثقة',
    officialUrl: '',
    logoText: 'N/A',
    accentHex: '#64748B',
    availabilityEn: 'Not a recognized live sports television broadcaster',
    availabilityAr: 'ليست منصة بث رياضي رسمية معترف بها',
    devicesSummaryEn: 'No verified TV/web streaming app connected',
    integrationMethodEn: 'Deliberately NOT connected (blocks unofficial third-party APKs & fake links)',
    descriptionEn:
      'Our verification found no official live TV sports streaming service named "Mini Sport" — only a children’s sports-class app in Singapore/Taiwan (minisport.sg), casual mobile arcade games, and unofficial third-party APK tools. ONE JUNUBI refuses to connect unofficial or pirated sources.',
    descriptionAr:
      'لم يثبت وجود خدمة بث تلفزيوني رياضي رسمية باسم "Mini Sport"؛ النتائج تقتصر على تطبيق أنشطة رياضية للأطفال في سنغافورة وتايوان وألعاب موبايل وملفات APK غير رسمية. ترفض ONE JUNUBI ربط أي مصادر غير رسمية.',
    requiresExternalApp: false,
    drmProtected: false,
    canFilterInDirectory: false,
  },
  {
    id: 'svc-fifa-plus',
    name: 'FIFA+',
    nameAr: 'FIFA+ الرسمية',
    owner: 'FIFA (International)',
    category: 'sports',
    accessType: 'free_official_portal',
    accessLabelEn: 'Official Free Portal · Select Live Matches',
    accessLabelAr: 'بوابة رسمية مجانية · مباريات مختارة',
    officialUrl: 'https://www.plus.fifa.com/',
    logoText: 'FIFA+',
    accentHex: '#0EA5E9',
    availabilityEn: 'Worldwide (regional live rights vary)',
    availabilityAr: 'متاح عالمياً (تختلف حقوق البث حسب المنطقة)',
    devicesSummaryEn: 'Smart TVs, iOS, Android, Web browsers',
    integrationMethodEn: 'Authorized official external portal',
    descriptionEn: 'Official FIFA platform featuring live matches in eligible regions, classic World Cup archives, documentaries and international highlights.',
    descriptionAr: 'المنصة الرسمية للاتحاد الدولي لكرة القدم للأرشيف والمباريات المختارة والأفلام الوثائقية والملخصات.',
    requiresExternalApp: true,
    drmProtected: false,
    canFilterInDirectory: true,
    directoryQuery: 'FIFA',
  },
  {
    id: 'svc-caf-official',
    name: 'CAF Online',
    nameAr: 'الاتحاد الأفريقي CAF',
    owner: 'Confederation of African Football',
    category: 'sports',
    accessType: 'free_official_portal',
    accessLabelEn: 'Official African Football Portal',
    accessLabelAr: 'البوابة الرسمية لكرة القدم الأفريقية',
    officialUrl: 'https://www.cafonline.com/',
    logoText: 'CAF',
    accentHex: '#D97706',
    availabilityEn: 'Africa & Worldwide',
    availabilityAr: 'أفريقيا والعالم',
    devicesSummaryEn: 'Web browsers, YouTube CAF TV, mobile devices',
    integrationMethodEn: 'Authorized official federation portal & highlights',
    descriptionEn: 'Official home of AFCON, CAF Champions League, Confederation Cup, fixtures, standings and authorized African broadcast partners.',
    descriptionAr: 'الموقع الرسمي لكأس أمم أفريقيا ودوري أبطال أفريقيا والكونفدرالية والنتائج والناقلين المعتمدين.',
    requiresExternalApp: false,
    drmProtected: false,
    canFilterInDirectory: true,
    directoryQuery: 'CAF',
  },
  {
    id: 'svc-uefa-tv',
    name: 'UEFA.tv',
    nameAr: 'UEFA.tv الرسمية',
    owner: 'UEFA (Europe)',
    category: 'sports',
    accessType: 'free_official_portal',
    accessLabelEn: 'Free Registration · Official Highlights & Replays',
    accessLabelAr: 'تسجيل مجاني · ملخصات وإعادات رسمية',
    officialUrl: 'https://www.uefa.tv/',
    logoText: 'UEFA',
    accentHex: '#2563EB',
    availabilityEn: 'Global (live matches subject to local rights holders)',
    availabilityAr: 'عالمياً (البث المباشر يخضع للناقل المحلي)',
    devicesSummaryEn: 'Android TV, Apple TV, Samsung, LG, iOS, Android, Web',
    integrationMethodEn: 'Authorized official external portal',
    descriptionEn: 'Official UEFA streaming service for youth/women’s tournaments, futsal, classic matches and Champions League highlights.',
    descriptionAr: 'منصة الاتحاد الأوروبي الرسمية للبطولات والأرشيف والملخصات الرسمية.',
    requiresExternalApp: true,
    drmProtected: false,
    canFilterInDirectory: true,
    directoryQuery: 'UEFA',
  },
  {
    id: 'svc-olympics',
    name: 'Olympics Channel',
    nameAr: 'الأولمبياد الرسمية',
    owner: 'International Olympic Committee',
    category: 'sports',
    accessType: 'free_official_portal',
    accessLabelEn: 'Official Free Global Portal',
    accessLabelAr: 'بوابة عالمية رسمية مجانية',
    officialUrl: 'https://olympics.com/en/live/',
    logoText: 'OLY',
    accentHex: '#EC4899',
    availabilityEn: 'Worldwide (Games rights vary by territory)',
    availabilityAr: 'متاح عالمياً (تختلف حقوق الألعاب حسب البلد)',
    devicesSummaryEn: 'Web browsers, iOS, Android, Smart TV apps',
    integrationMethodEn: 'Authorized official external portal',
    descriptionEn: 'Official IOC platform for athletics, swimming, basketball qualifiers, Olympic replays and multi-sport world championships.',
    descriptionAr: 'منصة اللجنة الأولمبية الدولية الرسمية لألعاب القوى والسباحة والتصفيات والإعادات.',
    requiresExternalApp: false,
    drmProtected: false,
    canFilterInDirectory: true,
    directoryQuery: 'Olympics',
  },
  {
    id: 'svc-ontime-sports',
    name: 'OnTime Sports',
    nameAr: 'أون تايم سبورتس',
    owner: 'United Media Services (Egypt)',
    category: 'sports',
    accessType: 'free_official_portal',
    accessLabelEn: 'Official Egyptian Free Broadcaster',
    accessLabelAr: 'الناقل المصري الرسمي المفتوح',
    officialUrl: 'https://www.youtube.com/@OnTimeSports',
    logoText: 'ON',
    accentHex: '#059669',
    availabilityEn: 'Egypt & MENA (YouTube highlights globally)',
    availabilityAr: 'مصر والشرق الأوسط (ملخصات يوتيوب عالمياً)',
    devicesSummaryEn: 'YouTube, Web browsers, Smart TVs, mobile devices',
    integrationMethodEn: 'Official YouTube channel & highlights',
    descriptionEn: 'Official broadcaster of the Egyptian Premier League, domestic cups, national teams and Egyptian multi-sport events.',
    descriptionAr: 'الناقل الرسمي للدوري المصري الممتاز وكأس مصر والمنتخبات المصرية والرياضات المتعددة.',
    requiresExternalApp: false,
    drmProtected: false,
    canFilterInDirectory: true,
    directoryQuery: 'OnTime',
  },
];

export type DevicePlatformStatus = 'supported_web_pwa' | 'supported_remote_mode' | 'native_packaging_needed';

export interface DeviceCompatibilityEntry {
  id: string;
  device: string;
  osOrPlatform: string;
  status: DevicePlatformStatus;
  supportNoteEn: string;
  supportNoteAr: string;
  externalAppsNoteEn: string;
}

export const DEVICE_COMPATIBILITY_MATRIX: DeviceCompatibilityEntry[] = [
  {
    id: 'dev-samsung-tv',
    device: 'Samsung Smart TV',
    osOrPlatform: 'Tizen OS',
    status: 'supported_remote_mode',
    supportNoteEn: 'Works via Tizen browser + Smart TV Remote Mode. Native store listing needs Samsung Seller Office packaging.',
    supportNoteAr: 'يعمل عبر متصفح Tizen ووضع التلفاز الذكي. التوزيع في المتجر يتطلب حزمة Samsung.',
    externalAppsNoteEn: 'Shahid VIP (Tizen 2.4+), TOD (pairing supported in MENA)',
  },
  {
    id: 'dev-lg-tv',
    device: 'LG Smart TV',
    osOrPlatform: 'webOS',
    status: 'supported_remote_mode',
    supportNoteEn: 'Works via webOS browser + Smart TV Remote Mode. Native LG Content Store app needs webOS packaging.',
    supportNoteAr: 'يعمل عبر متصفح webOS ووضع التلفاز الذكي. التطبيق الأصلي يتطلب حزمة LG.',
    externalAppsNoteEn: 'Shahid VIP (webOS 3.0+), TOD (regional)',
  },
  {
    id: 'dev-sony-tv',
    device: 'Sony Smart TV',
    osOrPlatform: 'Google TV / Android TV',
    status: 'supported_remote_mode',
    supportNoteEn: 'Browser + Smart TV D-Pad mode ready. Play Store TV APK requires TWA/Capacitor signing.',
    supportNoteAr: 'جاهز بالمتصفح ووضع الريموت. تطبيق المتجر يتطلب توقيع Android TV.',
    externalAppsNoteEn: 'TOD, Shahid VIP, beIN CONNECT (Play Store)',
  },
  {
    id: 'dev-hisense-tv',
    device: 'Hisense Smart TV',
    osOrPlatform: 'VIDAA / Google TV',
    status: 'supported_remote_mode',
    supportNoteEn: 'Compatible via built-in browser & 10-foot Remote Mode.',
    supportNoteAr: 'متوافق عبر المتصفح المدمج ووضع التلفاز الذكي.',
    externalAppsNoteEn: 'Shahid VIP (VIDAA 3.0+), TOD (Google TV models)',
  },
  {
    id: 'dev-tcl-tv',
    device: 'TCL Smart TV',
    osOrPlatform: 'Google TV / Android TV / Roku',
    status: 'supported_remote_mode',
    supportNoteEn: 'Google TV/Android TV supported via browser & D-Pad mode. Roku requires separate BrightScript channel.',
    supportNoteAr: 'يدعم Google TV بالمتصفح ووضع الريموت. Roku يحتاج تطبيقاً منفصلاً.',
    externalAppsNoteEn: 'TOD, Shahid VIP (Google TV models)',
  },
  {
    id: 'dev-android-tv',
    device: 'Android TV',
    osOrPlatform: 'Android TV 7.0+',
    status: 'supported_remote_mode',
    supportNoteEn: 'D-Pad arrow navigation, Enter select, Escape/Back return & fullscreen player ready.',
    supportNoteAr: 'يدعم التنقل بأسهم الريموت والاختيار والرجوع ووضع ملء الشاشة.',
    externalAppsNoteEn: 'TOD, Shahid VIP, UEFA.tv, FIFA+',
  },
  {
    id: 'dev-google-tv',
    device: 'Google TV',
    osOrPlatform: 'Google TV OS',
    status: 'supported_remote_mode',
    supportNoteEn: 'Full 10-foot Smart TV interface via TV browser or wrapped Android TV app.',
    supportNoteAr: 'واجهة تلفاز ذكي كاملة بوضع الشاشة الكبيرة.',
    externalAppsNoteEn: 'TOD, Shahid VIP, beIN CONNECT',
  },
  {
    id: 'dev-chromecast',
    device: 'Google Chromecast',
    osOrPlatform: 'Cast / Chromecast w/ Google TV',
    status: 'native_packaging_needed',
    supportNoteEn: 'Tab casting from Chrome works today; Google Cast SDK receiver integration pending.',
    supportNoteAr: 'البث عبر متصفح Chrome متاح الآن؛ ربط Cast SDK قيد الإضافة.',
    externalAppsNoteEn: 'Shahid VIP, TOD (Chromecast w/ Google TV)',
  },
  {
    id: 'dev-windows',
    device: 'Windows Computers & Laptops',
    osOrPlatform: 'Windows 10/11 (Edge / Chrome / Firefox)',
    status: 'supported_web_pwa',
    supportNoteEn: 'Full PWA install, keyboard shortcuts, HLS playback, Owner Studio & fullscreen.',
    supportNoteAr: 'تثبيت PWA كامل واختصارات لوحة المفاتيح وتشغيل HLS واستوديو المالك.',
    externalAppsNoteEn: 'beIN, TOD, Shahid VIP via web browser',
  },
  {
    id: 'dev-mac',
    device: 'Apple Mac Computers',
    osOrPlatform: 'macOS (Safari / Chrome / Edge / Firefox)',
    status: 'supported_web_pwa',
    supportNoteEn: 'Native HLS on Safari, hls.js on Chromium/Firefox, full desktop PWA support.',
    supportNoteAr: 'تشغيل HLS أصلي على Safari و hls.js على Chrome/Firefox مع دعم PWA.',
    externalAppsNoteEn: 'beIN, TOD, Shahid VIP via web browser',
  },
  {
    id: 'dev-android-mobile',
    device: 'Android Phones & Tablets',
    osOrPlatform: 'Android 9+ (Chrome / Edge)',
    status: 'supported_web_pwa',
    supportNoteEn: 'Installable PWA with offline caching, Data-Saver Mode & landscape fullscreen.',
    supportNoteAr: 'تطبيق PWA قابل للتثبيت مع وضع توفير البيانات والوضع الأفقي.',
    externalAppsNoteEn: 'TOD, Shahid VIP, beIN CONNECT (Play Store)',
  },
  {
    id: 'dev-ios-mobile',
    device: 'iPhone & iPad',
    osOrPlatform: 'iOS / iPadOS 16+ (Safari)',
    status: 'supported_web_pwa',
    supportNoteEn: 'Add to Home Screen PWA, native HLS playback, AirPlay/PiP where permitted.',
    supportNoteAr: 'إضافة للشاشة الرئيسية مع تشغيل HLS أصلي و PiP.',
    externalAppsNoteEn: 'TOD, Shahid VIP, beIN CONNECT (App Store)',
  },
  {
    id: 'dev-other-browsers',
    device: 'Other Supported Browsers & Devices',
    osOrPlatform: 'Linux / ChromeOS / Modern Evergreen Browsers',
    status: 'supported_web_pwa',
    supportNoteEn: 'Standards-compliant HTML5/HLS/WebVTT experience; DRM external apps open in new tab.',
    supportNoteAr: 'متوافق مع المعايير القياسية لـ HTML5 و HLS و WebVTT.',
    externalAppsNoteEn: 'External rights portals open cleanly in browser',
  },
];

export function getOfficialServiceById(id: string): OfficialServiceEntry | undefined {
  return OFFICIAL_SERVICES.find((s) => s.id === id);
}

export function getConnectedServicesCount(): {
  connectedOrPortal: number;
  subscriptionRequired: number;
  unverifiedRejected: number;
} {
  let connectedOrPortal = 0;
  let subscriptionRequired = 0;
  let unverifiedRejected = 0;
  for (const s of OFFICIAL_SERVICES) {
    if (s.accessType === 'unverified_not_connected') {
      unverifiedRejected += 1;
    } else {
      connectedOrPortal += 1;
      if (s.accessType === 'subscription_required' || s.accessType === 'free_and_subscription') {
        subscriptionRequired += 1;
      }
    }
  }
  return { connectedOrPortal, subscriptionRequired, unverifiedRejected };
}

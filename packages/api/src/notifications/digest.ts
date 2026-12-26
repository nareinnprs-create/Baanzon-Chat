/**
 * Deterministic daily-digest builder: pure grouping/summarizing over unread
 * notifications, so the same rows always produce the same counts, order and
 * text for a given locale and clock.
 */
export interface DigestNotificationInput {
  id?: string;
  type: string;
  title: string;
  link?: string;
  read?: boolean;
  createdAt?: string | null;
}

export interface NotificationDigestItem {
  id?: string;
  type: string;
  title: string;
  link?: string;
  createdAt?: string | null;
}

export interface NotificationDigest {
  total: number;
  countsByType: Record<string, number>;
  items: NotificationDigestItem[];
  title: string;
  body: string;
  locale?: string;
}

export interface BuildNotificationDigestOptions {
  maxItems?: number;
  maxBodyLength?: number;
  /** BCP-47-ish locale tag (e.g. `hi`, `pt-BR`); unknown locales fall back to English. */
  locale?: string;
}

export interface DigestLocaleStrings {
  locale: string;
  greeting: string;
  open: string;
  settingsHint: string;
  footer: string;
}

interface DigestLocaleTemplate extends DigestLocaleStrings {
  titleOne: string;
  titleMany: string;
  more: string;
}

const DEFAULT_MAX_ITEMS = 10;
const DEFAULT_MAX_BODY_LENGTH = 1000;

const EN: DigestLocaleTemplate = {
  locale: 'en',
  titleOne: 'You have {{count}} unread notification',
  titleMany: 'You have {{count}} unread notifications',
  more: '... and {{count}} more',
  greeting: 'Hi',
  open: 'Open Baanzon Chat',
  settingsHint: 'You can turn this daily summary off in Settings → Notifications.',
  footer: '- Baanzon Chat',
};

const DIGEST_LOCALES: Record<string, DigestLocaleTemplate> = {
  en: EN,
  hi: {
    locale: 'hi',
    titleOne: 'आपकी {{count}} अपठित सूचना है',
    titleMany: 'आपके पास {{count}} अपठित सूचनाएँ हैं',
    more: '... और {{count}} अन्य',
    greeting: 'नमस्ते',
    open: 'Baanzon Chat खोलें',
    settingsHint: 'आप इस दैनिक सारांश को सेटिंग्स → सूचनाएँ में बंद कर सकते हैं।',
    footer: '- Baanzon Chat',
  },
  bn: {
    locale: 'bn',
    titleOne: 'আপনার {{count}}টি অপঠিত বিজ্ঞপ্তি আছে',
    titleMany: 'আপনার {{count}}টি অপঠিত বিজ্ঞপ্তি আছে',
    more: '... এবং আরও {{count}}টি',
    greeting: 'নমস্কার',
    open: 'Baanzon Chat খুলুন',
    settingsHint: 'আপনি সেটিংস → বিজ্ঞপ্তিতে এই দৈনিক সারাংশ বন্ধ করতে পারেন।',
    footer: '- Baanzon Chat',
  },
  ta: {
    locale: 'ta',
    titleOne: 'உங்களிடம் {{count}} படிக்காத அறிவிப்பு உள்ளது',
    titleMany: 'உங்களிடம் {{count}} படிக்காத அறிவிப்புகள் உள்ளன',
    more: '... மேலும் {{count}}',
    greeting: 'வணக்கம்',
    open: 'Baanzon Chat ஐத் திறக்கவும்',
    settingsHint: 'அமைப்புகள் → அறிவிப்புகளில் இந்த தினசரி சுருக்கத்தை நீங்கள் அணைக்கலாம்.',
    footer: '- Baanzon Chat',
  },
  te: {
    locale: 'te',
    titleOne: 'మీకు {{count}} చదవని నోటిఫికేషన్ ఉంది',
    titleMany: 'మీకు {{count}} చదవని నోటిఫికేషన్‌లు ఉన్నాయి',
    more: '... మరియు {{count}} మరిన్ని',
    greeting: 'నమస్కారం',
    open: 'Baanzon Chat తెరవండి',
    settingsHint: 'సెట్టింగ్‌లు → నోటిఫికేషన్‌లలో ఈ రోజువారీ సారాంశాన్ని మీరు ఆపివేయవచ్చు.',
    footer: '- Baanzon Chat',
  },
  mr: {
    locale: 'mr',
    titleOne: 'तुमच्याकडे {{count}} न वाचलेली सूचना आहे',
    titleMany: 'तुमच्याकडे {{count}} न वाचलेल्या सूचना आहेत',
    more: '... आणि आणखी {{count}}',
    greeting: 'नमस्कार',
    open: 'Baanzon Chat उघडा',
    settingsHint: 'तुम्ही सेटिंग्ज → सूचना मध्ये हा दैनिक सारांश बंद करू शकता.',
    footer: '- Baanzon Chat',
  },
  gu: {
    locale: 'gu',
    titleOne: 'તમારી પાસે {{count}} અવાંચિત સૂચના છે',
    titleMany: 'તમારી પાસે {{count}} અવાંચિત સૂચનાઓ છે',
    more: '... અને વધુ {{count}}',
    greeting: 'નમસ્તે',
    open: 'Baanzon Chat ખોલો',
    settingsHint: 'તમે સેટિંગ્સ → સૂચનાઓમાં આ દૈનિક સારાંશ બંધ કરી શકો છો.',
    footer: '- Baanzon Chat',
  },
  kn: {
    locale: 'kn',
    titleOne: 'ನಿಮ್ಮಲ್ಲಿ {{count}} ಓದದ ಅಧಿಸೂಚನೆ ಇದೆ',
    titleMany: 'ನಿಮ್ಮಲ್ಲಿ {{count}} ಓದದ ಅಧಿಸೂಚನೆಗಳಿವೆ',
    more: '... ಮತ್ತು ಇನ್ನೂ {{count}}',
    greeting: 'ನಮಸ್ಕಾರ',
    open: 'Baanzon Chat ತೆರೆಯಿರಿ',
    settingsHint: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು → ಅಧಿಸೂಚನೆಗಳಲ್ಲಿ ಈ ದೈನಂದಿನ ಸಾರಾಂಶವನ್ನು ನೀವು ಆಫ್ ಮಾಡಬಹುದು.',
    footer: '- Baanzon Chat',
  },
  ml: {
    locale: 'ml',
    titleOne: 'നിങ്ങൾക്ക് {{count}} വായിക്കാത്ത അറിയിപ്പുണ്ട്',
    titleMany: 'നിങ്ങൾക്ക് {{count}} വായിക്കാത്ത അറിയിപ്പുകളുണ്ട്',
    more: '... കൂടാതെ {{count}} കൂടുതൽ',
    greeting: 'നമസ്കാരം',
    open: 'Baanzon Chat തുറക്കുക',
    settingsHint: 'ക്രമീകരണങ്ങൾ → അറിയിപ്പുകളിൽ ഈ ദൈനംദിന സംഗ്രഹം നിങ്ങൾക്ക് ഓഫ് ചെയ്യാം.',
    footer: '- Baanzon Chat',
  },
  pa: {
    locale: 'pa',
    titleOne: 'ਤੁਹਾਡੇ ਕੋਲ {{count}} ਅਣਪੜ੍ਹੀ ਸੂਚਨਾ ਹੈ',
    titleMany: 'ਤੁਹਾਡੇ ਕੋਲ {{count}} ਅਣਪੜ੍ਹੀਆਂ ਸੂਚਨਾਵਾਂ ਹਨ',
    more: '... ਅਤੇ ਹੋਰ {{count}}',
    greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
    open: 'Baanzon Chat ਖੋਲ੍ਹੋ',
    settingsHint: 'ਤੁਸੀਂ ਸੈਟਿੰਗਾਂ → ਸੂਚਨਾਵਾਂ ਵਿੱਚ ਇਸ ਰੋਜ਼ਾਨਾ ਸਾਰਾਂਸ਼ ਨੂੰ ਬੰਦ ਕਰ ਸਕਦੇ ਹੋ।',
    footer: '- Baanzon Chat',
  },
  ur: {
    locale: 'ur',
    titleOne: 'آپ کے پاس {{count}} غیر پڑھی اطلاع ہے',
    titleMany: 'آپ کے پاس {{count}} غیر پڑھی اطلاعات ہیں',
    more: '... اور مزید {{count}}',
    greeting: 'السلام علیکم',
    open: 'Baanzon Chat کھولیں',
    settingsHint: 'آپ سیٹنگز → اطلاعات میں اس روزانہ خلاصے کو بند کر سکتے ہیں۔',
    footer: '- Baanzon Chat',
  },
  es: {
    locale: 'es',
    titleOne: 'Tienes {{count}} notificación sin leer',
    titleMany: 'Tienes {{count}} notificaciones sin leer',
    more: '... y {{count}} más',
    greeting: 'Hola',
    open: 'Abrir Baanzon Chat',
    settingsHint: 'Puedes desactivar este resumen diario en Ajustes → Notificaciones.',
    footer: '- Baanzon Chat',
  },
  fr: {
    locale: 'fr',
    titleOne: 'Vous avez {{count}} notification non lue',
    titleMany: 'Vous avez {{count}} notifications non lues',
    more: '... et {{count}} de plus',
    greeting: 'Bonjour',
    open: 'Ouvrir Baanzon Chat',
    settingsHint: 'Vous pouvez désactiver ce résumé quotidien dans Paramètres → Notifications.',
    footer: '- Baanzon Chat',
  },
  de: {
    locale: 'de',
    titleOne: 'Sie haben {{count}} ungelesene Benachrichtigung',
    titleMany: 'Sie haben {{count}} ungelesene Benachrichtigungen',
    more: '... und {{count}} weitere',
    greeting: 'Hallo',
    open: 'Baanzon Chat öffnen',
    settingsHint:
      'Sie können diese tägliche Zusammenfassung unter Einstellungen → Benachrichtigungen deaktivieren.',
    footer: '- Baanzon Chat',
  },
  pt: {
    locale: 'pt',
    titleOne: 'Você tem {{count}} notificação não lida',
    titleMany: 'Você tem {{count}} notificações não lidas',
    more: '... e mais {{count}}',
    greeting: 'Olá',
    open: 'Abrir Baanzon Chat',
    settingsHint: 'Você pode desativar este resumo diário em Configurações → Notificações.',
    footer: '- Baanzon Chat',
  },
  ar: {
    locale: 'ar',
    titleOne: 'لديك {{count}} إشعار غير مقروء',
    titleMany: 'لديك {{count}} إشعارات غير مقروءة',
    more: '... و{{count}} أخرى',
    greeting: 'مرحباً',
    open: 'افتح Baanzon Chat',
    settingsHint: 'يمكنك إيقاف هذا الملخص اليومي من الإعدادات ← الإشعارات.',
    footer: '- Baanzon Chat',
  },
  ja: {
    locale: 'ja',
    titleOne: '未読の通知が {{count}} 件あります',
    titleMany: '未読の通知が {{count}} 件あります',
    more: '... 他 {{count}} 件',
    greeting: 'こんにちは',
    open: 'Baanzon Chat を開く',
    settingsHint: 'この日次ダイジェストは「設定 → 通知」でオフにできます。',
    footer: '- Baanzon Chat',
  },
  'zh-hans': {
    locale: 'zh-hans',
    titleOne: '您有 {{count}} 条未读通知',
    titleMany: '您有 {{count}} 条未读通知',
    more: '... 以及另外 {{count}} 条',
    greeting: '您好',
    open: '打开 Baanzon Chat',
    settingsHint: '您可以在“设置 → 通知”中关闭此每日摘要。',
    footer: '- Baanzon Chat',
  },
};

const LOCALE_ALIASES: Record<string, string> = {
  zh: 'zh-hans',
  'zh-cn': 'zh-hans',
  'zh-sg': 'zh-hans',
};

/** Resolves a locale tag to a supported digest locale, falling back to `en`. */
export function normalizeDigestLocale(locale?: string | null): string {
  if (typeof locale !== 'string') {
    return 'en';
  }
  const raw = locale.trim().toLowerCase().replace(/_/g, '-');
  if (!raw) {
    return 'en';
  }
  if (DIGEST_LOCALES[raw]) {
    return raw;
  }
  if (LOCALE_ALIASES[raw]) {
    return LOCALE_ALIASES[raw];
  }
  const base = raw.split('-')[0];
  return DIGEST_LOCALES[base] ? base : (LOCALE_ALIASES[base] ?? 'en');
}

/** Locale strings for the email template; unknown locales resolve to English. */
export function getDigestLocaleStrings(locale?: string | null): DigestLocaleStrings {
  const template = DIGEST_LOCALES[normalizeDigestLocale(locale)] ?? EN;
  return {
    locale: template.locale,
    greeting: template.greeting,
    open: template.open,
    settingsHint: template.settingsHint,
    footer: template.footer,
  };
}

function renderTemplate(template: string, count: number): string {
  return template.replace(/\{\{count\}\}/g, String(count));
}

function timestamp(value: string | null | undefined): number {
  if (!value) {
    return 0;
  }
  const parsed = new Date(value).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Builds a digest over unread notifications; null when there is nothing unread. */
export function buildNotificationDigest(
  notifications: readonly DigestNotificationInput[],
  options: BuildNotificationDigestOptions = {},
): NotificationDigest | null {
  const unread = notifications
    .map((notification, index) => ({ notification, index }))
    .filter((entry) => entry.notification.read !== true);
  if (unread.length === 0) {
    return null;
  }

  const maxItems = Math.max(
    1,
    Math.floor(
      options.maxItems != null && Number.isFinite(options.maxItems)
        ? options.maxItems
        : DEFAULT_MAX_ITEMS,
    ),
  );
  const maxBodyLength = Math.max(
    20,
    Math.floor(
      options.maxBodyLength != null && Number.isFinite(options.maxBodyLength)
        ? options.maxBodyLength
        : DEFAULT_MAX_BODY_LENGTH,
    ),
  );

  unread.sort((a, b) => {
    const diff = timestamp(b.notification.createdAt) - timestamp(a.notification.createdAt);
    return diff !== 0 ? diff : a.index - b.index;
  });

  const rawCounts = new Map<string, number>();
  for (const { notification } of unread) {
    const type = String(notification.type || 'system');
    rawCounts.set(type, (rawCounts.get(type) ?? 0) + 1);
  }
  const countsByType: Record<string, number> = {};
  for (const [type, count] of [...rawCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  )) {
    countsByType[type] = count;
  }

  const items: NotificationDigestItem[] = unread.slice(0, maxItems).map(({ notification }) => ({
    ...(notification.id != null ? { id: notification.id } : {}),
    type: String(notification.type || 'system'),
    title: notification.title,
    ...(notification.link != null ? { link: notification.link } : {}),
    createdAt: notification.createdAt ?? null,
  }));

  const locale = normalizeDigestLocale(options.locale);
  const template = DIGEST_LOCALES[locale] ?? EN;
  const total = unread.length;
  const title = renderTemplate(total === 1 ? template.titleOne : template.titleMany, total);
  const summary = Object.entries(countsByType)
    .map(([type, count]) => `${count} ${type}`)
    .join(', ');
  const lines = [summary, ...items.map((item) => `- [${item.type}] ${item.title}`)];
  if (total > items.length) {
    lines.push(renderTemplate(template.more, total - items.length));
  }
  let body = lines.join('\n');
  if (body.length > maxBodyLength) {
    body = `${body.slice(0, maxBodyLength - 1)}…`;
  }

  return { total, countsByType, items, title, body, locale };
}

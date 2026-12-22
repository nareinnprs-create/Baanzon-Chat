export type BusinessLanguage =
  | 'en'
  | 'hi'
  | 'hinglish'
  | 'ta'
  | 'te'
  | 'bn'
  | 'mr'
  | 'gu'
  | 'kn'
  | 'ml'
  | 'pa'
  | 'or';

export interface BusinessPhrases {
  greeting: string;
  thanks: string;
  orderIntro: string;
  orderStatus: string;
  reviewThanks: string;
  sorry: string;
  reviewLow: string;
  productIntro: string;
  campaignCta: string;
  replyPrefix: string;
  closing: string;
  reminderIntro: string;
  reminderAmount: string;
  reminderDue: string;
  reminderPay: string;
  reminderIgnore: string;
}

const PHRASES: Record<BusinessLanguage, BusinessPhrases> = {
  en: {
    greeting: 'Namaste',
    thanks: 'Thank you',
    orderIntro: 'Order update',
    orderStatus: 'Your order is',
    reviewThanks: 'Thank you for your feedback!',
    sorry: 'We are sorry for the inconvenience.',
    reviewLow: 'We will fix this and make it right.',
    productIntro: 'Introducing',
    campaignCta: 'Order now',
    replyPrefix: 'Thanks for your message.',
    closing: 'Regards',
    reminderIntro: 'Friendly reminder',
    reminderAmount: 'Amount due',
    reminderDue: 'Due date',
    reminderPay: 'Pay via UPI',
    reminderIgnore: 'Please ignore if already paid',
  },
  hi: {
    greeting: 'नमस्ते',
    thanks: 'धन्यवाद',
    orderIntro: 'ऑर्डर अपडेट',
    orderStatus: 'आपका ऑर्डर है',
    reviewThanks: 'आपकी प्रतिक्रिया के लिए धन्यवाद!',
    sorry: 'असुविधा के लिए हमें खेद है।',
    reviewLow: 'हम इसे ठीक करेंगे।',
    productIntro: 'नया उत्पाद',
    campaignCta: 'अभी ऑर्डर करें',
    replyPrefix: 'आपके संदेश के लिए धन्यवाद।',
    closing: 'सादर',
    reminderIntro: 'विनम्र याद',
    reminderAmount: 'बकाया राशि',
    reminderDue: 'देय तिथि',
    reminderPay: 'UPI से भुगतान करें',
    reminderIgnore: 'यदि भुगतान हो चुका है तो अनदेखा करें',
  },
  hinglish: {
    greeting: 'Namaste',
    thanks: 'Dhanyavaad',
    orderIntro: 'Order update',
    orderStatus: 'Aapka order hai',
    reviewThanks: 'Aapke feedback ke liye dhanyavaad!',
    sorry: 'Asuvidha ke liye maafi chahte hain.',
    reviewLow: 'Hum ise theek karenge.',
    productIntro: 'Naya product',
    campaignCta: 'Abhi order karein',
    replyPrefix: 'Aapke message ke liye dhanyavaad.',
    closing: 'Regards',
    reminderIntro: 'Friendly reminder',
    reminderAmount: 'Baki rakam',
    reminderDue: 'Due date',
    reminderPay: 'UPI se payment karein',
    reminderIgnore: 'Agar payment ho gaya hai to ignore karein',
  },
  ta: {
    greeting: 'வணக்கம்',
    thanks: 'நன்றி',
    orderIntro: 'ஆர்டர் புதுப்பிப்பு',
    orderStatus: 'உங்கள் ஆர்டர்',
    reviewThanks: 'உங்கள் கருத்துக்கு நன்றி!',
    sorry: 'அசௌகரியத்திற்கு மன்னிக்கவும்.',
    reviewLow: 'இதை நாங்கள் சரிசெய்வோம்.',
    productIntro: 'புதிய தயாரிப்பு',
    campaignCta: 'இப்போது ஆர்டர் செய்யுங்கள்',
    replyPrefix: 'உங்கள் செய்திக்கு நன்றி.',
    closing: 'வணக்கம்',
    reminderIntro: 'நினைவூட்டல்',
    reminderAmount: 'நிலுவைத் தொகை',
    reminderDue: 'கடைசி தேதி',
    reminderPay: 'UPI மூலம் செலுத்துங்கள்',
    reminderIgnore: 'ஏற்கனவே செலுத்தியிருந்தால் புறக்கணிக்கவும்',
  },
  te: {
    greeting: 'నమస్తే',
    thanks: 'ధన్యవాదాలు',
    orderIntro: 'ఆర్డర్ అప్డేట్',
    orderStatus: 'మీ ఆర్డర్',
    reviewThanks: 'మీ అభిప్రాయానికి ధన్యవాదాలు!',
    sorry: 'అసౌకర్యానికి క్షమించండి.',
    reviewLow: 'మేము దీనిని సరిచేస్తాము.',
    productIntro: 'కొత్త ఉత్పత్తి',
    campaignCta: 'ఇప్పుడే ఆర్డర్ చేయండి',
    replyPrefix: 'మీ సందేశానికి ధన్యవాదాలు.',
    closing: 'భవదీయులు',
    reminderIntro: 'స్నేహపూర్వక గుర్తు',
    reminderAmount: 'బాకీ మొత్తం',
    reminderDue: 'చెల్లించాల్సిన తేదీ',
    reminderPay: 'UPI ద్వారా చెల్లించండి',
    reminderIgnore: 'ఇప్పటికే చెల్లించి ఉంటే విస్మరించండి',
  },
  bn: {
    greeting: 'নমস্কার',
    thanks: 'ধন্যবাদ',
    orderIntro: 'অর্ডার আপডেট',
    orderStatus: 'আপনার অর্ডার',
    reviewThanks: 'আপনার মতামতের জন্য ধন্যবাদ!',
    sorry: 'অসুবিধার জন্য দুঃখিত।',
    reviewLow: 'আমরা এটি ঠিক করব।',
    productIntro: 'নতুন পণ্য',
    campaignCta: 'এখনই অর্ডার করুন',
    replyPrefix: 'আপনার বার্তার জন্য ধন্যবাদ।',
    closing: 'শুভেচ্ছান্তে',
    reminderIntro: 'বিনীত অনুরোধ',
    reminderAmount: 'বকেয়া পরিমাণ',
    reminderDue: 'নির্ধারিত তারিখ',
    reminderPay: 'UPI-তে পেমেন্ট করুন',
    reminderIgnore: 'ইতিমধ্যে পরিশোধ হলে উপেক্ষা করুন',
  },
  mr: {
    greeting: 'नमस्कार',
    thanks: 'धन्यवाद',
    orderIntro: 'ऑर्डर अपडेट',
    orderStatus: 'तुमचा ऑर्डर',
    reviewThanks: 'तुमच्या अभिप्रायासाठी धन्यवाद!',
    sorry: 'गैरसोयीबद्दल क्षमस्व.',
    reviewLow: 'आम्ही हे दुरुस्त करू.',
    productIntro: 'नवीन उत्पादन',
    campaignCta: 'आता ऑर्डर करा',
    replyPrefix: 'तुमच्या संदेशासाठी धन्यवाद.',
    closing: 'सादर',
    reminderIntro: 'विनम्र स्मरण',
    reminderAmount: 'थकीत रक्कम',
    reminderDue: 'देय तारीख',
    reminderPay: 'UPI ने पेमेंट करा',
    reminderIgnore: 'आधीच पेमेंट केले असल्यास दुर्लक्ष करा',
  },
  gu: {
    greeting: 'નમસ્તે',
    thanks: 'આભાર',
    orderIntro: 'ઓર્ડર અપડેટ',
    orderStatus: 'તમારો ઓર્ડર',
    reviewThanks: 'તમારા પ્રતિસાદ બદલ આભાર!',
    sorry: 'અસુવિધા બદલ માફ કરશો.',
    reviewLow: 'અમે આ ઠીક કરીશું.',
    productIntro: 'નવું ઉત્પાદન',
    campaignCta: 'હમણાં ઓર્ડર કરો',
    replyPrefix: 'તમારા સંદેશ બદલ આભાર.',
    closing: 'સાદર',
    reminderIntro: 'વિનમ્ર યાદ',
    reminderAmount: 'બાકી રકમ',
    reminderDue: 'ચૂકવણી તારીખ',
    reminderPay: 'UPI દ્વારા ચૂકવો',
    reminderIgnore: 'પહેલેથી ચૂકવ્યું હોય તો અવગણો',
  },
  kn: {
    greeting: 'ನಮಸ್ಕಾರ',
    thanks: 'ಧನ್ಯವಾದ',
    orderIntro: 'ಆರ್ಡರ್ ಅಪ್‌ಡೇಟ್',
    orderStatus: 'ನಿಮ್ಮ ಆರ್ಡರ್',
    reviewThanks: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಗೆ ಧನ್ಯವಾದಗಳು!',
    sorry: 'ಅಸೌಕರ್ಯಕ್ಕಾಗಿ ಕ್ಷಮಿಸಿ.',
    reviewLow: 'ನಾವು ಇದನ್ನು ಸರಿಪಡಿಸುತ್ತೇವೆ.',
    productIntro: 'ಹೊಸ ಉತ್ಪನ್ನ',
    campaignCta: 'ಈಗ ಆರ್ಡರ್ ಮಾಡಿ',
    replyPrefix: 'ನಿಮ್ಮ ಸಂದೇಶಕ್ಕೆ ಧನ್ಯವಾದಗಳು.',
    closing: 'ಭವದೀಯ',
    reminderIntro: 'ವಿನಮ್ರ ಜ್ಞಾಪನೆ',
    reminderAmount: 'ಬಾಕಿ ಮೊತ್ತ',
    reminderDue: 'ಪಾವತಿ ದಿನಾಂಕ',
    reminderPay: 'UPI ಮೂಲಕ ಪಾವತಿಸಿ',
    reminderIgnore: 'ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ ನಿರ್ಲಕ್ಷಿಸಿ',
  },
  ml: {
    greeting: 'നമസ്കാരം',
    thanks: 'നന്ദി',
    orderIntro: 'ഓർഡർ അപ്ഡേറ്റ്',
    orderStatus: 'നിങ്ങളുടെ ഓർഡർ',
    reviewThanks: 'നിങ്ങളുടെ അഭിപ്രായത്തിന് നന്ദി!',
    sorry: 'അസൗകര്യത്തിന് ക്ഷമിക്കുക.',
    reviewLow: 'ഞങ്ങൾ ഇത് ശരിയാക്കും.',
    productIntro: 'പുതിയ ഉൽപ്പന്നം',
    campaignCta: 'ഇപ്പോൾ ഓർഡർ ചെയ്യുക',
    replyPrefix: 'നിങ്ങളുടെ സന്ദേശത്തിന് നന്ദി.',
    closing: 'സ്നേഹത്തോടെ',
    reminderIntro: 'വിനീത ഓർമ്മപ്പെടുത്തൽ',
    reminderAmount: 'കുടിശ്ശിക തുക',
    reminderDue: 'അടയ്ക്കേണ്ട തീയതി',
    reminderPay: 'UPI വഴി അടയ്ക്കുക',
    reminderIgnore: 'നേരത്തെ അടച്ചിട്ടുണ്ടെങ്കിൽ അവഗണിക്കുക',
  },
  pa: {
    greeting: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
    thanks: 'ਧੰਨਵਾਦ',
    orderIntro: 'ਆਰਡਰ ਅਪਡੇਟ',
    orderStatus: 'ਤੁਹਾਡਾ ਆਰਡਰ',
    reviewThanks: 'ਤੁਹਾਡੀ ਰਾਏ ਲਈ ਧੰਨਵਾਦ!',
    sorry: 'ਅਸੁਵਿਧਾ ਲਈ ਮਾਫ਼ ਕਰੋ।',
    reviewLow: 'ਅਸੀਂ ਇਸਨੂੰ ਠੀਕ ਕਰਾਂਗੇ।',
    productIntro: 'ਨਵਾਂ ਉਤਪਾਦ',
    campaignCta: 'ਹੁਣੇ ਆਰਡਰ ਕਰੋ',
    replyPrefix: 'ਤੁਹਾਡੇ ਸੁਨੇਹੇ ਲਈ ਧੰਨਵਾਦ।',
    closing: 'ਸਾਦਰ',
    reminderIntro: 'ਨਿਮਰ ਯਾਦ',
    reminderAmount: 'ਬਕਾਇਆ ਰਕਮ',
    reminderDue: 'ਦੇਣ ਦੀ ਤਾਰੀਖ',
    reminderPay: 'UPI ਰਾਹੀਂ ਭੁਗਤਾਨ ਕਰੋ',
    reminderIgnore: 'ਜੇ ਪਹਿਲਾਂ ਭੁਗਤਾਨ ਕੀਤਾ ਹੈ ਤਾਂ ਨਜ਼ਰਅੰਦਾਜ਼ ਕਰੋ',
  },
  or: {
    greeting: 'ନମସ୍କାର',
    thanks: 'ଧନ୍ୟବାଦ',
    orderIntro: 'ଅର୍ଡର ଅପଡେଟ୍',
    orderStatus: 'ଆପଣଙ୍କ ଅର୍ଡର',
    reviewThanks: 'ଆପଣଙ୍କ ମତାମତ ପାଇଁ ଧନ୍ୟବାଦ!',
    sorry: 'ଅସୁବିଧା ପାଇଁ କ୍ଷମା କରନ୍ତୁ।',
    reviewLow: 'ଆମେ ଏହାକୁ ଠିକ୍ କରିବୁ।',
    productIntro: 'ନୂତନ ଉତ୍ପାଦ',
    campaignCta: 'ବର୍ତ୍ତମାନ ଅର୍ଡର କରନ୍ତୁ',
    replyPrefix: 'ଆପଣଙ୍କ ସନ୍ଦେଶ ପାଇଁ ଧନ୍ୟବାଦ।',
    closing: 'ସାଦର',
    reminderIntro: 'ବିନମ୍ର ମନେପକାଇବା',
    reminderAmount: 'ବକେୟା ରାଶି',
    reminderDue: 'ଦେୟ ତାରିଖ',
    reminderPay: 'UPI ଦ୍ୱାରା ଦିଅନ୍ତୁ',
    reminderIgnore: 'ଯଦି ପୂର୍ବରୁ ଦେଇଛନ୍ତି ତେବେ ଅବହେଳା କରନ୍ତୁ',
  },
};

const LANGUAGE_ALIASES: Record<string, BusinessLanguage> = {
  en: 'en',
  english: 'en',
  hi: 'hi',
  hindi: 'hi',
  hinglish: 'hinglish',
  hing: 'hinglish',
  ta: 'ta',
  tamil: 'ta',
  te: 'te',
  telugu: 'te',
  bn: 'bn',
  bengali: 'bn',
  bangla: 'bn',
  mr: 'mr',
  marathi: 'mr',
  gu: 'gu',
  gujarati: 'gu',
  kn: 'kn',
  kannada: 'kn',
  ml: 'ml',
  malayalam: 'ml',
  pa: 'pa',
  punjabi: 'pa',
  or: 'or',
  odia: 'or',
  oriya: 'or',
};

export function resolveBusinessLanguage(language?: string): BusinessLanguage {
  const key = String(language ?? '')
    .trim()
    .toLowerCase();
  if (!key) {
    return 'en';
  }
  if (LANGUAGE_ALIASES[key]) {
    return LANGUAGE_ALIASES[key];
  }
  const base = key.split(/[-_]/)[0];
  return LANGUAGE_ALIASES[base] ?? 'en';
}

export function getBusinessPhrases(language?: string): BusinessPhrases {
  return PHRASES[resolveBusinessLanguage(language)];
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

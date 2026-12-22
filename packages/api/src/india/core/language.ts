export interface LanguageInfo {
  code: string;
  name: string;
  nativeName: string;
  script: string;
  tts: string;
}

export type TransformMode = 'standard' | 'hinglish' | 'transliterate';

export interface LanguageDetection {
  language: string;
  script: string;
  confidence: number;
  hinglish: boolean;
}

export interface TransformResult {
  text: string;
  language: string;
  mode: TransformMode;
  sourceLanguage: string;
}

export const LANGUAGES: LanguageInfo[] = [
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', script: 'Devanagari', tts: 'hi-IN' },
  { code: 'en', name: 'English', nativeName: 'English', script: 'Latin', tts: 'en-IN' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', script: 'Bengali', tts: 'bn-IN' },
  { code: 'mr', name: 'Marathi', nativeName: 'मराठी', script: 'Devanagari', tts: 'mr-IN' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', script: 'Tamil', tts: 'ta-IN' },
  { code: 'te', name: 'Telugu', nativeName: 'తెలుగు', script: 'Telugu', tts: 'te-IN' },
  { code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', script: 'Gujarati', tts: 'gu-IN' },
  { code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', script: 'Kannada', tts: 'kn-IN' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', script: 'Malayalam', tts: 'ml-IN' },
  { code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', script: 'Gurmukhi', tts: 'pa-IN' },
  { code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', script: 'Odia', tts: 'or-IN' },
  { code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', script: 'Bengali', tts: 'as-IN' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', script: 'Arabic', tts: 'ur-IN' },
  { code: 'sa', name: 'Sanskrit', nativeName: 'संस्कृतम्', script: 'Devanagari', tts: 'sa-IN' },
  { code: 'ne', name: 'Nepali', nativeName: 'नेपाली', script: 'Devanagari', tts: 'ne-IN' },
  { code: 'si', name: 'Sinhala', nativeName: 'සිංහල', script: 'Sinhala', tts: 'si-LK' },
  { code: 'ks', name: 'Kashmiri', nativeName: 'کٲشُر', script: 'Arabic', tts: 'ks-IN' },
  { code: 'mai', name: 'Maithili', nativeName: 'मैथिली', script: 'Devanagari', tts: 'mai-IN' },
  { code: 'sat', name: 'Santali', nativeName: 'ᱥᱟᱱᱛᱟᱲᱤ', script: 'Ol Chiki', tts: 'sat-IN' },
  { code: 'bo', name: 'Tibetan', nativeName: 'བོད་སྐད་', script: 'Tibetan', tts: 'bo-IN' },
  { code: 'ug', name: 'Uyghur', nativeName: 'ئۇيغۇرچە', script: 'Arabic', tts: 'ug-CN' },
  { code: 'hinglish', name: 'Hinglish', nativeName: 'Hinglish', script: 'Latin', tts: 'hi-IN' },
];

const LANGUAGE_BY_CODE: Record<string, LanguageInfo> = LANGUAGES.reduce(
  (acc, language) => {
    acc[language.code] = language;
    return acc;
  },
  {} as Record<string, LanguageInfo>,
);

const SCRIPT_RANGES: Array<{ script: string; re: RegExp }> = [
  { script: 'Devanagari', re: /[\u0900-\u097F]/ },
  { script: 'Bengali', re: /[\u0980-\u09FF]/ },
  { script: 'Gurmukhi', re: /[\u0A00-\u0A7F]/ },
  { script: 'Gujarati', re: /[\u0A80-\u0AFF]/ },
  { script: 'Odia', re: /[\u0B00-\u0B7F]/ },
  { script: 'Tamil', re: /[\u0B80-\u0BFF]/ },
  { script: 'Telugu', re: /[\u0C00-\u0C7F]/ },
  { script: 'Kannada', re: /[\u0C80-\u0CFF]/ },
  { script: 'Malayalam', re: /[\u0D00-\u0D7F]/ },
  { script: 'Sinhala', re: /[\u0D80-\u0DFF]/ },
  { script: 'Tibetan', re: /[\u0F00-\u0FFF]/ },
  { script: 'Arabic', re: /[\u0600-\u06FF]/ },
  { script: 'Ol Chiki', re: /[\u1C50-\u1C7F]/ },
];

const SCRIPT_TO_LANGUAGE: Record<string, string> = {
  Bengali: 'bn',
  Gurmukhi: 'pa',
  Gujarati: 'gu',
  Odia: 'or',
  Tamil: 'ta',
  Telugu: 'te',
  Kannada: 'kn',
  Malayalam: 'ml',
  Sinhala: 'si',
  Tibetan: 'bo',
  Arabic: 'ur',
  'Ol Chiki': 'sat',
};

const HINGLISH_WORDS = new Set(
  'hai hain nahi nahin kya kyaa kaise kaisa kar karo karna karta karti mera meri mere aap tum bhai paisa paise kitna kitne kab kahan kaha chahiye acha achha theek thik hoga hogi matlab batao bata namaste namaskar dhanyavaad shukriya haan ji ke ka ki se me mein aur lekin abhi aaj kal subah raat ghar kaam school padhai exam kitab dost khana pani chai kyun kaun kuch sab bahut thoda jaldi chalo ruko suno dekho samajh madad kripya swagat suprabhat shubh'.split(
    ' ',
  ),
);

const ENGLISH_WORDS = new Set(
  'the is are was were and or but to of in on at for with from this that these those you your my we they he she it have has had do does did will would can could should please thanks thank hello hi morning evening good how what where when why who not no yes'.split(
    ' ',
  ),
);

const PHRASES_BY_LANG: Record<string, Record<string, string>> = {
  en: {
    hello: 'Hello',
    'thank you': 'Thank you',
    'good morning': 'Good morning',
    'good night': 'Good night',
    'how are you': 'How are you?',
    yes: 'Yes',
    no: 'No',
    please: 'Please',
    sorry: 'Sorry',
    welcome: 'Welcome',
  },
  hi: {
    hello: 'नमस्ते',
    'thank you': 'धन्यवाद',
    'good morning': 'सुप्रभात',
    'good night': 'शुभ रात्रि',
    'how are you': 'आप कैसे हैं?',
    yes: 'हाँ',
    no: 'नहीं',
    please: 'कृपया',
    sorry: 'माफ़ करें',
    welcome: 'स्वागत है',
  },
  hinglish: {
    hello: 'Namaste',
    'thank you': 'Dhanyavaad',
    'good morning': 'Suprabhat',
    'good night': 'Shubh ratri',
    'how are you': 'Aap kaise hain?',
    yes: 'Haan',
    no: 'Nahi',
    please: 'Kripya',
    sorry: 'Maaf kijiye',
    welcome: 'Swagat hai',
  },
  bn: {
    hello: 'নমস্কার',
    'thank you': 'ধন্যবাদ',
    'good morning': 'শুভ সকাল',
    'good night': 'শুভ রাত্রি',
    'how are you': 'আপনি কেমন আছেন?',
    yes: 'হ্যাঁ',
    no: 'না',
    please: 'দয়া করে',
    sorry: 'দুঃখিত',
    welcome: 'স্বাগতম',
  },
  mr: {
    hello: 'नमस्कार',
    'thank you': 'धन्यवाद',
    'good morning': 'शुभ प्रभात',
    'good night': 'शुभ रात्री',
    'how are you': 'तुम्ही कसे आहात?',
    yes: 'हो',
    no: 'नाही',
    please: 'कृपया',
    sorry: 'माफ करा',
    welcome: 'स्वागत आहे',
  },
  ta: {
    hello: 'வணக்கம்',
    'thank you': 'நன்றி',
    'good morning': 'காலை வணக்கம்',
    'good night': 'இனிய இரவு',
    'how are you': 'எப்படி இருக்கிறீர்கள்?',
    yes: 'ஆம்',
    no: 'இல்லை',
    please: 'தயவுசெய்து',
    sorry: 'மன்னிக்கவும்',
    welcome: 'வரவேற்கிறோம்',
  },
  te: {
    hello: 'నమస్కారం',
    'thank you': 'ధన్యవాదాలు',
    'good morning': 'శుభోదయం',
    'good night': 'శుభ రాత్రి',
    'how are you': 'మీరు ఎలా ఉన్నారు?',
    yes: 'అవును',
    no: 'కాదు',
    please: 'దయచేసి',
    sorry: 'క్షమించండి',
    welcome: 'స్వాగతం',
  },
  gu: {
    hello: 'નમસ્તે',
    'thank you': 'આભાર',
    'good morning': 'સુપ્રભાત',
    'good night': 'શુભ રાત્રિ',
    'how are you': 'તમે કેમ છો?',
    yes: 'હા',
    no: 'ના',
    please: 'કૃપા કરીને',
    sorry: 'માફ કરશો',
    welcome: 'સ્વાગત',
  },
  kn: {
    hello: 'ನಮಸ್ಕಾರ',
    'thank you': 'ಧನ್ಯವಾದ',
    'good morning': 'ಶುಭೋದಯ',
    'good night': 'ಶುಭ ರಾತ್ರಿ',
    'how are you': 'ಹೇಗಿದ್ದೀರಿ?',
    yes: 'ಹೌದು',
    no: 'ಇಲ್ಲ',
    please: 'ದಯವಿಟ್ಟು',
    sorry: 'ಕ್ಷಮಿಸಿ',
    welcome: 'ಸ್ವಾಗತ',
  },
  ml: {
    hello: 'നമസ്കാരം',
    'thank you': 'നന്ദി',
    'good morning': 'സുപ്രഭാതം',
    'good night': 'ശുഭ രാത്രി',
    'how are you': 'സുഖമാണോ?',
    yes: 'അതെ',
    no: 'ഇല്ല',
    please: 'ദയവായി',
    sorry: 'ക്ഷമിക്കണം',
    welcome: 'സ്വാഗതം',
  },
  pa: {
    hello: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ',
    'thank you': 'ਧੰਨਵਾਦ',
    'good morning': 'ਸ਼ੁਭ ਸਵੇਰ',
    'good night': 'ਸ਼ੁਭ ਰਾਤ',
    'how are you': 'ਤੁਸੀਂ ਕਿਵੇਂ ਹੋ?',
    yes: 'ਹਾਂ',
    no: 'ਨਹੀਂ',
    please: 'ਕਿਰਪਾ ਕਰਕੇ',
    sorry: 'ਮਾਫ਼ ਕਰੋ',
    welcome: 'ਜੀ ਆਇਆਂ ਨੂੰ',
  },
  or: {
    hello: 'ନମସ୍କାର',
    'thank you': 'ଧନ୍ୟବାଦ',
    'good morning': 'ଶୁଭ ସକାଳ',
    'good night': 'ଶୁଭ ରାତ୍ରି',
    'how are you': 'ଆପଣ କେମିତି ଅଛନ୍ତି?',
    yes: 'ହଁ',
    no: 'ନା',
    please: 'ଦୟାକରି',
    sorry: 'କ୍ଷମା କରନ୍ତୁ',
    welcome: 'ସ୍ୱାଗତ',
  },
  as: {
    hello: 'নমস্কাৰ',
    'thank you': 'ধন্যবাদ',
    'good morning': 'শুভ ৰাতিপুৱা',
    'good night': 'শুভ ৰাতি',
    'how are you': 'আপুনি কেনে আছে?',
    yes: 'হয়',
    no: 'নহয়',
    please: 'অনুগ্ৰহ কৰি',
    sorry: 'ক্ষমা কৰিব',
    welcome: 'স্বাগতম',
  },
  ur: {
    hello: 'السلام علیکم',
    'thank you': 'شکریہ',
    'good morning': 'صبح بخیر',
    'good night': 'شب بخیر',
    'how are you': 'آپ کیسے ہیں؟',
    yes: 'ہاں',
    no: 'نہیں',
    please: 'براہ کرم',
    sorry: 'معاف کیجیے',
    welcome: 'خوش آمدید',
  },
  sa: {
    hello: 'नमस्ते',
    'thank you': 'धन्यवादः',
    'good morning': 'शुभ प्रभातम्',
    'good night': 'शुभ रात्रिः',
    'how are you': 'भवान् कथम् अस्ति?',
    yes: 'आम्',
    no: 'न',
    please: 'कृपया',
    sorry: 'क्षमस्व',
    welcome: 'स्वागतम्',
  },
  ne: {
    hello: 'नमस्ते',
    'thank you': 'धन्यवाद',
    'good morning': 'शुभ प्रभात',
    'good night': 'शुभ रात्रि',
    'how are you': 'तपाईंलाई कस्तो छ?',
    yes: 'हो',
    no: 'होइन',
    please: 'कृपया',
    sorry: 'माफ गर्नुहोस्',
    welcome: 'स्वागतम्',
  },
  si: {
    hello: 'ආයුබෝවන්',
    'thank you': 'ස්තූතියි',
    'good morning': 'සුබ උදෑසනක්',
    'good night': 'සුබ රාත්‍රියක්',
    'how are you': 'කොහොමද?',
    yes: 'ඔව්',
    no: 'නැත',
    please: 'කරුණාකර',
    sorry: 'සමාවෙන්න',
    welcome: 'සාදරයෙන් පිළිගනිමු',
  },
  ks: {
    hello: 'سلام',
    'thank you': 'شکریہ',
    'good morning': 'صبح بخیر',
    'good night': 'شب بخیر',
    'how are you': 'تُہۍ کِتھ پٲٹھ چھِو؟',
    yes: 'ہاں',
    no: 'نہ',
    please: 'مہربانی',
    sorry: 'معاف',
    welcome: 'خوش آمدید',
  },
  mai: {
    hello: 'प्रणाम',
    'thank you': 'धन्यवाद',
    'good morning': 'शुभ प्रभात',
    'good night': 'शुभ राति',
    'how are you': 'अहाँ कोना छी?',
    yes: 'हँ',
    no: 'नहि',
    please: 'कृपया',
    sorry: 'क्षमा करू',
    welcome: 'स्वागत',
  },
  sat: {
    hello: 'ᱡᱚᱦᱟᱨ',
    'thank you': 'ᱥᱟᱨᱦᱟᱣ',
    'good morning': 'ᱥᱩᱵᱷ ᱥᱮᱛᱟᱜ',
    'good night': 'ᱥᱩᱵᱷ ᱧᱤᱫᱟᱹ',
    'how are you': 'ᱱᱟᱯᱟᱭ ᱢᱮᱱᱟᱢᱟ?',
    yes: 'ᱦᱮᱸ',
    no: 'ᱵᱟᱝ',
    please: 'ᱫᱚᱭᱟᱠᱟᱛᱮ',
    sorry: 'ᱢᱟᱱᱟ ᱢᱮ',
    welcome: 'ᱥᱩᱞᱩᱠ',
  },
  bo: {
    hello: 'བཀྲ་ཤིས་བདེ་ལེགས',
    'thank you': 'བཀའ་དྲིན་ཆེ',
    'good morning': 'ཞོགས་པ་བདེ་ལེགས',
    'good night': 'མཚན་མོ་བདེ་ལེགས',
    'how are you': 'སྐུ་གཟུགས་བདེ་པོ་ཡིན་པས?',
    yes: 'ཡིན',
    no: 'མིན',
    please: 'ཐུགས་རྗེ་ཆེ',
    sorry: 'དགོངས་དག',
    welcome: 'ཕེབས་བསུ',
  },
  ug: {
    hello: 'ياخشىمۇسىز',
    'thank you': 'رەھمەت',
    'good morning': 'خەيرلىك ئەتىگەن',
    'good night': 'خەيرلىك كېچە',
    'how are you': 'قانداق ئەھۋالىڭىز؟',
    yes: 'ھەئە',
    no: 'ياق',
    please: 'مارھەمەت',
    sorry: 'كەچۈرۈڭ',
    welcome: 'قارشى ئالىمىز',
  },
};

const ENGLISH_TO_HINDI: Record<string, string> = {
  hello: 'नमस्ते',
  thanks: 'धन्यवाद',
  'thank you': 'धन्यवाद',
  please: 'कृपया',
  sorry: 'माफ़ करें',
  yes: 'हाँ',
  no: 'नहीं',
  water: 'पानी',
  food: 'खाना',
  money: 'पैसा',
  home: 'घर',
  school: 'स्कूल',
  teacher: 'शिक्षक',
  student: 'विद्यार्थी',
  doctor: 'डॉक्टर',
  medicine: 'दवा',
  today: 'आज',
  tomorrow: 'कल',
  good: 'अच्छा',
  morning: 'सुबह',
  night: 'रात',
  friend: 'दोस्त',
  name: 'नाम',
  what: 'क्या',
  how: 'कैसे',
  why: 'क्यों',
  where: 'कहाँ',
  when: 'कब',
  i: 'मैं',
  you: 'तुम',
  we: 'हम',
  my: 'मेरा',
  your: 'तुम्हारा',
  is: 'है',
  are: 'हैं',
  not: 'नहीं',
};

const ENGLISH_TO_HINGLISH: Record<string, string> = {
  hello: 'namaste',
  thanks: 'dhanyavaad',
  'thank you': 'dhanyavaad',
  please: 'kripya',
  sorry: 'maaf kijiye',
  yes: 'haan',
  no: 'nahi',
  water: 'pani',
  food: 'khana',
  money: 'paisa',
  home: 'ghar',
  teacher: 'teacher',
  student: 'student',
  doctor: 'doctor',
  medicine: 'dawa',
  today: 'aaj',
  tomorrow: 'kal',
  good: 'acha',
  morning: 'subah',
  night: 'raat',
  friend: 'dost',
  name: 'naam',
  what: 'kya',
  how: 'kaise',
  why: 'kyun',
  where: 'kahan',
  when: 'kab',
  i: 'main',
  you: 'aap',
  we: 'hum',
  my: 'mera',
  your: 'aapka',
  is: 'hai',
  are: 'hain',
  not: 'nahi',
};

const HINGLISH_TO_HINDI: Record<string, string> = {
  hai: 'है',
  hain: 'हैं',
  nahi: 'नहीं',
  nahin: 'नहीं',
  kya: 'क्या',
  kaise: 'कैसे',
  kaisa: 'कैसा',
  kar: 'कर',
  karo: 'करो',
  karna: 'करना',
  karta: 'करता',
  mera: 'मेरा',
  meri: 'मेरी',
  aap: 'आप',
  tum: 'तुम',
  bhai: 'भाई',
  paisa: 'पैसा',
  paise: 'पैसे',
  kitna: 'कितना',
  kab: 'कब',
  kahan: 'कहाँ',
  chahiye: 'चाहिए',
  acha: 'अच्छा',
  achha: 'अच्छा',
  theek: 'ठीक',
  thik: 'ठीक',
  hoga: 'होगा',
  matlab: 'मतलब',
  batao: 'बताओ',
  namaste: 'नमस्ते',
  namaskar: 'नमस्कार',
  dhanyavaad: 'धन्यवाद',
  shukriya: 'शुक्रिया',
  haan: 'हाँ',
  ji: 'जी',
  ke: 'के',
  ka: 'का',
  ki: 'की',
  se: 'से',
  me: 'में',
  mein: 'में',
  aur: 'और',
  lekin: 'लेकिन',
  abhi: 'अभी',
  aaj: 'आज',
  kal: 'कल',
  subah: 'सुबह',
  raat: 'रात',
  ghar: 'घर',
  kaam: 'काम',
  school: 'स्कूल',
  padhai: 'पढ़ाई',
  exam: 'परीक्षा',
  kitab: 'किताब',
  dost: 'दोस्त',
  khana: 'खाना',
  pani: 'पानी',
  chai: 'चाय',
  kyun: 'क्यों',
  kaun: 'कौन',
  kuch: 'कुछ',
  sab: 'सब',
  bahut: 'बहुत',
  thoda: 'थोड़ा',
  jaldi: 'जल्दी',
  chalo: 'चलो',
  suno: 'सुनो',
  dekho: 'देखो',
  samajh: 'समझ',
  madad: 'मदद',
  kripya: 'कृपया',
  swagat: 'स्वागत',
  suprabhat: 'सुप्रभात',
  shubh: 'शुभ',
  good: 'अच्छा',
  morning: 'सुबह',
  night: 'रात',
  hello: 'नमस्ते',
  thank: 'धन्यवाद',
  you: 'तुम',
  i: 'मैं',
  am: 'हूँ',
  is: 'है',
  are: 'हैं',
  not: 'नहीं',
  please: 'कृपया',
  sorry: 'माफ़ करें',
  yes: 'हाँ',
  no: 'नहीं',
  water: 'पानी',
  food: 'खाना',
  money: 'पैसा',
  home: 'घर',
  teacher: 'शिक्षक',
  student: 'विद्यार्थी',
  doctor: 'डॉक्टर',
  medicine: 'दवा',
  today: 'आज',
  tomorrow: 'कल',
  what: 'क्या',
  how: 'कैसे',
  why: 'क्यों',
  where: 'कहाँ',
  when: 'कब',
};

const HINDI_TO_ENGLISH: Record<string, string> = Object.entries(ENGLISH_TO_HINDI).reduce(
  (acc, [english, hindi]) => {
    if (!acc[hindi]) {
      acc[hindi] = english;
    }
    return acc;
  },
  {} as Record<string, string>,
);

const HINGLISH_TO_ENGLISH: Record<string, string> = Object.entries(ENGLISH_TO_HINGLISH).reduce(
  (acc, [english, hinglish]) => {
    if (!acc[hinglish]) {
      acc[hinglish] = english;
    }
    return acc;
  },
  {} as Record<string, string>,
);

const DEV_CONSONANTS: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'ng',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'ny',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  क़: 'q',
  ख़: 'kh',
  ग़: 'gh',
  ज़: 'z',
  ड़: 'r',
  ढ़: 'rh',
  फ़: 'f',
};

const DEV_VOWELS: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
};

const DEV_MATRAS: Record<string, string> = {
  'ा': 'aa',
  'ि': 'i',
  'ी': 'ee',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
};

const DEV_CONJUNCTS: Record<string, string> = {
  क्ष: 'ksh',
  त्र: 'tr',
  ज्ञ: 'gy',
  श्र: 'shr',
};

export function getLanguages(): LanguageInfo[] {
  return LANGUAGES.map((language) => ({ ...language }));
}

export function isSupportedLanguage(code: string): boolean {
  return Boolean(
    LANGUAGE_BY_CODE[
      String(code ?? '')
        .trim()
        .toLowerCase()
    ],
  );
}

function normalizeLanguageCode(code: string): string {
  const normalized = String(code ?? '')
    .trim()
    .toLowerCase();
  if (normalized === 'en-in' || normalized === 'english') {
    return 'en';
  }
  if (normalized === 'hi-in' || normalized === 'hindi') {
    return 'hi';
  }
  if (normalized === 'hinglish' || normalized === 'hi-en') {
    return 'hinglish';
  }
  return normalized;
}

export function detectScript(text: string): string {
  const input = String(text ?? '');
  let bestScript = 'Unknown';
  let bestCount = 0;
  for (const range of SCRIPT_RANGES) {
    const matches = input.match(new RegExp(range.re.source, 'g'));
    const count = matches ? matches.length : 0;
    if (count > bestCount) {
      bestCount = count;
      bestScript = range.script;
    }
  }
  const latinCount = (input.match(/[A-Za-z]/g) ?? []).length;
  if (latinCount > bestCount) {
    bestScript = 'Latin';
  }
  return bestScript;
}

function countScriptChars(text: string): { script: string; count: number; total: number } {
  const input = String(text ?? '');
  let total = 0;
  let bestScript = 'Unknown';
  let bestCount = 0;
  for (const range of SCRIPT_RANGES) {
    const matches = input.match(new RegExp(range.re.source, 'g'));
    const count = matches ? matches.length : 0;
    total += count;
    if (count > bestCount) {
      bestCount = count;
      bestScript = range.script;
    }
  }
  const latinCount = (input.match(/[A-Za-z]/g) ?? []).length;
  total += latinCount;
  if (latinCount > bestCount) {
    bestCount = latinCount;
    bestScript = 'Latin';
  }
  return { script: bestScript, count: bestCount, total };
}

function detectDevanagariLanguage(text: string): string {
  if (/(आहे|आणि|नाही|मला|तुम्ही)/.test(text)) {
    return 'mr';
  }
  if (/(छन्|होइन|गर्न|नेपाल|तपाईं)/.test(text)) {
    return 'ne';
  }
  if (/(भवान्|अस्ति|तस्य|किम्|सन्ति)/.test(text)) {
    return 'sa';
  }
  if (/(अहाँ|छी|करू|हमर)/.test(text)) {
    return 'mai';
  }
  return 'hi';
}

export function detectLanguage(text: string): LanguageDetection {
  const input = String(text ?? '').trim();
  if (!input) {
    return { language: 'en', script: 'Unknown', confidence: 0, hinglish: false };
  }
  const scriptInfo = countScriptChars(input);
  if (scriptInfo.script === 'Unknown' || scriptInfo.total === 0) {
    return { language: 'en', script: 'Unknown', confidence: 0, hinglish: false };
  }
  if (scriptInfo.script !== 'Latin') {
    const language =
      scriptInfo.script === 'Devanagari'
        ? detectDevanagariLanguage(input)
        : (SCRIPT_TO_LANGUAGE[scriptInfo.script] ?? 'hi');
    const confidence = Math.min(
      0.99,
      Math.round((scriptInfo.count / scriptInfo.total) * 100) / 100,
    );
    return { language, script: scriptInfo.script, confidence, hinglish: false };
  }

  const tokens =
    input
      .toLowerCase()
      .match(/[a-z]+/g)
      ?.filter((token) => token.length > 1) ?? [];
  if (tokens.length === 0) {
    return { language: 'en', script: 'Latin', confidence: 0, hinglish: false };
  }
  let hinglishHits = 0;
  let englishHits = 0;
  for (const token of tokens) {
    if (HINGLISH_WORDS.has(token)) {
      hinglishHits += 1;
    }
    if (ENGLISH_WORDS.has(token)) {
      englishHits += 1;
    }
  }
  const hinglish = hinglishHits > 0 && hinglishHits >= englishHits;
  const language = hinglish ? 'hinglish' : 'en';
  const matched = hinglish ? hinglishHits : englishHits;
  const confidence =
    matched > 0
      ? Math.min(0.99, Math.max(0.5, Math.round((matched / tokens.length) * 100) / 100))
      : 0.5;
  return { language, script: 'Latin', confidence, hinglish };
}

export function transliterateDevanagariToLatin(text: string): string {
  const chars = Array.from(String(text ?? ''));
  let out = '';
  let i = 0;
  while (i < chars.length) {
    const two = chars[i] + (chars[i + 1] ?? '');
    if (DEV_CONJUNCTS[two]) {
      out += DEV_CONJUNCTS[two];
      i += 2;
      const next = chars[i];
      if (next && DEV_MATRAS[next]) {
        out += DEV_MATRAS[next];
        i += 1;
      } else if (next === '्') {
        i += 1;
      } else {
        out += 'a';
      }
      continue;
    }
    const char = chars[i];
    if (DEV_CONSONANTS[char]) {
      out += DEV_CONSONANTS[char];
      const next = chars[i + 1];
      if (next && DEV_MATRAS[next]) {
        out += DEV_MATRAS[next];
        i += 2;
      } else if (next === '्') {
        i += 2;
      } else if (next && (DEV_CONSONANTS[next] || DEV_VOWELS[next])) {
        out += 'a';
        i += 1;
      } else {
        i += 1;
      }
      continue;
    }
    if (DEV_VOWELS[char]) {
      out += DEV_VOWELS[char];
      i += 1;
      continue;
    }
    if (DEV_MATRAS[char]) {
      out += DEV_MATRAS[char];
      i += 1;
      continue;
    }
    if (char === 'ं' || char === 'ँ') {
      out += 'n';
      i += 1;
      continue;
    }
    if (char === 'ः') {
      out += 'h';
      i += 1;
      continue;
    }
    if (char === '्') {
      i += 1;
      continue;
    }
    if (char === '।') {
      out += '.';
      i += 1;
      continue;
    }
    out += char;
    i += 1;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function replaceWordMap(text: string, map: Record<string, string>): string {
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  if (keys.length === 0) {
    return text;
  }
  const pattern = new RegExp(
    `(?<![A-Za-z\\u0900-\\u097F])(${keys.map(escapeRegex).join('|')})(?![A-Za-z\\u0900-\\u097F])`,
    'gi',
  );
  return text.replace(pattern, (match) => {
    const replacement = map[match.toLowerCase()] ?? map[match];
    return replacement ?? match;
  });
}

function replacePhrases(text: string, targetLanguage: string): string {
  const targetPhrases = PHRASES_BY_LANG[targetLanguage];
  if (!targetPhrases) {
    return text;
  }
  let out = text;
  const canonicalKeys = Object.keys(PHRASES_BY_LANG.en).sort((a, b) => b.length - a.length);
  for (const key of canonicalKeys) {
    const replacement = targetPhrases[key];
    if (!replacement) {
      continue;
    }
    const pattern = new RegExp(`(?<![A-Za-z])${escapeRegex(key)}(?![A-Za-z])`, 'gi');
    out = out.replace(pattern, replacement);
  }
  return out;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function latinToDevanagariWords(text: string): string {
  return replaceWordMap(text, HINGLISH_TO_HINDI);
}

function translateStandard(text: string, sourceLanguage: string, targetLanguage: string): string {
  if (sourceLanguage === targetLanguage) {
    return text;
  }
  if (targetLanguage === 'en') {
    if (sourceLanguage === 'hi' || sourceLanguage === 'mr' || sourceLanguage === 'ne') {
      return replaceWordMap(text, HINDI_TO_ENGLISH);
    }
    if (sourceLanguage === 'hinglish') {
      return replaceWordMap(text, HINGLISH_TO_ENGLISH);
    }
    return text;
  }
  if (targetLanguage === 'hi') {
    if (sourceLanguage === 'en') {
      return replaceWordMap(replacePhrases(text, 'hi'), ENGLISH_TO_HINDI);
    }
    if (sourceLanguage === 'hinglish') {
      return replaceWordMap(replacePhrases(text, 'hi'), HINGLISH_TO_HINDI);
    }
    return replacePhrases(text, 'hi');
  }
  if (targetLanguage === 'hinglish') {
    return toHinglish(text, sourceLanguage);
  }
  if (sourceLanguage === 'en' || sourceLanguage === 'hinglish') {
    return replacePhrases(text, targetLanguage);
  }
  return replacePhrases(text, targetLanguage);
}

function toHinglish(text: string, sourceLanguage: string): string {
  if (sourceLanguage === 'hinglish') {
    return text;
  }
  const sourceScript = detectScript(text);
  if (sourceScript === 'Devanagari') {
    return transliterateDevanagariToLatin(text);
  }
  if (sourceLanguage === 'en' || sourceScript === 'Latin') {
    const withPhrases = replacePhrases(text, 'hinglish');
    return replaceWordMap(withPhrases, ENGLISH_TO_HINGLISH);
  }
  const phraseTranslated = replacePhrases(text, 'hinglish');
  return phraseTranslated;
}

function transliterate(text: string, targetLanguage: string, sourceLanguage: string): string {
  const target = LANGUAGE_BY_CODE[targetLanguage];
  const sourceScript = detectScript(text);
  if (!target) {
    return text;
  }
  if (target.script === 'Latin') {
    if (sourceScript === 'Devanagari') {
      return transliterateDevanagariToLatin(text);
    }
    if (sourceLanguage === 'en' && targetLanguage === 'hinglish') {
      return replaceWordMap(text, ENGLISH_TO_HINGLISH);
    }
    return text;
  }
  if (target.script === 'Devanagari') {
    if (sourceScript === 'Devanagari') {
      return text;
    }
    if (sourceScript === 'Latin') {
      return latinToDevanagariWords(text);
    }
    return translateStandard(text, sourceLanguage, targetLanguage);
  }
  return translateStandard(text, sourceLanguage, targetLanguage);
}

export function transformLanguage(input: {
  text: string;
  targetLanguage: string;
  mode?: TransformMode;
}): TransformResult {
  const text = String(input.text ?? '').trim();
  if (!text) {
    throw new Error('text is required');
  }
  const target = normalizeLanguageCode(input.targetLanguage);
  if (!LANGUAGE_BY_CODE[target]) {
    throw new Error(`Unsupported language: ${input.targetLanguage}`);
  }
  const detection = detectLanguage(text);
  const mode: TransformMode = input.mode ?? (target === 'hinglish' ? 'hinglish' : 'standard');
  if (mode !== 'standard' && mode !== 'hinglish' && mode !== 'transliterate') {
    throw new Error('mode must be standard, hinglish or transliterate');
  }
  let output: string;
  if (mode === 'transliterate') {
    output = transliterate(text, target, detection.language);
  } else if (mode === 'hinglish' || target === 'hinglish') {
    output = toHinglish(text, detection.language);
  } else {
    output = translateStandard(text, detection.language, target);
  }
  return {
    text: output,
    language: target,
    mode,
    sourceLanguage: detection.language,
  };
}

// The 25-language catalog. Honest voice-support labels:
//  - "tested": clinically intended primary languages (English, Hindi, Gujarati)
//  - "partial": a browser speech engine locale is typically available but NOT clinically tested
//  - "text": translated interface only — no verified voice recognition
// The 22 Eighth Schedule languages are flagged `schedule: true`; English, Bhojpuri and
// Rajasthani are the three additional options.

export type VoiceSupport = "tested" | "partial" | "text";

export interface Language {
  code: string;
  name: string;
  native: string;
  bcp47: string;
  rtl: boolean;
  support: VoiceSupport;
  schedule: boolean;
}

export const LANGUAGES: Language[] = [
  { code: "en", name: "English", native: "English", bcp47: "en-IN", rtl: false, support: "tested", schedule: false },
  { code: "hi", name: "Hindi", native: "हिन्दी", bcp47: "hi-IN", rtl: false, support: "tested", schedule: true },
  { code: "gu", name: "Gujarati", native: "ગુજરાતી", bcp47: "gu-IN", rtl: false, support: "tested", schedule: true },
  { code: "bn", name: "Bengali", native: "বাংলা", bcp47: "bn-IN", rtl: false, support: "partial", schedule: true },
  { code: "ta", name: "Tamil", native: "தமிழ்", bcp47: "ta-IN", rtl: false, support: "partial", schedule: true },
  { code: "te", name: "Telugu", native: "తెలుగు", bcp47: "te-IN", rtl: false, support: "partial", schedule: true },
  { code: "mr", name: "Marathi", native: "मराठी", bcp47: "mr-IN", rtl: false, support: "partial", schedule: true },
  { code: "kn", name: "Kannada", native: "ಕನ್ನಡ", bcp47: "kn-IN", rtl: false, support: "partial", schedule: true },
  { code: "ml", name: "Malayalam", native: "മലയാളം", bcp47: "ml-IN", rtl: false, support: "partial", schedule: true },
  { code: "pa", name: "Punjabi", native: "ਪੰਜਾਬੀ", bcp47: "pa-Guru-IN", rtl: false, support: "partial", schedule: true },
  { code: "or", name: "Odia", native: "ଓଡ଼ିଆ", bcp47: "or-IN", rtl: false, support: "partial", schedule: true },
  { code: "ur", name: "Urdu", native: "اردو", bcp47: "ur-IN", rtl: true, support: "partial", schedule: true },
  { code: "as", name: "Assamese", native: "অসমীয়া", bcp47: "as-IN", rtl: false, support: "partial", schedule: true },
  { code: "ne", name: "Nepali", native: "नेपाली", bcp47: "ne-NP", rtl: false, support: "partial", schedule: true },
  { code: "sa", name: "Sanskrit", native: "संस्कृतम्", bcp47: "sa-IN", rtl: false, support: "partial", schedule: true },
  { code: "sd", name: "Sindhi", native: "سنڌي", bcp47: "sd-IN", rtl: true, support: "partial", schedule: true },
  { code: "ks", name: "Kashmiri", native: "کٲشُر", bcp47: "ks-IN", rtl: true, support: "text", schedule: true },
  { code: "kok", name: "Konkani", native: "कोंकणी", bcp47: "kok-IN", rtl: false, support: "text", schedule: true },
  { code: "mai", name: "Maithili", native: "मैथिली", bcp47: "mai-IN", rtl: false, support: "text", schedule: true },
  { code: "mni", name: "Manipuri (Meitei)", native: "মৈতৈলোন্", bcp47: "mni-IN", rtl: false, support: "text", schedule: true },
  { code: "sat", name: "Santali", native: "ᱥᱟᱱᱛᱟᱲᱤ", bcp47: "sat-IN", rtl: false, support: "text", schedule: true },
  { code: "doi", name: "Dogri", native: "डोगरी", bcp47: "doi-IN", rtl: false, support: "text", schedule: true },
  { code: "brx", name: "Bodo", native: "बर'", bcp47: "brx-IN", rtl: false, support: "text", schedule: true },
  { code: "bho", name: "Bhojpuri", native: "भोजपुरी", bcp47: "bho-IN", rtl: false, support: "text", schedule: false },
  { code: "raj", name: "Rajasthani", native: "राजस्थानी", bcp47: "raj-IN", rtl: false, support: "text", schedule: false },
];

export function findLanguage(code: string): Language | undefined {
  return LANGUAGES.find((l) => l.code === code);
}

export const RECENT_KEY = "bolotoken.recent-languages";

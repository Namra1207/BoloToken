// Multilingual intent helpers: yes/no words per language, regional numerals,
// phone extraction and name cleaning. Context decides what a short answer MEANS —
// "haan" confirms a booking only when the conversation is at the confirm step.

const AFFIRM: Record<string, string[]> = {
  en: ["yes", "yeah", "yep", "ya", "sure", "ok", "okay", "correct", "right", "confirm", "yes please", "book it"],
  hi: ["हाँ", "हां", "जी", "हां जी", "जी हां", "बिल्कुल", "ठीक", "सही", "हां करो", "जी सही", "पक्का"],
  gu: ["હા", "હાં", "હો", "હા કરો", "બરાબર", "સાચું", "હાજી", "હા જી", "એવોજ", "સરસ", "ઓકે", "ચાલશે", "બરોબર", "yes", "ok"],
  bn: ["হ্যাঁ", "ঠিক", "সম্মত", "অবশ্যই"],
  ta: ["ஆம்", "சரி", "ஓகே", "ஆமா"],
  te: ["అవును", "సరే", "ఓకే", "హాను"],
  mr: ["हो", "बरोबर", "ठीक", "अगदी"],
  kn: ["ಹೌದು", "ಹೌದು ಸರಿ", "ಸರಿ", "ಓಕೆ", "ಹೂಂ", "ಹಾ", "ಹಾಂ", "ಆಯ್ತು", "ಖಂಡಿತ", "ಸರಿಯಾಗಿದೆ", "ಹೌದ್", "yes", "ok"],
  ml: ["അതെ", "ശരി", "ഓകെ"],
  pa: ["ਹਾਂ", "ਠੀਕ", "ਬਿਲਕੁਲ"],
  or: ["ହଁ", "ଠିକ୍", "ଅବଶ୍ୟ"],
  ur: ["ہاں", "جی", "بالکل", "ٹھیک"],
  as: ["হয়", "ঠিক"],
  ne: ["हो", "ठीक"],
  sa: ["आम्", "अस्तु", "समीकम्"],
  sd: ["هئا", "بالکل"],
  ks: ["آ", "ठीक"],
  kok: ["हो", "बरोबर"],
  mai: ["हौं", "ठीक", "जी"],
  mni: ["হৌজিক", "ঠিক"],
  sat: ["हो", "ठीक"],
  doi: ["हाँ", "ठीक"],
  brx: ["हां", "मोजां"],
  bho: ["हां", "बा", "ठीक", "जी"],
  raj: ["हां", "ठीक", "सै"],
};

const NEGATE: Record<string, string[]> = {
  en: ["no", "nope", "not", "don't", "change", "wrong", "cancel"],
  hi: ["नहीं", "नही", "ना", "गलत", "बदलो", "रद्द", "नहीं चाहिए"],
  gu: ["ના", "નહીં", "નહિ", "ખોટું", "બદલો", "રદ", "no"],
  bn: ["না", "ভুল", "বদলাও", "বাতিল"],
  ta: ["இல்லை", "தவறு", "மாற்று", "ரத்து"],
  te: ["కాదు", "తప్పు", "మార్చు", "రద్దు"],
  mr: ["नाही", "चूक", "बदल", "रद्द"],
  kn: ["ಇಲ್ಲ", "ಬೇಡ", "ತಪ್ಪು", "ಬದಲಿಸು", "ರದ್ದು", "ಅಲ್ಲ", "no"],
  ml: ["വേണ്ട", "തെറ്റ്", "മാറ്റുക", "റദ്ദാക്കുക"],
  pa: ["ਨਹੀਂ", "ਗਲਤ", "ਬਦਲੋ", "ਰੱਦ"],
  or: ["ନା", "ଭୁଲ", "ବଦଳାଅ", "ବାତିଲ"],
  ur: ["نہیں", "غلط", "بدلو", "منسوخ"],
  as: ["নহয়", "ভুল"],
  ne: ["होइन", "गलत"],
  sa: ["न", "मा अस्तु"],
  sd: ["نه", "غلط"],
  ks: ["نہ", "غلط"],
  kok: ["ना", "चूक"],
  mai: ["नै", "गलत"],
  mni: ["নত্তে"],
  sat: ["ना"],
  doi: ["नई", "गलत"],
  brx: ["नङा"],
  bho: ["नाहीं", "गलत"],
  raj: ["ना", "गलत"],
};

const REGIONAL_DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
  "૦": "0", "૧": "1", "૨": "2", "૩": "3", "૪": "4", "૫": "5", "૬": "6", "૭": "7", "૮": "8", "૯": "9",
  "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4", "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9",
  "௦": "0", "௧": "1", "௨": "2", "௩": "3", "௪": "4", "௫": "5", "௬": "6", "௭": "7", "௮": "8", "௯": "9",
  "౦": "0", "౧": "1", "౨": "2", "౩": "3", "౪": "4", "౫": "5", "౬": "6", "౭": "7", "౮": "8", "౯": "9",
  "೦": "0", "೧": "1", "೨": "2", "೩": "3", "೪": "4", "೫": "5", "೬": "6", "೭": "7", "೮": "8", "೯": "9",
  "൦": "0", "൧": "1", "൨": "2", "൩": "3", "൪": "4", "൫": "5", "൬": "6", "൭": "7", "൮": "8", "൯": "9",
  "୦": "0", "୧": "1", "୨": "2", "୩": "3", "୪": "4", "୫": "5", "୬": "6", "୭": "7", "୮": "8", "୯": "9",
  "੦": "0", "੧": "1", "੨": "2", "੩": "3", "੪": "4", "੫": "5", "੬": "6", "੭": "7", "੮": "8", "੯": "9",
  "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
};

/** English number words + common Hindi/Gujarati/Bengali/Tamil spoken digits for ASR output. */
const DIGIT_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  shunya: "0", sunn: "0", ek: "1", do: "2", teen: "3", char: "4", paanch: "5", panch: "5", chhe: "6",
  saat: "7", saat2: "7", aath: "8", nau: "9",
  શૂન્ય: "0", એક: "1", બે: "2", ત્રણ: "3", ચાર: "4", "પાંચ": "5", છ: "6", સાત: "7", આઠ: "8", નવ: "9",
  শূন্য: "0", এক: "1", দুই: "2", তিন: "3", চার: "4", "পাঁচ": "5", ছয়: "6", সাত: "7", আট: "8", নয়: "9",
  "பூஜ்யம்": "0", "ஒன்று": "1", "இரண்டு": "2", "மூன்று": "3", "நான்கு": "4", "ஐந்து": "5",
  "ஆறு": "6", "ஏழு": "7", "எட்டு": "8", "ஒன்பது": "9",
};

export function toAsciiDigits(text: string): string {
  return text.replace(/[०-९૦-૯০-৯௦-௯౦-౯೦-೯൦-൯୦-୯੦-੯۰-۹]/g, (ch) => REGIONAL_DIGITS[ch] ?? ch);
}

export function classifyYesNo(text: string, lang: string): "yes" | "no" | null {
  const clean = text.toLowerCase().trim();
  if (!clean) return null;
  const tokens = clean.split(/[\s,.!?।]+/).filter(Boolean);
  const affirm = AFFIRM[lang] ?? AFFIRM.en;
  const negate = NEGATE[lang] ?? NEGATE.en;
  const hit = (list: string[]) => list.some((w) => (w.includes(" ") ? clean.includes(w) : tokens.includes(w)));
  const neg = hit(negate);
  const aff = hit(affirm);
  if (neg) return "no";
  if (aff) return "yes";
  return null;
}

/** Pull a 10-digit Indian mobile out of mixed speech (digits may arrive spaced or as words). */
export function extractPhone(text: string): string | null {
  let s = toAsciiDigits(text).toLowerCase();
  s = s.replace(/[\s\-().]/g, "");
  // map spoken digit words
  s = s.split(/[^a-z0-9\u0900-\u097F\u0A80-\u0AFF\u0980-\u09FF\u0B80-\u0BFF]+/).map((w) => DIGIT_WORDS[w] ?? w).join("");
  const digits = s.replace(/\D/g, "");
  if (digits.length >= 10) {
    const candidate = digits.slice(-10);
    if (/^[6-9]\d{9}$/.test(candidate)) return candidate;
  }
  return null;
}

const NAME_FILLERS: RegExp[] = [
  /my name is/i, /this is/i, /^i am\b/i, /name is/i,
  /मेरा नाम/i, /मेरा नाम है/i, /मैं हूँ/i, /^मैं\b/i, /नाम है/i,
  /મારું નામ/i, /^હું\b/i, /નામ છે/i,
  /আমার নাম/i, /^আমি\b/i,
  /என் பெயர்/i, /பெயர்/i,
  /నా పేరు/i,
  /माझं नाव/i, /माझे नाव/i, /^मी\b/i,
  /mera naam/i, /mera nam/i,
  /ನನ್ನ ಹೆಸರು/i, /ಹೆಸರು/i, /^ನಾನು\b/i, /ಅಂತ$/i,
];

export function cleanName(text: string): string {
  let s = text.trim();
  for (const re of NAME_FILLERS) s = s.replace(re, " ");
  // drop trailing copulas and honorifics that ASR often appends
  s = s.replace(/\b(hai|है|છે|అవును|ahen|naam|नाम|નામ)\b/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s.slice(0, 60);
}

export type ChangeTarget = "doctor" | "name" | "phone" | "cancel" | null;

const CHANGE_WORDS: Array<{ re: RegExp; target: ChangeTarget }> = [
  { re: /\b(cancel|रद्द|રદ|বাতিল|ரத்து|రద్దు|रद्द|منسوخ)\b/i, target: "cancel" },
  { re: /\b(doctor|dr|डॉक्टर|ડૉક્ટર|ডাক্তার|மருத்துவர்|డాక్టర్|डॉ|वैद्य)\b/i, target: "doctor" },
  { re: /\b(phone|number|mobile|फोन|नंबर|ફોન|નંબર|ফোন|ஃபோன்|ఫోన్|मोबाईल)\b/i, target: "phone" },
  { re: /\b(name|नाम|નામ|নাম|பெயர்|పేరు|नाव)\b/i, target: "name" },
];

export function detectChangeTarget(text: string): ChangeTarget {
  const lower = toAsciiDigits(text.toLowerCase());
  for (const { re, target } of CHANGE_WORDS) {
    if (re.test(lower)) return target;
  }
  return null;
}

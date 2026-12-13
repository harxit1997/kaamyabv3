// Rule-based extraction for spoken answers in Hindi, Marathi, English and the mixes people
// actually speak (Hinglish, Marathi-English). Every extractor returns a value plus a
// confidence in [0, 1]. The interview engine re-asks when confidence is low.
//
// Safety rule that runs through this file: a "no" must never be recorded as "yes".
// When an answer has both negative and positive words, we return "no" or "unclear",
// never "yes".

import { AREAS } from './areas.js';

// ---------------------------------------------------------------- text helpers

const DEV_DIGITS = '०१२३४५६७८९';

export function normalize(text = '') {
  return String(text)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(DEV_DIGITS.indexOf(d)))
    .replace(/(\d),(\d)/g, '$1$2') // 15,000 -> 15000
    .replace(/(\w)['’](\w)/g, '$1$2') // can't -> cant, don't -> dont
    .replace(/[।॥.,!?;:"“”'‘’()[\]{}…\-–—/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokens(text) {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

function hasPhrase(norm, phrases) {
  const padded = ` ${norm} `;
  return phrases.find((p) => padded.includes(` ${p} `)) || null;
}

// ---------------------------------------------------------------- yes / no

// Phrases that contain a negative word but mean "yes / that's fine".
const YES_DESPITE_NEGATION = [
  'no problem', 'not a problem', 'no issue', 'no issues', 'not an issue',
  'problem nahi', 'problem nahin', 'koi problem nahi', 'dikkat nahi', 'dikkat nahin', 'koi dikkat nahi',
  'pareshani nahi', 'issue nahi', 'koi baat nahi', 'harkat nahi', 'kahi harkat nahi', 'adchan nahi',
  'prob nahi', 'tension nahi', 'tension nahin',
  'प्रॉब्लम नहीं', 'प्रोब्लम नहीं', 'दिक्कत नहीं', 'कोई दिक्कत नहीं', 'परेशानी नहीं', 'समस्या नहीं',
  'कोई बात नहीं', 'टेंशन नहीं', 'हरकत नाही', 'काही हरकत नाही', 'अडचण नाही', 'काही अडचण नाही',
  'प्रॉब्लम नाही', 'प्रोब्लेम नाही', 'टेन्शन नाही',
];

const NEG_WORDS = new Set([
  'no', 'nope', 'not', 'never', 'cannot', 'cant', 'dont', 'wont', 'nah',
  'nahi', 'nahin', 'nai', 'nhi', 'mat', 'naahi', 'nahee', 'nako', 'naka', 'nay',
  'नहीं', 'नही', 'नहि', 'मत', 'नाही', 'नाहीं', 'नको', 'नका',
]);
// "na" is negative only when it is the whole answer ("chalega na" means "it will work, right?").
const NEG_ALONE = new Set(['na', 'ना', 'naa', 'न']);

// Explicit affirmatives. When these appear together with a negative, the answer is unclear.
const STRONG_YES = new Set([
  'yes', 'yeah', 'yep', 'yup', 'haan', 'han', 'ha', 'haa', 'haanji', 'hanji', 'ho', 'hoy', 'hoyy',
  'हाँ', 'हां', 'हा', 'हाॅं', 'हो', 'होय', 'हांजी', 'हाँजी',
]);
// Other positive words. When these appear with a negative ("theek nahi"), the answer is "no".
const VERB_YES = new Set(['hai', 'hain', 'hoon', 'hu', 'aahe', 'ahe', 'ahet', 'है', 'हैं', 'हूँ', 'हूं', 'आहे', 'आहेत', 'have', 'got']);
const SOFT_YES = new Set([
  'ok', 'okay', 'okk', 'sure', 'fine', 'correct', 'right', 'alright', 'agreed', 'definitely', 'absolutely', 'have', 'got',
  'theek', 'thik', 'sahi', 'chalega', 'chalta', 'bilkul', 'zaroor', 'jarur', 'pakka', 'hai', 'hain', 'hoon', 'hu',
  'chalel', 'barobar', 'jamel', 'nakki', 'aahe', 'ahe', 'ahet', 'thikay',
  'ठीक', 'सही', 'चलेगा', 'चलता', 'बिल्कुल', 'बिलकुल', 'ज़रूर', 'जरूर', 'पक्का', 'है', 'हैं', 'हूँ', 'हूं',
  'चालेल', 'बरोबर', 'जमेल', 'नक्की', 'आहे', 'आहेत', 'ठीकाय', 'ओके', 'ओके।', 'येस', 'शुअर',
]);
const HONORIFIC = new Set(['ji', 'jee', 'जी', 'sir', 'madam', 'saheb', 'साहेब', 'भाऊ', 'bhau']);
const AMBIGUOUS_YES = new Set(['ho', 'हो']);
const QUESTION_WORDS = new Set([
  'kya', 'kyaa', 'kitna', 'kitni', 'kitne', 'kab', 'kahan', 'kahaan', 'kaun', 'kaise', 'kaisa', 'kyon', 'kyun',
  'kay', 'kaay', 'kiti', 'kadhi', 'kuthe', 'kon', 'kasa', 'kashi',
  'what', 'how', 'when', 'where', 'which', 'who', 'why',
  'क्या', 'कितना', 'कितनी', 'कितने', 'कब', 'कहाँ', 'कहां', 'कौन', 'कैसे', 'कैसा', 'क्यों',
  'काय', 'किती', 'कधी', 'कुठे', 'कोण', 'कसा', 'कशी',
]);

/**
 * Yes / no detection.
 * @returns {{ value: true|false|null, confidence: number }}
 */
export function extractYesNo(text) {
  let norm = normalize(text);
  if (!norm) return { value: null, confidence: 0 };

  let yesPhrase = false;
  for (const p of YES_DESPITE_NEGATION) {
    const padded = ` ${norm} `;
    if (padded.includes(` ${p} `)) {
      yesPhrase = true;
      norm = padded.replace(` ${p} `, ' ').trim();
    }
  }
  const toks = norm ? norm.split(' ') : [];
  let neg = toks.some((t) => NEG_WORDS.has(t));
  if (!neg && toks.length > 0 && toks.every((t) => NEG_ALONE.has(t) || HONORIFIC.has(t))) neg = true;
  const strong = toks.some((t) => STRONG_YES.has(t));
  // "है" / "हूँ" / "aahe" are also just "is" / "am": they count as a yes only in a short answer
  // ("हाँ, है", "आधार है"), never inside a sentence ("अभी मैं बिज़ी हूँ, बाद में कॉल करो").
  const soft = toks.some((t) => SOFT_YES.has(t) && (!VERB_YES.has(t) || toks.length <= 4));
  const honorificOnly = toks.some((t) => HONORIFIC.has(t)) && !strong && !soft;

  if (neg) {
    // Never turn a negative into a yes.
    if (strong || yesPhrase) return { value: null, confidence: 0.3 }; // "haan... nahi" -> ask again
    return { value: false, confidence: soft ? 0.8 : 0.92 };
  }
  // "काम क्या है?" (what is the work?) and "aap robot ho kya?" are questions, not a "yes": a soft
  // word like "है", or "ho" (yes in Marathi, but "are" in Hindi), inside a question does not count.
  // A clear "haan" / "होय" still does.
  const question = toks.some((t) => QUESTION_WORDS.has(t));
  const onlyAmbiguous = strong && toks.filter((t) => STRONG_YES.has(t)).every((t) => AMBIGUOUS_YES.has(t));
  if (question && (onlyAmbiguous || (!strong && !yesPhrase && soft))) return { value: null, confidence: 0 };
  if (strong) return { value: true, confidence: 0.92 };
  if (yesPhrase) return { value: true, confidence: 0.88 };
  if (soft) return { value: true, confidence: 0.75 };
  if (honorificOnly) return { value: true, confidence: 0.6 }; // "ji" alone usually means yes
  return { value: null, confidence: 0 };
}

// ---------------------------------------------------------------- numbers

const HI_NUM = {
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छः': 6, 'छे': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10,
  'ग्यारह': 11, 'बारह': 12, 'तेरह': 13, 'चौदह': 14, 'पंद्रह': 15, 'पन्द्रह': 15, 'सोलह': 16, 'सत्रह': 17, 'अठारह': 18, 'उन्नीस': 19, 'बीस': 20,
  'इक्कीस': 21, 'बाईस': 22, 'तेईस': 23, 'चौबीस': 24, 'पच्चीस': 25, 'छब्बीस': 26, 'सत्ताईस': 27, 'अट्ठाईस': 28, 'अठ्ठाईस': 28, 'उनतीस': 29, 'तीस': 30,
  'इकतीस': 31, 'बत्तीस': 32, 'तैंतीस': 33, 'चौंतीस': 34, 'पैंतीस': 35, 'छत्तीस': 36, 'सैंतीस': 37, 'अड़तीस': 38, 'उनतालीस': 39, 'चालीस': 40,
  'इकतालीस': 41, 'बयालीस': 42, 'तैंतालीस': 43, 'चवालीस': 44, 'पैंतालीस': 45, 'छियालीस': 46, 'सैंतालीस': 47, 'अड़तालीस': 48, 'उनचास': 49, 'पचास': 50,
  'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90,
  'ek': 1, 'teen': 3, 'tin': 3, 'char': 4, 'chaar': 4, 'paanch': 5, 'panch': 5, 'chhe': 6, 'che': 6, 'saat': 7, 'sat': 7, 'aath': 8, 'nau': 9, 'das': 10,
  'gyarah': 11, 'gyara': 11, 'barah': 12, 'baarah': 12, 'terah': 13, 'chaudah': 14, 'chauda': 14, 'pandrah': 15, 'pandra': 15, 'solah': 16, 'sola': 16,
  'satrah': 17, 'satra': 17, 'atharah': 18, 'athara': 18, 'attharah': 18, 'unnis': 19, 'unees': 19, 'bees': 20, 'bis': 20,
  'ikkis': 21, 'baais': 22, 'bais': 22, 'teis': 23, 'tees': 30, 'chaubis': 24, 'chobis': 24, 'pachis': 25, 'pachchis': 25, 'pacchis': 25,
  'chhabbis': 26, 'chabbis': 26, 'sattais': 27, 'satais': 27, 'atthais': 28, 'athais': 28, 'untis': 29, 'tis': 30, 'battis': 32, 'paintis': 35,
  'chhattis': 36, 'chattis': 36, 'chalis': 40, 'chaalis': 40, 'pachas': 50, 'pachaas': 50,
  // Long-vowel spellings people type or speech-to-text writes ("pachees saal").
  'unnees': 19, 'ikkees': 21, 'baaees': 22, 'baees': 22, 'teees': 23, 'tehees': 23, 'chaubees': 24, 'chaubbees': 24, 'pachees': 25, 'pacchees': 25, 'pachchees': 25,
  'chhabbees': 26, 'chabbees': 26, 'sattaees': 27, 'sattaies': 27, 'atthaees': 28, 'athaees': 28, 'untees': 29, 'ikattees': 31, 'iktees': 31, 'battees': 32,
  'tetees': 33, 'taintees': 33, 'chautees': 34, 'chauntees': 34, 'paintees': 35, 'pentees': 35, 'chhattees': 36, 'saintees': 37, 'adtees': 38, 'artees': 38,
  'untalees': 39, 'chalees': 40, 'chaalees': 40, 'iktalees': 41, 'bayalees': 42, 'paintalees': 45, 'pachaas': 50,
};
const MR_NUM = {
  'एक': 1, 'दोन': 2, 'तीन': 3, 'चार': 4, 'पाच': 5, 'सहा': 6, 'सात': 7, 'आठ': 8, 'नऊ': 9, 'दहा': 10,
  'अकरा': 11, 'बारा': 12, 'तेरा': 13, 'चौदा': 14, 'पंधरा': 15, 'सोळा': 16, 'सतरा': 17, 'अठरा': 18, 'एकोणीस': 19, 'वीस': 20,
  'एकवीस': 21, 'बावीस': 22, 'तेवीस': 23, 'चोवीस': 24, 'चौवीस': 24, 'पंचवीस': 25, 'सव्वीस': 26, 'सत्तावीस': 27, 'अठ्ठावीस': 28, 'अठ्ठाविस': 28, 'एकोणतीस': 29, 'तीस': 30,
  'एकतीस': 31, 'बत्तीस': 32, 'तेहतीस': 33, 'चौतीस': 34, 'पस्तीस': 35, 'छत्तीस': 36, 'सदतीस': 37, 'अडतीस': 38, 'एकोणचाळीस': 39, 'चाळीस': 40,
  'एक्केचाळीस': 41, 'बेचाळीस': 42, 'त्रेचाळीस': 43, 'चव्वेचाळीस': 44, 'पंचेचाळीस': 45, 'शेहेचाळीस': 46, 'सत्तेचाळीस': 47, 'अठ्ठेचाळीस': 48, 'एकोणपन्नास': 49, 'पन्नास': 50,
  'सत्तर': 70, 'ऐंशी': 80, 'नव्वद': 90,
  'ek': 1, 'don': 2, 'teen': 3, 'char': 4, 'paach': 5, 'pach': 5, 'saha': 6, 'saat': 7, 'aath': 8, 'nau': 9, 'daha': 10,
  'akra': 11, 'bara': 12, 'tera': 13, 'chauda': 14, 'pandhra': 15, 'sola': 16, 'satra': 17, 'athra': 18, 'ekonis': 19, 'vees': 20, 'vis': 20,
  'ekvis': 21, 'bavis': 22, 'tevis': 23, 'chovis': 24, 'panchvis': 25, 'savvis': 26, 'sattavis': 27, 'aththavis': 28, 'tees': 30, 'chalis': 40, 'pannas': 50,
};
const EN_NUM = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const EN_TENS = new Set([20, 30, 40, 50, 60, 70, 80, 90]);
const MULTIPLIERS = {
  thousand: 1000, hazaar: 1000, hazar: 1000, hajar: 1000, hajaar: 1000, 'हज़ार': 1000, 'हजार': 1000, k: 1000,
  lakh: 100000, lac: 100000, 'लाख': 100000,
  hundred: 100, sau: 100, 'सौ': 100, 'शे': 100, 'शंभर': 100,
};
const FRACTIONS = { dedh: 1.5, 'डेढ़': 1.5, 'डेढ': 1.5, dhai: 2.5, 'ढाई': 2.5, 'दीड': 1.5, did: 1.5, 'अडीच': 2.5, adich: 2.5 };

function numberDict(lang) {
  // Merge order matters: the call's language wins on collisions (Hindi "तेरा" is "your", Marathi "तेरा" is 13).
  if (lang === 'mr') return { ...HI_NUM, ...EN_NUM, ...MR_NUM };
  if (lang === 'hi') return { ...MR_NUM, ...EN_NUM, ...HI_NUM, 'तेरा': undefined, 'बारा': undefined };
  return { ...MR_NUM, ...HI_NUM, ...EN_NUM };
}

/**
 * Finds every number spoken in the text: digits, number words, "15 hazaar", "pandhra hajar", "15k".
 * @returns {number[]}
 */
export function extractNumbers(text, lang = 'en') {
  const dict = numberDict(lang);
  const out = [];
  let total = 0;
  let cur = null;
  const flush = () => {
    if (cur !== null || total > 0) out.push(total + (cur || 0));
    total = 0;
    cur = null;
  };
  for (let tok of tokens(text)) {
    // "15k", "15000rs", "24saal"
    const m = tok.match(/^(\d+(?:\.\d+)?)(k|rs|₹|saal|sal)?$/);
    if (/^₹/.test(tok)) tok = tok.slice(1);
    let val = null;
    let mult = null;
    if (m) {
      val = parseFloat(m[1]);
      if (m[2] === 'k') mult = 1000;
    } else if (/^\d+/.test(tok)) {
      val = parseFloat(tok);
    } else if (dict[tok] !== undefined) {
      val = dict[tok];
    } else if (tok.endsWith('शे') && typeof dict[tok.slice(0, -2)] === 'number') {
      val = dict[tok.slice(0, -2)] * 100; // Marathi "पंधराशे" (1,500), "नऊशे" (900)
    } else if (FRACTIONS[tok] !== undefined) {
      val = FRACTIONS[tok];
    } else if (MULTIPLIERS[tok] !== undefined) {
      mult = MULTIPLIERS[tok];
    } else {
      flush();
      continue;
    }
    if (val !== null) {
      if (cur !== null && EN_TENS.has(cur) && val < 10) cur += val; // "twenty four"
      else {
        if (cur !== null) flush();
        cur = val;
      }
    }
    if (mult !== null) {
      if (mult >= 1000) {
        total += (cur ?? 1) * mult;
        cur = null;
      } else cur = (cur ?? 1) * mult;
    }
  }
  flush();
  return out.map((n) => Math.round(n));
}

const AGE_UNITS = ['saal', 'sal', 'years', 'year', 'yrs', 'varsh', 'varsha', 'वर्ष', 'वर्षे', 'वर्षांचा', 'वर्षांची', 'वर्षाचा', 'साल', 'बरस', 'वय', 'उम्र', 'umar', 'age', 'old'];

/** Age in years (14 to 80). */
export function extractAge(text, lang) {
  const nums = extractNumbers(text, lang).filter((n) => n >= 14 && n <= 80);
  if (nums.length === 0) return { value: null, confidence: 0 };
  const norm = normalize(text);
  const hasUnit = AGE_UNITS.some((u) => norm.includes(u));
  if (nums.length === 1) return { value: nums[0], confidence: hasUnit ? 0.93 : 0.85 };
  // Several numbers ("24 ya 25"): take the first, but with low confidence so we confirm.
  return { value: nums[0], confidence: 0.45 };
}

/** Expected monthly pay in rupees. */
export function extractPay(text, lang, unit = 'month') {
  const nums = extractNumbers(text, lang);
  // A job paid by the day: "fifteen hundred", "800 a day".
  if (unit === 'day') {
    const daily = nums.filter((n) => n >= 200 && n <= 5000);
    return daily.length ? { value: daily[0], confidence: daily.length === 1 ? 0.9 : 0.6 } : { value: null, confidence: 0 };
  }
  const big = nums.filter((n) => n >= 3000 && n <= 200000);
  if (big.length >= 1) return { value: big[0], confidence: big.length === 1 ? 0.9 : 0.6 };
  // "pandrah" alone almost always means 15 thousand in a pay answer.
  const small = nums.filter((n) => n >= 5 && n <= 99);
  if (small.length === 1) return { value: small[0] * 1000, confidence: 0.6 };
  return { value: null, confidence: 0 };
}

// ---------------------------------------------------------------- areas

function normDev(s) {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[़ँं]/g, '') // nukta, chandrabindu, anusvara
    .replace(/ळ/g, 'ल')
    .replace(/ण/g, 'न')
    .replace(/ष/g, 'श')
    .replace(/ॅ|ॉ/g, '')
    .replace(/v/g, 'w')
    .replace(/ee/g, 'i')
    .replace(/aa/g, 'a')
    .replace(/oo/g, 'u');
}

function similarity(a, b) {
  if (a === b) return 1;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return 0;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return 1 - dp[m][n] / Math.max(m, n);
}

const AREA_INDEX = AREAS.flatMap((a) => [...a.aliases, a.en, a.hi, a.mr].map((alias) => ({ key: a.key, alias: normDev(alias) })));

/**
 * Fuzzy-matches a Pune area in the answer.
 * @returns {{ value: string|null, confidence: number }} value is an area key from areas.js
 */
const AREA_NOT = new Set(['नहीं', 'नही', 'नहि', 'नाही', 'nahi', 'nahin', 'nai', 'not', 'nahi,']);
const soundOutline = (w) => w.toLowerCase().replace(/h/g, '').replace(/[aeiouy]/g, '').replace(/d/g, 't').replace(/g/g, 'k').replace(/w/g, 'v').replace(/(.)\1+/g, '$1');

/** @param opts.soundAlike also match by sound (only for a short answer to "where do you live?") */
export function extractArea(text, opts = {}) {
  const words = normalize(text).split(' ').filter(Boolean);
  const soundAlike = !!opts.soundAlike && words.length <= 3;
  let best = { key: null, score: 0 };
  for (let size = 1; size <= 3; size++) {
    for (let i = 0; i + size <= words.length; i++) {
      // "मैं वाकड़ नहीं, हिंजेवाड़ी में रहता हूँ": an area followed by "not" is the one they are
      // correcting away from, never the answer.
      if (AREA_NOT.has(words[i + size]) || words[i - 1] === 'not') continue;
      const chunk = normDev(words.slice(i, i + size).join(''));
      if (chunk.length < 3) continue;
      for (const { key, alias } of AREA_INDEX) {
        if (alias.length < 3) continue;
        let s = similarity(chunk, alias);
        // Words like "हडपसरमध्ये" (in Hadapsar) or "hadapsarmein": the alias is a prefix.
        if (s < 1 && alias.length >= 4 && chunk.startsWith(alias) && chunk.length - alias.length <= 7) s = 0.97;
        if (s > best.score) best = { key, score: s };
      }
      // Sound-alike, for what speech-to-text makes of an area ("Karate" for Kharadi): the same
      // consonants, with t/d, k/g and v/w taken as one. Latin words only, a weak match.
      if (soundAlike && best.score < 0.8 && size === 1 && /^[a-z]{4,}$/.test(words[i])) {
        const o = soundOutline(words[i]);
        const hit = o.length >= 3 && AREA_INDEX.find(({ alias }) => /^[a-z]+$/.test(alias) && soundOutline(alias) === o);
        if (hit) best = { key: hit.key, score: 0.8, sound: true };
      }
    }
  }
  if (best.sound) return { value: best.key, confidence: 0.68, guess: true };
  if (best.score >= 0.99) return { value: best.key, confidence: 0.95 };
  if (best.score >= 0.75) return { value: best.key, confidence: +(best.score * 0.85).toFixed(2) };
  return { value: null, confidence: 0 };
}

// ---------------------------------------------------------------- joining date

const DAYS = [
  { key: 'monday', words: ['monday', 'mon', 'somvar', 'somwar', 'सोमवार', 'सोमवारी', 'सोमवारपासून', 'सोमवारसे', 'मंडे', 'मन्डे'] },
  { key: 'tuesday', words: ['tuesday', 'tue', 'mangalvar', 'mangalwar', 'मंगलवार', 'मंगळवार', 'मंगळवारी', 'ट्यूसडे', 'ट्यूज़डे', 'ट्युसडे'] },
  { key: 'wednesday', words: ['wednesday', 'wed', 'budhvar', 'budhwar', 'बुधवार', 'बुधवारी', 'वेडनेसडे', 'वेन्सडे', 'वेनसडे'] },
  { key: 'thursday', words: ['thursday', 'thu', 'guruvar', 'guruwar', 'गुरुवार', 'गुरूवार', 'गुरुवारी', 'बृहस्पतिवार', 'थर्सडे', 'थर्स्डे'] },
  { key: 'friday', words: ['friday', 'fri', 'shukravar', 'shukrawar', 'शुक्रवार', 'शुक्रवारी', 'फ्राइडे', 'फ्रायडे'] },
  { key: 'saturday', words: ['saturday', 'sat', 'shanivar', 'shaniwar', 'शनिवार', 'शनिवारी', 'सैटरडे', 'सॅटरडे', 'सटरडे'] },
  { key: 'sunday', words: ['sunday', 'sun', 'ravivar', 'raviwar', 'itvaar', 'itwar', 'रविवार', 'इतवार', 'रविवारी', 'संडे'] },
];
const RELATIVE = [
  { key: 'immediately', words: ['immediately', 'right away', 'anytime', 'any time', 'abhi', 'turant', 'turat', 'fauran', 'lagech', 'aatach', 'अभी', 'तुरंत', 'फौरन', 'लगेच', 'आत्ताच', 'आताच', 'कधीही', 'कभी भी', 'jab bolo', 'जब बोलो'] },
  { key: 'dayafter', words: ['day after tomorrow', 'parso', 'parson', 'parsho', 'parva', 'परसों', 'परसो', 'परवा'] },
  { key: 'today', words: ['today', 'aaj', 'aj', 'आज', 'आजच'] },
  { key: 'tomorrow', words: ['tomorrow', 'kal', 'udya', 'udyaa', 'कल', 'उद्या', 'उद्यापासून'] },
  { key: 'nextweek', words: ['next week', 'agle hafte', 'agle week', 'pudhchya athavdyat', 'pudhchya week', 'अगले हफ्ते', 'अगले हफ़्ते', 'अगले सप्ताह', 'पुढच्या आठवड्यात', 'पुढच्या आठवड्यापासून'] },
];

/** Joining date as a key: today | tomorrow | dayafter | immediately | nextweek | monday..sunday | date:N */
export function extractJoinDate(text) {
  const norm = normalize(text);
  if (!norm) return { value: null, confidence: 0 };
  for (const r of RELATIVE) if (hasPhrase(norm, r.words)) return { value: r.key, confidence: 0.9 };
  for (const d of DAYS) if (hasPhrase(norm, d.words)) return { value: d.key, confidence: 0.9 };
  // (\b does not work after Devanagari in JS regex, so match a space or the end instead)
  const dm = norm.match(/(\d{1,2})\s*(tarikh|तारीख|तारखेला|तारखेपासून|st|nd|rd|th)(?=\s|$)/);
  if (dm && +dm[1] >= 1 && +dm[1] <= 31) return { value: `date:${+dm[1]}`, confidence: 0.85 };
  return { value: null, confidence: 0 };
}

// ---------------------------------------------------------------- intents

const HUMAN_PATTERNS = [
  /insaa?n se baat/, /insan se baat/, /aadmi se baat/, /kisi (insaan|aadmi|vyakti|person) se/, /manager se baat/,
  /इंसान से बात/, /इन्सान से बात/, /आदमी से बात/, /किसी इंसान/, /व्यक्ति से बात/,
  /माणसाशी बोल/, /माणसाशी बात/, /माणसाला/, /manasashi bol/, /manasa shi bol/, /माणूस द्या/, /व्यक्तीशी बोल/,
  /talk to (a |an |some )?(real )?(person|human|someone|agent|recruiter|manager)/, /speak (to|with) (a |an )?(real )?(person|human|someone|agent)/,
  /real person/, /human please/, /connect me to (a |an )?(person|human|agent)/,
];
export function wantsHuman(text) {
  const norm = normalize(text);
  return HUMAN_PATTERNS.some((re) => re.test(norm));
}

const REPEAT_WORDS = [
  'repeat', 'again', 'sorry', 'what', 'pardon', 'phir se', 'fir se', 'dobara', 'dubara', 'kya bola', 'samajh nahi', 'samjha nahi',
  'फिर से', 'दोबारा', 'क्या बोला', 'समझ नहीं', 'समझा नहीं', 'पुन्हा', 'परत सांगा', 'परत बोला', 'समजलं नाही', 'समजले नाही', 'काय म्हणालात', 'kay mhanalat', 'punha', 'parat sanga',
];
export function wantsRepeat(text) {
  const norm = normalize(text);
  if (!norm) return false;
  const toks = norm.split(' ');
  // A bare "क्या?" / "काय?" / "huh?" is "say that again", not a question.
  if (toks.length <= 2 && toks.every((t) => ['क्या', 'काय', 'kya', 'kay', 'kaay', 'huh', 'हं', 'हँ', 'ji', 'जी', 'sir'].includes(t))) return true;
  const short = toks.length <= 5;
  // "What is the salary?" names what it asks about: a question, not "say that again".
  if (/(^| )(what|kya|काय|क्या)( |$)/.test(norm) && !hasPhrase(norm, REPEAT_WORDS.filter((w) => w !== 'what'))
    && (extractTopics(text).some((t) => t !== 'other') || /(^| )(job|jobs|work|naukri|नौकरी|काम|area|time|shift|duty)( |$)/.test(norm))) return false;
  return short && !!hasPhrase(norm, REPEAT_WORDS);
}

// Topics a candidate may ask about at the end of the call.
const TOPICS = [
  { key: 'pf', words: ['pf', 'provident', 'पीएफ', 'पी एफ', 'esi', 'esic', 'ईएसआई', 'insurance', 'बीमा', 'विमा'] },
  { key: 'pay', words: ['salary', 'pay', 'paisa', 'paise', 'pagar', 'pagaar', 'tankha', 'tankhwah', 'वेतन', 'सैलरी', 'तनख्वाह', 'पगार', 'पैसे', 'पैसा', 'पेमेंट', 'payment'] },
  { key: 'weekly_off', words: ['off', 'chhutti', 'chutti', 'holiday', 'leave', 'weekly', 'week off', 'सुट्टी', 'सुट्ट्या', 'सुट्या', 'छुट्टी', 'छुट्टियाँ', 'छुट्टियां', 'रजा', 'सुटी', 'ऑफ', 'sutti'] },
  { key: 'timing', words: ['timing', 'time', 'hours', 'hour', 'shift', 'duty kitne baje', 'kitne baje', 'कितने बजे', 'किती वाजता', 'samay', 'वेळ', 'समय', 'टाइमिंग', 'शिफ्ट', 'ghante', 'घंटे', 'तास'] },
  { key: 'transport', words: ['transport', 'bus', 'cab', 'pickup', 'drop', 'travel', 'gaadi', 'गाडी', 'गाड़ी', 'कैब', 'ट्रान्सपोर्ट', 'ट्रांसपोर्ट'] },
  { key: 'food', words: ['food', 'canteen', 'khana', 'jevan', 'खाना', 'जेवण', 'कैंटीन', 'कॅन्टीन', 'meal', 'nashta', 'नाश्ता'] },
  { key: 'stay', words: ['room', 'rehna', 'rehne', 'rahne', 'kholi', 'accommodation', 'stay', 'hostel', 'रूम', 'रहना', 'रहने', 'खोली', 'राहायची', 'राहण्याची', 'हॉस्टेल'] },
  { key: 'uniform', words: ['uniform', 'dress', 'वर्दी', 'यूनिफॉर्म', 'युनिफॉर्म', 'ड्रेस', 'shoes', 'जूते'] },
  { key: 'overtime', words: ['overtime', 'ot', 'ओवरटाइम', 'ओव्हरटाइम', 'extra'] },
  { key: 'work', words: ['kaam kya', 'kya kaam', 'kaam kaisa', 'काम क्या', 'क्या काम', 'काम कैसा', 'काम काय', 'काय काम', 'what work', 'what is the work', 'what job', 'which work', 'duty kya', 'ड्यूटी क्या'] },
  { key: 'location', words: ['kahan hai', 'kahaan hai', 'कहाँ है', 'कहां है', 'कुठे आहे', 'address', 'पता क्या', 'पत्ता', 'location', 'where is'] },
  { key: 'documents', words: ['document', 'documents', 'कागज़', 'कागज', 'कागदपत्र', 'डॉक्यूमेंट', 'डॉक्युमेंट', 'kya lana', 'क्या लाना', 'काय आणायचं'] },
];
export function extractTopics(text) {
  // English plurals count as the word ("timings", "salaries", "holidays").
  const norm = normalize(text).replace(/\b([a-z]{3,}?)(ies)\b/g, '$1y').replace(/\b([a-z]{3,}[^s])s\b/g, '$1');
  return TOPICS.filter((t) => hasPhrase(norm, t.words)).map((t) => t.key);
}

// Which must-have the candidate wants to correct after the read-back.
const CORRECTION_TARGETS = [
  { key: 'area', words: ['area', 'address', 'jagah', 'jagha', 'rehta', 'rehte', 'ghar', 'location', 'जगह', 'पता', 'घर', 'एरिया', 'ठिकाण', 'पत्ता', 'राहतो', 'राहते', 'रहता', 'रहते', 'दूर', 'distance', 'km'] },
  { key: 'shift', words: ['shift', 'night', 'raat', 'ratri', 'din', 'day', 'शिफ्ट', 'रात', 'रात्री', 'रात्र', 'नाइट', 'दिन', 'दिवस'] },
  { key: 'aadhaar', words: ['aadhaar', 'aadhar', 'adhar', 'आधार', 'card', 'कार्ड'] },
  { key: 'age', words: ['age', 'umar', 'umr', 'saal', 'vay', 'old', 'उम्र', 'उमर', 'साल', 'वय', 'वर्ष'] },
];
export function extractCorrectionTarget(text) {
  const norm = normalize(text);
  const hit = CORRECTION_TARGETS.find((t) => hasPhrase(norm, t.words));
  return hit ? hit.key : null;
}

/** "the second one", "doosra", "Wednesday wala": index of a choice among 2 options, or null. */
export function extractChoice(text, optionWords = [[], []]) {
  const norm = normalize(text);
  const second = ['second', 'doosra', 'dusra', 'doosri', 'dusri', 'दूसरा', 'दूसरी', 'दुसरा', 'दुसरी', 'dusre', 'other', 'another', 'next', 'baad wala', 'बाद वाला', 'नंतरचा'];
  const first = ['first', 'pehla', 'pahla', 'pehli', 'pahili', 'पहला', 'पहली', 'पहिला', 'पहिली'];
  if (hasPhrase(norm, optionWords[1] || []) && !hasPhrase(norm, optionWords[0] || [])) return 1;
  if (hasPhrase(norm, optionWords[0] || []) && !hasPhrase(norm, optionWords[1] || [])) return 0;
  if (hasPhrase(norm, second)) return 1;
  if (hasPhrase(norm, first)) return 0;
  return null;
}

export const DAY_WORDS = Object.fromEntries(DAYS.map((d) => [d.key, d.words]));

// ---------------------------------------------------------------- v3: the hiring line

const LANGUAGE_WORDS = [
  { key: 'hi', names: ['hindi', 'हिंदी', 'हिन्दी', 'हिंदीत', 'hindit', 'हिंदीमध्ये', 'हिंदीमें', 'hindime', 'hindimein'] },
  { key: 'mr', names: ['marathi', 'मराठी', 'मराठीत', 'marathit', 'मराठीमध्ये', 'मराठीमें', 'marathime', 'marathimein'] },
  { key: 'en', names: ['english', 'inglish', 'इंग्लिश', 'इंग्लिशमध्ये', 'इंग्लिशमें', 'अंग्रेजी', 'अंग्रेज़ी', 'इंग्रजी', 'इंग्रजीत', 'इंग्रजीमध्ये', 'angrezi', 'angreji'] },
];
/** Which language the caller picked ("Marathi", "हिंदी", "इंग्लिश"). The call names them; no numbers. */
export function extractLanguage(text) {
  const norm = normalize(text);
  if (!norm) return { value: null, confidence: 0 };
  const named = LANGUAGE_WORDS.filter((l) => hasPhrase(norm, l.names));
  if (named.length === 1) return { value: named[0].key, confidence: 0.95 };
  return { value: null, confidence: 0 };
}

// Languages a caller may ask for that the call does not speak.
const OTHER_LANGUAGES = [
  ['Punjabi', ['punjabi', 'panjabi', 'पंजाबी', 'पंजाबीत']], ['Gujarati', ['gujarati', 'गुजराती', 'गुजरातीत']],
  ['Tamil', ['tamil', 'तमिल', 'तामिळ']], ['Telugu', ['telugu', 'तेलगु', 'तेलुगु', 'तेलुगू', 'तेलगू', 'तेलगु']],
  ['Kannada', ['kannada', 'kannad', 'कन्नड़', 'कन्नड', 'कानडी', 'कन्नडा', 'kannada', 'kanada', 'कनाडा']], ['Malayalam', ['malayalam', 'मलयालम', 'मल्याळम']],
  ['Bengali', ['bengali', 'bangla', 'बंगाली', 'बांग्ला', 'बांगला']], ['Odia', ['odia', 'oriya', 'उड़िया', 'उडिया', 'ओड़िया', 'ओडिया']],
  ['Urdu', ['urdu', 'उर्दू', 'उर्दु']], ['Bhojpuri', ['bhojpuri', 'भोजपुरी']], ['Konkani', ['konkani', 'कोंकणी', 'कोकणी']],
  ['Assamese', ['assamese', 'असमिया', 'आसामी']], ['Nepali', ['nepali', 'नेपाली']], ['Sindhi', ['sindhi', 'सिंधी']],
  ['Rajasthani', ['rajasthani', 'marwari', 'राजस्थानी', 'मारवाड़ी', 'मारवाडी']], ['Kashmiri', ['kashmiri', 'कश्मीरी']],
  ['Tulu', ['tulu', 'तुलु']], ['French', ['french', 'फ्रेंच']], ['Arabic', ['arabic', 'अरबी']],
];
// Words that make a language name a request ("Hindi mein bolo", "मराठीत बोला", "Punjabi aati hai?").
const LANG_CUE = /(^| )(में|mein|mai|me|मध्ये|मधे|madhe|madhye|बोल\S*|bol\S*|बात|baat|speak|talk|language|bhasha|bhaasha|भाषा|चलेगा|chalega|चालेल|chalel|आती|aati|aata|आता|येते|yete|येत|yet|समझ\S*|samajh\S*|समज\S*|samaj\S*|चाहिए|chahiye|पाहिजे|pahije|हवी|havi|prefer|please|pls|plz|only|sirf|फक्त|fakt|सिर्फ़|सिर्फ)( |$)/;
// Of those, the words that ask for it (not "aati", "samajh": knowing a language is not asking for
// it), or "mein" right after the language ("Marathi mein"; "Pune mein rehta hoon" is not one).
const LANG_IN = new Set(['में', 'mein', 'mai', 'me', 'मध्ये', 'मधे', 'madhe', 'madhye']);
const LANG_REQUEST = /(^| )(बोल\S*|bol\S*|बात|baat|speak|talk|language|bhasha|bhaasha|भाषा|चलेगा|chalega|चालेल|chalel|चाहिए|chahiye|पाहिजे|pahije|हवी|havi|prefer|please|pls|plz|only|sirf|फक्त|fakt|सिर्फ़|सिर्फ)( |$)/;
const ALSO = /(^| )(भी|bhi|also|too|पण|pan|सुद्धा|suddha|पण चालेल)( |$)/;
const LANG_NEG = new Set(['nahi', 'nahin', 'nhi', 'नहीं', 'नही', 'नाही', 'not', 'no', 'dont', 'cant', 'नको', 'nako']);

/**
 * The caller asks to speak a language, at any point of the call ("Hindi mein baat karo", "English
 * please", "Punjabi aati hai?"). Returns { want, not, other } or null when the words are not about
 * the language of the call. `want` is a language the call speaks (hi, mr, en); `not` one they turned
 * down ("Hindi nahi aati"); `other` a language the call does not speak ("Punjabi").
 */
export function languageRequest(text) {
  const norm = normalize(text);
  if (!norm) return null;
  const toks = norm.split(' ');
  const pos = (names) => toks.findIndex((t, i) => names.some((n) => (n.includes(' ') ? toks.slice(i, i + n.split(' ').length).join(' ') === n : t === n)));
  const named = LANGUAGE_WORDS.map((l) => ({ key: l.key, at: pos(l.names) })).filter((l) => l.at >= 0).sort((a, b) => a.at - b.at);
  const other = OTHER_LANGUAGES.find(([, w]) => hasPhrase(norm, w))?.[0] || null;
  if (!named.length && !other) return null;
  const question = toks.some((t) => QUESTION_WORDS.has(t)) || String(text).includes('?');
  if (!(toks.length <= 2 || LANG_CUE.test(norm) || question)) return null;
  const negAt = toks.findIndex((t) => LANG_NEG.has(t));
  let want = null;
  let not = null;
  if (negAt >= 0 && named.length) {
    // "Hindi nahi aati, Marathi chalega": the language just before the "no" is turned down.
    const before = named.filter((l) => l.at < negAt);
    not = (before.length ? before[before.length - 1] : named[0]).key;
    want = named.find((l) => l.key !== not)?.key || null;
  } else if (named.length === 1) want = named[0].key;
  // Only a request switches the call, never a mention: "Marathi bhi chalega" (also fine), "मराठी भी
  // समझता हूँ" (I understand it too) or "मुझे मराठी आती है" (I know it) keep the language they chose.
  if (want && !not && toks.length > 2 && (ALSO.test(norm) || (!question && !LANG_REQUEST.test(norm) && !named.some((l) => LANG_IN.has(toks[l.at + 1]))))) return null;
  if (!want && !not && !other) return null;
  return { want, not, other: want ? null : other };
}

// Questions any caller may ask, with or without a job picked. The answers come from fixed facts.
const GENERAL_QUESTIONS = [
  ['bot', / (robot|रोबोट|रोबॉट|bot|machine|मशीन|computer|कंप्यूटर|कम्प्यूटर|संगणक|ai|automatic|ऑटोमैटिक|ऑटोमॅटिक) /],
  ['fee', / (fee|fees|फीस|फी|शुल्क|charge|charges|deposit|डिपॉजिट|डिपॉझिट|registration|रजिस्ट्रेशन|commission|कमीशन|कमिशन) | (पैसे|पैसा|paise|paisa) (देने|देना|दे|लगेंगे|लगेगा|लगते|भरने|भरना|द्यावे|द्यायचे|भरावे|लागतील|लागेल|dene|dena|lagenge|lagega|bharne|bharna|dyave|lagtil) /],
  ['who', /kaun (ho|hai|bol)|कौन (हो|हैं|है|बोल)|kon (aahat|ahat|bolat)|कोण (आहात|बोलत|आहे)|who (are|is) (you|this|calling)|kahan se (bol|call)|कहाँ से (बोल|कॉल)|कहां से (बोल|कॉल)|कुठून (बोलत|कॉल)|which company|कौन सी कंपनी|कौनसी कंपनी|कोणती कंपनी|kaamyab kya|कामयाब क्या|कामयाब काय|what is kaamyab|kaun si company/],
  ['jobs', /(kaun si|kaunsi|kya|kis) (naukri|naukriyan|job|kaam)|(कौन सी|कौनसी|कौन-सी|क्या|किस) (नौकरी|नौकरियाँ|नौकरियां|जॉब|काम)|(कोणती|कोणत्या|काय) (नोकरी|नोकऱ्या|जॉब|काम)|what (jobs|job|work|kind of work) (do|are|is)|which jobs|naukri (hai|milegi)|नौकरी (है|मिलेगी) (क्या|kya)|नोकरी (आहे|मिळेल) (का|का\?)/],
  ['city', /(naukri|naukriyan|job|jobs|kaam|नौकरी|नौकरियाँ|नौकरियां|नोकरी|नोकऱ्या|जॉब|काम) (kahan|kahaan|कहाँ|कहां|कुठे|kuthe|where)|where are the jobs|कौन से (शहर|इलाके)|कोणत्या (शहरात|भागात)/],
];
/**
 * Fixed-answer questions in the caller's words: 'bot', 'fee', 'who', 'jobs', 'city' (may be empty).
 * "Robot" or "machine" counts only in a question ("मशीन चलाता था" is work they did).
 */
export function generalQuestions(text) {
  const norm = ` ${normalize(text)} `;
  const asked = soundsLikeQuestion(text);
  return GENERAL_QUESTIONS.filter(([k, re]) => re.test(norm) && (k !== 'bot' || asked)).map(([k]) => k);
}
/** Does this sound like a question ("...kya?", "kitna", "?")? */
export function soundsLikeQuestion(text) {
  const toks = tokens(text);
  const norm = normalize(text);
  return String(text || '').includes('?') || toks.some((t) => QUESTION_WORDS.has(t)) || (/(^| )(का|ka)$/.test(norm) && toks.length > 2)
    // English questions often lose their "?" in speech-to-text: "do you have...", "is there...".
    || /(^| )(do|does|did|is|are|can|could|will|would) (you|there|i|we|it|this|the|any)( |$)/.test(norm)
    || /(^| )(tell me|please tell|let me know|batao|bataiye|बताइए|बताइये|बताओ|बताना|सांगा|सांगाल)( |$)/.test(norm);
}

// Work families the hiring line asks about. "any" means any work.
const ROLE_WORDS = [
  { key: 'security_guard', words: ['security', 'guard', 'watchman', 'chowkidar', 'chaukidar', 'gate', 'सिक्योरिटी', 'सिक्युरिटी', 'सिक्यूरिटी', 'गार्ड', 'वॉचमन', 'चौकीदार', 'चौकीदारी', 'सुरक्षा', 'रखवाली', 'supervisor', 'सुपरवाइजर', 'सुपरवायझर'] },
  { key: 'housekeeping', words: ['झाड़ू', 'झाडू', 'पोछा', 'पोंछा', 'झाडलोट', 'jhadu', 'pocha', 'housekeeping', 'house keeping', 'cleaning', 'safai', 'saaf safai', 'हाउसकीपिंग', 'हाऊसकीपिंग', 'सफाई', 'साफसफाई', 'साफ सफाई', 'स्वच्छता', 'क्लीनिंग'] },
  { key: 'warehouse', words: ['गोडाऊन', 'गोदाऊन', 'गोडावून', 'warehouse', 'godown', 'godam', 'picker', 'packer', 'packing', 'loader', 'loading', 'helper', 'वेयरहाउस', 'वेअरहाउस', 'वेअरहाऊस', 'गोदाम', 'गोडाउन', 'पिकर', 'पैकर', 'पॅकर', 'पैकिंग', 'पॅकिंग', 'लोडर', 'लोडिंग', 'हेल्पर', 'factory', 'फैक्ट्री', 'फॅक्टरी', 'कारखाना'] },
  { key: 'delivery_rider', words: ['delivery', 'rider', 'bike', 'डिलीवरी', 'डिलिव्हरी', 'राइडर', 'रायडर'] },
  { key: 'waiter', words: ['waiter', 'steward', 'hotel', 'restaurant', 'cafe', 'वेटर', 'होटल', 'हॉटेल', 'रेस्टोरेंट', 'रेस्टॉरंट', 'कैफे', 'कॅफे'] },
  { key: 'banquet_server', words: ['banquets', 'बैंक्वेट्स', 'बँक्वेट्स', 'banquet', 'catering', 'caterer', 'server', 'serving', 'बैंक्वेट', 'बँक्वेट', 'कैटरिंग', 'केटरिंग', 'सर्वर', 'सर्व्हर', 'वाढप'] },
  { key: 'kitchen_helper', words: ['kitchen', 'bartan', 'किचन', 'रसोई', 'बर्तन', 'भांडी'] },
  { key: 'cook', words: ['खाना बनाने', 'खाना पकाने', 'जेवण बनवण', 'स्वैपाक', 'cooking', 'cook', 'chef', 'khana banana', 'rasoiya', 'कुक', 'शेफ', 'रसोइया', 'खाना बनाना', 'स्वयंपाक', 'आचारी'] },
  { key: 'shop_helper', words: ['shop', 'dukan', 'store', 'दुकान', 'शॉप', 'स्टोर'] },
  { key: 'bouncer', words: ['bouncer', 'bouncers', 'बाउंसर', 'बाउन्सर'] },
  { key: 'gardener', words: ['gardener', 'garden', 'mali', 'माली', 'माळी', 'गार्डन', 'बगीचा', 'बाग'] },
  { key: 'plumber', words: ['plumber', 'plumbing', 'प्लंबर', 'प्लम्बर', 'नल'] },
  { key: 'electrician', words: ['electrician', 'electric', 'wireman', 'इलेक्ट्रीशियन', 'इलेक्ट्रिशियन', 'बिजली', 'वायरमन', 'लाइट फिटिंग'] },
  { key: 'barber', words: ['barber', 'salon', 'haircut', 'nai', 'नाई', 'न्हावी', 'सैलून', 'सलून', 'हेयर कटिंग', 'कटिंग'] },
  { key: 'carpenter', words: ['carpenter', 'furniture', 'badhai', 'बढ़ई', 'सुतार', 'कारपेंटर', 'फर्नीचर', 'फर्निचर'] },
];
const ANY_WORDS = ['any', 'anything', 'any job', 'any work', 'koi bhi', 'kuch bhi', 'kahi pan', 'kahihi', 'konatahi', 'कोई भी', 'कुछ भी', 'कोणतंही', 'कोणतेही', 'काहीही', 'काही पण', 'कोणतेपण', 'कुठलंही', 'कोई सी', 'कोई सा', 'koi si', 'koi sa', 'सब', 'sab'];
export const WAREHOUSE_ROLES = ['picker', 'packer', 'loader'];

/** Lets the hiring line recognise a role an agency added (its name in each language). */
export function addRoleWords(key, words) {
  const list = [...new Set(words.map((w) => normalize(w)).filter((w) => w.length > 1))];
  const have = ROLE_WORDS.find((r) => r.key === key);
  if (have) have.words = [...new Set([...have.words, ...list])];
  else if (list.length) ROLE_WORDS.push({ key, words: list });
}

/** Kinds of work named in an answer: ["security_guard", "warehouse"], or ["any"]. */
export function extractRoles(text) {
  const norm = normalize(text);
  const hits = ROLE_WORDS.filter((r) => hasPhrase(norm, r.words)).map((r) => r.key);
  if (hits.length) return hits;
  return hasPhrase(norm, ANY_WORDS) ? ['any'] : [];
}

// "Other than security" / "सिक्योरिटी छोड़िए" / "सिक्युरिटी सोडून": the role named just before
// (Hindi, Marathi) or just after (English) one of these is work the caller does NOT want.
const EXCLUDE_AFTER_ROLE = ['के अलावा', 'के अलावे', 'के सिवा', 'के सिवाय', 'को छोड़कर', 'छोड़कर', 'छोड़ के', 'छोड़ो', 'छोड़िए', 'छोड़िये', 'छोड़ दो', 'छोड़ दीजिए', 'नहीं चाहिए', 'नहीं करना', 'नहीं करनी', 'नहीं',
  'सोडून', 'शिवाय', 'व्यतिरिक्त', 'नको', 'नाही करायचं', 'नाही',
  'ke alawa', 'ke alava', 'ke siva', 'ke sivay', 'chhodkar', 'chodkar', 'chhodo', 'chodo', 'chhodiye', 'chodiye', 'nahi chahiye', 'nahi', 'nahin', 'sodun', 'shivay', 'nako'];
const GAP_WORDS = new Set(['की', 'का', 'के', 'वाली', 'वाला', 'वाले', 'नौकरी', 'जॉब', 'काम', 'ची', 'चा', 'चे', 'चं', 'चीच', 'नोकरी', 'वाली', 'ki', 'ka', 'ke', 'wali', 'wala', 'naukri', 'job', 'kaam', 'work', 'ची']);
const PLAIN_NO = new Set(['नहीं', 'नाही', 'nahi', 'nahin']);
const VERB_AFTER_NO = new Set(['किया', 'की', 'किए', 'करता', 'करती', 'था', 'थी', 'आता', 'आती', 'केलं', 'केले', 'केला', 'केली', 'करतो', 'करते', 'होतं', 'होता', 'kiya', 'kela', 'aata', 'tha']);
const EXCLUDE_BEFORE_ROLE = ['other than', 'besides', 'except', 'apart from', 'instead of', 'not'];
// "Is there another job?" in so many words. Strong phrases cannot be a pick from a numbered list
// ("दूसरी" alone is "the second one").
const OTHER_JOB_STRONG = ['दूसरी कोई', 'कोई दूसरी', 'दूसरा कोई', 'कोई दूसरा', 'कोई और', 'और कोई', 'अलग काम', 'अलग नौकरी', 'अलग जॉब', 'कुछ और',
  'दुसरी कोणती', 'दुसरं काही', 'दुसरे काही', 'दुसरं कोणतं', 'वेगळी नोकरी', 'वेगळं काम', 'वेगळा जॉब', 'आणखी कोणती', 'इतर नोकरी', 'इतर काम',
  'another job', 'other jobs', 'different job', 'different work', 'something else', 'any other', 'anything else', 'other work', 'other kind',
  'koi aur', 'aur koi', 'dusri koi', 'koi dusri', 'kuch aur', 'alag kaam', 'dusra kahi', 'vegli naukri'];
const OTHER_JOB_WEAK = ['दूसरी जॉब', 'दूसरी नौकरी', 'दूसरा काम', 'दुसरी नोकरी', 'दुसरी जॉब', 'दुसरं काम', 'दुसरे काम', 'other job', 'dusri job', 'doosri job', 'dusri naukri', 'dusra kaam'];
// "I want housekeeping" / "is there a housekeeping job?"
const WANT_WORK = ['चाहिए', 'चाहता', 'चाहती', 'करना है', 'करनी है', 'नौकरी है', 'जॉब है', 'काम है', 'हवं', 'हवी', 'हवे', 'हवा', 'पाहिजे', 'करायचं', 'नोकरी आहे', 'जॉब आहे', 'काम आहे',
  'want', 'need', 'looking for', 'is there', 'do you have', 'chahiye', 'karna hai', 'job hai', 'naukri hai', 'hava', 'havi', 'pahije'];

// "और कोई सवाल नहीं" (no other question), "कुछ और नहीं" (nothing else), "any other doubt": the
// "other" is about something that is not a job. An "other" phrase counts only when the next two
// words are not one of these (or a job word comes first).
const NOT_JOB_AFTER_OTHER = new Set(['सवाल', 'सवाल?', 'प्रश्न', 'शंका', 'बात', 'दिक्कत', 'परेशानी', 'समस्या', 'चीज़', 'चीज', 'जानकारी', 'नहीं', 'नही', 'नाही', 'नको',
  'question', 'questions', 'doubt', 'doubts', 'problem', 'issue', 'thing', 'no', 'not', 'nothing', 'sawal', 'savaal', 'prashn', 'baat', 'nahi', 'nahin', 'nahi.']);
const JOB_WORDS = new Set(['काम', 'नौकरी', 'जॉब', 'नोकरी', 'job', 'jobs', 'work', 'kaam', 'naukri', 'kam']);
const QUESTION_NOUNS = ['सवाल', 'प्रश्न', 'शंका', 'question', 'questions', 'doubt', 'doubts', 'sawal', 'savaal', 'prashn'];
/** "कोई सवाल नहीं", "no more questions": the words are about questions, not about a job. */
export function aboutQuestions(text) {
  return !!hasPhrase(normalize(text), QUESTION_NOUNS);
}
function otherJobIn(padded, phrases) {
  return spansOf(padded, phrases).some(([, e]) => {
    const next = padded.slice(e).trim().split(' ').filter(Boolean).slice(0, 2);
    for (const w of next) {
      if (JOB_WORDS.has(w)) return true;
      if (NOT_JOB_AFTER_OTHER.has(w)) return false;
    }
    return true;
  });
}

/** Every [start, end) span where one of `phrases` occurs in the padded text (word-bounded). */
function spansOf(padded, phrases) {
  const out = [];
  for (const p of phrases) {
    const needle = ` ${p} `;
    for (let i = padded.indexOf(needle); i >= 0; i = padded.indexOf(needle, i + 1)) out.push([i, i + needle.length - 1]);
  }
  return out;
}

/**
 * Does the caller want a different job or kind of work? Returns null when nothing in the words
 * says so, else { other: 'strong'|'weak'|null, exclude: [role families named as unwanted],
 * want: [role families named as wanted], wants: true when they asked for or about work }.
 * Role keys are extractRoles' keys. The engine decides what to do with it.
 */
export function extractJobChange(text) {
  const norm = normalize(text);
  if (!norm) return null;
  const padded = ` ${norm} `;
  const roleSpans = ROLE_WORDS.flatMap((r) => spansOf(padded, r.words).map(([s, e]) => ({ key: r.key, s, e })));
  const after = spansOf(padded, EXCLUDE_AFTER_ROLE);
  const before = spansOf(padded, EXCLUDE_BEFORE_ROLE);
  const excluded = new Set();
  const gap = (from, to) => padded.slice(from, to).trim().split(' ').filter(Boolean);
  for (const r of roleSpans) {
    // A marker right after the role, with only words like "की नौकरी" / "वाली" in between
    // ("सिक्योरिटी वाली छोड़िए", "सिक्योरिटी की नौकरी नहीं चाहिए"). A bare "नहीं" followed by a verb
    // is about the past ("सिक्योरिटी का काम नहीं किया"), not a refusal.
    if (after.some(([s, e]) => s >= r.e && gap(r.e, s).every((w) => GAP_WORDS.has(w)) && gap(r.e, s).length <= 3
      && !(PLAIN_NO.has(padded.slice(s, e).trim()) && VERB_AFTER_NO.has(padded.slice(e).trim().split(' ')[0])))) excluded.add(r);
    // "other than security", "not the security one".
    if (before.some(([, e]) => e <= r.s && padded.slice(e, r.s).trim().split(' ').filter(Boolean).length <= 1)) excluded.add(r);
  }
  const exclude = [...new Set([...excluded].map((r) => r.key))];
  const want = [...new Set(roleSpans.filter((r) => !excluded.has(r)).map((r) => r.key))].filter((k) => !exclude.includes(k));
  const other = otherJobIn(padded, OTHER_JOB_STRONG) ? 'strong' : otherJobIn(padded, OTHER_JOB_WEAK) ? 'weak' : null;
  const wants = !!hasPhrase(norm, WANT_WORK);
  if (!other && !exclude.length && !(want.length && wants)) return null;
  return { other, exclude, want, wants };
}

/** A spoken 3-digit job number ("214", "दोन एक चार" is not supported; digits only). */
export function extractJobNumber(text) {
  const m = normalize(text).match(/(?:^|\s)(\d{3})(?:\s|$)/);
  return m ? m[1] : null;
}

const ORDINALS = [
  ['1', 'one', 'first', 'ek', 'pehla', 'pehli', 'pahla', 'pahila', 'pahili', 'एक', 'पहला', 'पहली', 'पहिला', 'पहिली', 'पहिल्या', 'पहले वाले', 'पहले वाला', 'पहले वाली', 'pehle wale', 'pehle wala', 'pehle wali'],
  ['2', 'two', 'second', 'do', 'don', 'doosra', 'dusra', 'doosri', 'dusri', 'दो', 'दोन', 'दूसरा', 'दूसरी', 'दुसरा', 'दुसरी', 'दुसऱ्या', 'दूसरे वाले', 'दूसरे वाला', 'दूसरे वाली', 'dusre wale', 'doosre wale', 'dusre wala'],
  ['3', 'three', 'third', 'teen', 'teesra', 'tisra', 'teesri', 'tisri', 'तीन', 'तीसरा', 'तीसरी', 'तिसरा', 'तिसरी', 'तिसऱ्या', 'तीसरे वाले', 'तीसरे वाला', 'तीसरे वाली', 'teesre wale', 'tisre wale', 'teesre wala'],
];
/** Index (0-based) of a numbered option among `count` read-out options, or null. */
export function extractPick(text, count) {
  // English "do you..." / "don't" is not Hinglish "do" (two).
  const norm = normalize(text).replace(/(^| )(do|don) (you|we|they|i|not|it|this|that|the|any|u)(?= |$)/g, '$1');
  const hits = ORDINALS.slice(0, count).map((words, i) => (hasPhrase(norm, words) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : null;
}

/** "How far can you travel?" in km (1 to 60), or null. */
export function extractKm(text, lang) {
  const norm = normalize(text);
  const nums = extractNumbers(text, lang).filter((n) => n >= 1 && n <= 60);
  if (nums.length === 1) return { value: nums[0], confidence: /km|kilo|किलो|किमी|kms/.test(norm) ? 0.93 : 0.8 };
  if (/(paas|pass|jawal|javal|nazdeek|najik|पास|नज़दीक|नजदीक|जवळ|नजीक|nearby|near)/.test(norm) && !nums.length) return { value: 5, confidence: 0.6 };
  if (/(kahin bhi|kuthehi|kahi pan|anywhere|कहीं भी|कुठेही|कुठे पण)/.test(norm)) return { value: 30, confidence: 0.75 };
  return { value: null, confidence: 0 };
}

const OPT_OUT = [
  /call (mat|na) kar/, /phone (mat|na) kar/, /mat (call|phone) kar/, /stop calling/, /dont call/, /do not call/, /no more calls/,
  /कॉल (मत|ना) कर/, /फ़?फोन (मत|ना) कर/, /मत कॉल कर/, /कॉल करू नका/, /फोन करू नका/, /call karu naka/, /phone karu naka/,
  /मला कॉल नको/, /कॉल नको/, /not looking/,
];
// "I don't want a job" opts out only when no kind of work is named: "सिक्योरिटी की नौकरी नहीं
// चाहिए" turns down security work, not every call.
const NO_JOB = [/naukri nahi chahiye/, /नौकरी नहीं चाहिए/, /नोकरी नको/];
const LATER = [/baad (me|mein|main) (call|phone|baat)/, /abhi busy/, /call (me )?later/, /\bbusy\b.*\blater\b/, /बाद में (कॉल|फ़ोन|फोन|बात)/, /अभी (मैं )?(बिज़ी|बिजी|व्यस्त)/, /नंतर (कॉल|फोन|बोलू)/, /आत्ता (मी )?(बिझी|बिजी|व्यस्त)/];
/** "I'm busy, call me later": not an answer, a request for a call back. */
export function wantsLater(text) {
  const norm = normalize(text);
  return LATER.some((re) => re.test(norm));
}
const OUTSIDE_PUNE = ['mumbai', 'bombay', 'thane', 'navi mumbai', 'nashik', 'nasik', 'nagpur', 'aurangabad', 'sambhajinagar', 'solapur', 'kolhapur', 'satara', 'sangli', 'ahmednagar', 'latur', 'delhi', 'bangalore', 'bengaluru', 'hyderabad', 'surat', 'gaon', 'village',
  'मुंबई', 'मुम्बई', 'बॉम्बे', 'ठाणे', 'नाशिक', 'नासिक', 'नागपुर', 'नागपूर', 'औरंगाबाद', 'संभाजीनगर', 'सोलापुर', 'सोलापूर', 'कोल्हापुर', 'कोल्हापूर', 'सातारा', 'सांगली', 'अहमदनगर', 'लातूर', 'दिल्ली', 'बैंगलोर', 'बंगलौर', 'हैदराबाद', 'सूरत', 'गाँव', 'गांव', 'गावी', 'गावाला',
  // Well-known areas of other cities (a caller names the area, not the city).
  'koramangala', 'kormangala', 'whitefield', 'indiranagar', 'electronic city', 'jayanagar', 'marathahalli', 'andheri', 'dadar', 'borivali', 'kurla', 'bandra', 'vashi', 'panvel', 'kalyan', 'dombivli', 'virar', 'noida', 'gurgaon', 'gurugram', 'chennai', 'kolkata', 'ahmedabad', 'jaipur', 'lucknow', 'patna', 'indore', 'bhopal', 'goa',
  'कोरमंगला', 'कोरमांगला', 'कोर मंगला', 'व्हाइटफील्ड', 'इंदिरानगर', 'अंधेरी', 'दादर', 'बोरीवली', 'कुर्ला', 'बांद्रा', 'वाशी', 'पनवेल', 'कल्याण', 'डोंबिवली', 'विरार', 'नोएडा', 'गुड़गांव', 'गुरुग्राम', 'चेन्नई', 'कोलकाता', 'अहमदाबाद', 'जयपुर', 'लखनऊ', 'पटना', 'इंदौर', 'भोपाल', 'गोवा', 'बेंगलुरु', 'बंगलुरु', 'बैंगलोर'];
/** A place outside Pune ("मुंबई में रहता हूँ", "gaon mein"): the jobs are all in Pune. */
export function outsidePune(text) {
  const norm = ` ${normalize(text)} `;
  return OUTSIDE_PUNE.some((w) => norm.includes(` ${normalize(w)} `));
}
const WRONG_NUMBER = [/wrong number/, /galat number/, /गलत नंबर/, /रॉन्ग नंबर/, /राँग नंबर/, /चुकीचा नंबर/, /chukicha number/];
/** "Wrong number": they did not mean to call. */
export function wrongNumber(text) {
  const norm = normalize(text);
  return WRONG_NUMBER.some((re) => re.test(norm));
}

// ------------------------------------------------------------------ going back to an earlier answer
// The caller changes something they said before ("मेरा नाम हर्षित है", "नहीं, मैं हडपसर में रहता हूँ",
// "उम्र बत्तीस नहीं, अट्ठाईस है"), at any step. Only clear statements count: a possessive "my name",
// a "I live in" verb, an "age" word with a number.
const MY_NAME = /(?:मेरा|मेरी|mera|meri|माझं|माझे|माझा|माझ|my)\s+(?:नाम|naam|nam|नाव|nav|naav|name)\s+(?:है\s+|is\s+|आहे\s+)?([^\s,।.!?]+)/i;
const LIVE_IN = /रहता|रहती|रहते|rehta|rehti|rahta|rahti|rehte|राहतो|राहते|राहत|rahto|rahate|i live|live in|staying|stay in/i;
const AGE_WORD = /उम्र|उमर|umar|umr|उम्र|वय|\bage\b|साल का हूँ|साल की हूँ|वर्षांचा|वर्षांची/i;
const NEGATION = /नहीं|नही|नाही|nahi|nahin|not|no\b/i;
/** A name the caller says to correct theirs, or null. */
export function changedName(text) {
  const m = String(text || '').normalize('NFC').match(MY_NAME);
  if (!m) return null;
  const n = extractName(m[1]);
  return n && !/^(क्या|kya|काय|what)$/i.test(n) ? n.split(' ')[0] : null;
}
/** A Pune area the caller says they live in, or null. */
export function changedArea(text) {
  if (!LIVE_IN.test(text)) return null;
  const a = extractArea(text);
  return a.value && a.confidence >= 0.6 ? a.value : null;
}
/** An age the caller says, correcting it ("बत्तीस नहीं, अट्ठाईस है" -> 28), or null. */
export function changedAge(text, lang) {
  if (!AGE_WORD.test(text)) return null;
  const nums = extractNumbers(text, lang).filter((n) => n >= 14 && n <= 80);
  if (!nums.length) return null;
  return NEGATION.test(text) ? nums[nums.length - 1] : nums.length === 1 ? nums[0] : null;
}
/** "Tell me about that job", "what is the work in it": a request to hear a job, not a pick. */
const ABOUT = /बताइए|बताइये|बताओ|बताना|बता दो|समझाइए|समझाओ|जानकारी|डिटेल|detail|explain|tell me|batao|bataiye|samjhao|सांगा|सांगाल|माहिती|क्या करना|क्या काम|kya karna|काय करायचं|what (is|do|would)/i;
export function asksAbout(text) {
  return ABOUT.test(String(text || '')) || /\?|क्या\s*$/.test(String(text || '').trim());
}

/** "Stop calling me": the worker opts out of every future call. */
export function wantsOptOut(text) {
  const norm = normalize(text);
  if (OPT_OUT.some((re) => re.test(norm))) return true;
  return NO_JOB.some((re) => re.test(norm)) && !ROLE_WORDS.some((r) => hasPhrase(norm, r.words)) && !hasPhrase(norm, OTHER_JOB_STRONG) && !hasPhrase(norm, OTHER_JOB_WEAK);
}

const NAME_FILLERS = new Set(['mera', 'naam', 'nam', 'hai', 'he', 'maza', 'majha', 'maj', 'nav', 'naav', 'aahe', 'ahe', 'my', 'name', 'is', 'i', 'am', 'im', 'this', 'ji', 'sir', 'madam', 'main', 'mai', 'me', 'mi', 'hoon', 'hu', 'bol', 'raha', 'rahi', 'boltoy', 'boltey', 'speaking',
  'मेरा', 'नाम', 'है', 'हैं', 'माझं', 'माझे', 'माझा', 'नाव', 'आहे', 'मैं', 'मी', 'हूँ', 'हूं', 'जी', 'बोल', 'रहा', 'रही', 'बोलतोय', 'बोलतेय', 'मेरे', 'को', 'कहते', 'म्हणतात', 'मला']);
// Words people say before (or instead of) their name: never a name.
const NOT_A_NAME = new Set(['ok', 'okay', 'okk', 'ओके', 'ओक', 'हाँ', 'हां', 'हा', 'haan', 'han', 'ha', 'yes', 'no', 'नहीं', 'नही', 'nahi', 'ठीक', 'theek', 'thik',
  'अच्छा', 'accha', 'achha', 'acha', 'hello', 'हेलो', 'हैलो', 'हॅलो', 'hi', 'हाय', 'sorry', 'सॉरी', 'बोलो', 'bolo', 'बोलिए', 'हांजी', 'हाँजी', 'haanji', 'hanji',
  'हो', 'होय', 'नाही', 'बरं', 'बर', 'चालेल', 'हम्म', 'hmm', 'umm', 'अं', 'वो', 'woh', 'तो', 'to', 'और', 'aur', 'आणि', 'well',
  // Number words ("One" heard on the line) are never a name.
  'one', 'two', 'three', 'four', 'five', 'वन', 'टू', 'थ्री', 'एक', 'दो', 'तीन', 'चार', 'पांच', 'पाँच', 'ek', 'teen', 'char', 'paanch', 'दोन', 'zero', 'शून्य']);
/** A caller's name from "mera naam Santosh Pawar hai" (up to 3 words), or null. */
export function extractName(text) {
  const words = String(text || '').normalize('NFC').replace(/[।॥.,!?;:"“”'‘’()]/g, ' ').split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !NAME_FILLERS.has(w.toLowerCase()) && !NOT_A_NAME.has(normalize(w)) && !/\d/.test(w)).slice(0, 3);
  if (!kept.length || kept.join('').length < 2) return null;
  // "Okay", "हाँ जी", "kya?": not a name.
  if (words.some((w) => QUESTION_WORDS.has(normalize(w)))) return null;
  return kept.map((w) => (/^[a-z]/i.test(w) ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w)).join(' ');
}

// ------------------------------------------------------------------ where they heard about the number
// Analytics only: never decides anything. Any answer is accepted; unknown words are "other".
const HEARD = [
  ['whatsapp', ['whatsapp', 'whats app', 'व्हाट्सएप', 'व्हाट्सऐप', 'वॉट्सअप', 'व्हॉट्सॲप', 'व्हाट्सअप', 'वॉट्सॲप', 'ग्रुप', 'group']],
  ['facebook', ['facebook', 'फेसबुक', 'instagram', 'इंस्टाग्राम', 'youtube', 'यूट्यूब']],
  ['poster', ['poster', 'पोस्टर', 'banner', 'बैनर', 'बॅनर', 'पर्चा', 'पत्रक', 'notice', 'नोटिस', 'board', 'बोर्ड', 'wall', 'दीवार', 'भिंत']],
  ['friend', ['friend', 'दोस्त', 'मित्र', 'मित्राने', 'मित्रा', 'भाई', 'भाऊ', 'relative', 'रिश्तेदार', 'नातेवाईक', 'neighbour', 'पड़ोसी', 'शेजारी', 'someone told', 'किसी ने बताया', 'कोणीतरी सांगितलं', 'बताया', 'सांगितलं', 'सांगितले']],
  ['portal', ['apna', 'अपना ऐप', 'job hai', 'जॉब है', 'naukri', 'नौकरी डॉट', 'indeed', 'workindia', 'quikr', 'olx', 'app', 'ऐप', 'ॲप', 'website', 'वेबसाइट']],
  ['newspaper', ['newspaper', 'paper', 'अखबार', 'पेपर', 'वर्तमानपत्र', 'पेपरात']],
  ['agency', ['office', 'ऑफिस', 'agency', 'एजेंसी', 'एजन्सी', 'supervisor', 'सुपरवाइज़र', 'सुपरवायझर']],
];
export const HEARD_KEYS = HEARD.map(([k]) => k);
export function extractHeard(text = '') {
  const t = ` ${normalize(text)} `;
  for (const [key, words] of HEARD) if (words.some((w) => t.includes(normalize(w)))) return key;
  return 'other';
}

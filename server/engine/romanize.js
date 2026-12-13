// A caller's name in Latin letters, letter by letter (ऋषि -> Rishi, संतोष पवार -> Santosh Pawar).
// A name is a fact: it is never translated (a translator turns ऋषि into "Sage"). No network.

const VOWELS = { अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ॲ: 'a' };
const SIGNS = { 'ा': 'a', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e' };
const CONSONANTS = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', ळ: 'l', व: 'v',
  श: 'sh', ष: 'sh', स: 's', ह: 'h', ज्ञ: 'dny', क़: 'q', ख़: 'kh', ग़: 'g', ज़: 'z', ड़: 'd', ढ़: 'rh', फ़: 'f', य़: 'y',
};
const VIRAMA = '्';
const NUKTA = '़';

function word(w) {
  // Common name spellings: ज्ञ is "dny" (Dnyaneshwar), सिंह is Singh.
  const chars = [...w.normalize('NFC').replace(/ज्ञ/g, '\u0001').replace(/िंह$/, 'िं\u0002')];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    let ch = chars[i];
    if (chars[i + 1] === NUKTA) { ch += NUKTA; i++; }
    if (ch === '\u0002') { out += 'gh'; continue; }
    if (ch === '\u0001') ch = 'ज्ञ';
    if (CONSONANTS[ch] !== undefined) {
      out += CONSONANTS[ch];
      const next = chars[i + 1];
      if (next === VIRAMA) { i++; continue; }
      if (SIGNS[next] !== undefined) { out += SIGNS[next]; i++; continue; }
      // The inherent "a", dropped at the end of a word (रमेश -> Ramesh, not Ramesha).
      const last = i === chars.length - 1 || ['ं', 'ँ', 'ः'].includes(next) && i + 1 === chars.length - 1;
      if (!last || ['ं', 'ँ'].includes(next)) out += 'a';
    } else if (VOWELS[ch] !== undefined) out += VOWELS[ch];
    else if (SIGNS[ch] !== undefined) out += SIGNS[ch];
    else if (ch === 'ं' || ch === 'ँ') out += ['प', 'फ', 'ब', 'भ', 'म'].includes(chars[i + 1]) ? 'm' : 'n';
    else if (ch === 'ः') out += 'h';
    else if (/[a-z0-9]/i.test(ch)) out += ch;
  }
  return out;
}

/** "ऋषि" -> "Rishi". Latin input is only tidied. Returns '' for nothing usable. */
export function romanizeName(name) {
  return String(name || '').trim().split(/\s+/).filter(Boolean)
    .map((w) => word(w))
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

// The consonant outline of a Latin name, for comparing spellings (Pawar ~ Pavar, Meena ~ Mina).
const outline = (s) => String(s || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j')
  .replace(/q/g, 'k').replace(/h/g, '').replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1').replace(/\s+/g, ' ').trim();

/**
 * The name in Latin letters for the agency. An English copy of the caller's words (from the browser
 * or a translator) is used only when it spells the same name (संतोष पवार -> "Santosh Pawar");
 * a translation ("Sage" for ऋषि) is never used: the name is then spelled letter by letter.
 */
export function latinName(local, english) {
  const own = romanizeName(local);
  if (english && /^[ -~]+$/.test(english)) {
    const cand = String(english).trim().split(/\s+/).slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    if (outline(cand) && outline(cand) === outline(own)) return cand;
  }
  return own || local;
}

// The confirm call: a short outbound call to a worker the agency (or shop) selected from a job's
// applications. Kaamyab asks three things and the engine decides the outcome:
//
//   applied    "You applied for the <role> job in <area> with <agency>. Is that right?"
//   available  "Do you still want this job, and are you free to start?"
//   join       "When can you start?"              (only when available)
//   later      "Shall we call you about other jobs?" (only when not available)
//
// Outcomes (decided here, never by a model):
//   confirmed       applied yes, available yes (with the day they can start, if they said one)
//   not_available   applied yes, available no; `later` says whether to keep calling them
//   not_applied     says they never applied (wrong number or someone else applied for them)
//   human           asked to talk to a person
//   unclear         could not get a clear answer (two tries, then silence or the line dropped)
//
// Pure: createConfirm(), start() and respond() only read their arguments.

import { extractJoinDate, extractYesNo, wantsHuman, wantsRepeat } from './extract.js';

const L = {
  greet: {
    hi: 'नमस्ते {name} जी, मैं रिया, {agency} की तरफ़ से कामयाब से बोल रही हूँ। यह कॉल रिकॉर्ड हो रही है। कामयाब आपसे कभी पैसे नहीं माँगता, एक रुपया भी नहीं।',
    mr: 'नमस्कार {name}, मी रिया, {agency} साठी कामयाबकडून बोलतेय. हा कॉल रेकॉर्ड होतोय. कामयाब तुमच्याकडून कधीही एक रुपयाही मागत नाही.',
    en: 'Hello {name}, I am Riya, calling from Kaamyab for {agency}. This call is recorded. Kaamyab never asks you for money, not a single rupee.',
  },
  applied: {
    hi: 'आपने {area} में {role} की नौकरी के लिए अप्लाई किया था, सही है? हाँ या नहीं बोलिए।',
    mr: 'तुम्ही {area} मधील {role} नोकरीसाठी अर्ज केला होता, बरोबर? हो किंवा नाही सांगा.',
    en: 'You applied for the {role} job in {area}. Is that right? Please say yes or no.',
  },
  applied_simpler: {
    hi: 'क्या आपने {role} की नौकरी के लिए कॉल किया था? हाँ या नहीं।',
    mr: 'तुम्ही {role} नोकरीसाठी कॉल केला होता का? हो की नाही.',
    en: 'Did you call about the {role} job? Yes or no.',
  },
  available: {
    hi: 'क्या आपको यह नौकरी अभी भी चाहिए, और क्या आप काम शुरू करने के लिए खाली हैं?',
    mr: 'तुम्हाला ही नोकरी अजूनही हवी आहे का, आणि तुम्ही काम सुरू करायला मोकळे आहात का?',
    en: 'Do you still want this job, and are you free to start work?',
  },
  available_simpler: {
    hi: 'क्या आप अभी भी यह काम करना चाहते हैं? हाँ या नहीं।',
    mr: 'तुम्हाला अजूनही हे काम करायचं आहे का? हो की नाही.',
    en: 'Do you still want to do this work? Yes or no.',
  },
  join: {
    hi: 'बढ़िया। आप किस दिन से काम शुरू कर सकते हैं?',
    mr: 'छान. तुम्ही कोणत्या दिवसापासून काम सुरू करू शकता?',
    en: 'Good. From which day can you start work?',
  },
  join_simpler: {
    hi: 'जैसे आज, कल, या सोमवार। कब से आ सकते हैं?',
    mr: 'जसं आज, उद्या, किंवा सोमवार. कधीपासून येऊ शकता?',
    en: 'For example today, tomorrow or Monday. When can you come?',
  },
  later: {
    hi: 'ठीक है। क्या हम आपको दूसरी नौकरियों के लिए बाद में कॉल कर सकते हैं?',
    mr: 'ठीक आहे. आम्ही तुम्हाला दुसऱ्या नोकऱ्यांसाठी नंतर कॉल करू शकतो का?',
    en: 'Okay. Can we call you later about other jobs?',
  },
  later_simpler: {
    hi: 'दूसरी नौकरी के लिए कॉल करें? हाँ या नहीं।',
    mr: 'दुसऱ्या नोकरीसाठी कॉल करू का? हो की नाही.',
    en: 'Shall we call you about other jobs? Yes or no.',
  },
  again: {
    hi: 'माफ़ कीजिए, ठीक से सुनाई नहीं दिया।',
    mr: 'माफ करा, नीट ऐकू आलं नाही.',
    en: 'Sorry, I did not catch that.',
  },
  end_confirmed: {
    hi: 'धन्यवाद। मैंने {agency} को बता दिया है कि आप तैयार हैं। वे जल्द ही आपको कॉल करेंगे।',
    mr: 'धन्यवाद. मी {agency} ला सांगितलं आहे की तुम्ही तयार आहात. ते लवकरच तुम्हाला कॉल करतील.',
    en: 'Thank you. I have told {agency} that you are ready. They will call you soon.',
  },
  end_later_yes: {
    hi: 'ठीक है, कोई नई नौकरी होगी तो हम कॉल करेंगे। धन्यवाद।',
    mr: 'ठीक आहे, नवीन नोकरी असेल तर आम्ही कॉल करू. धन्यवाद.',
    en: 'Okay, we will call you when there is a new job. Thank you.',
  },
  end_later_no: {
    hi: 'ठीक है, हम आपको और कॉल नहीं करेंगे। धन्यवाद।',
    mr: 'ठीक आहे, आम्ही तुम्हाला आणखी कॉल करणार नाही. धन्यवाद.',
    en: 'Okay, we will not call you again. Thank you.',
  },
  end_not_applied: {
    hi: 'माफ़ कीजिए, शायद गलत नंबर लग गया। परेशानी के लिए माफ़ी। धन्यवाद।',
    mr: 'माफ करा, कदाचित चुकीचा नंबर लागला. त्रासाबद्दल माफी. धन्यवाद.',
    en: 'Sorry, this may be the wrong number. Sorry for the trouble. Thank you.',
  },
  end_human: {
    hi: 'ठीक है, {agency} की टीम से कोई आपको जल्द कॉल करेगा। धन्यवाद।',
    mr: 'ठीक आहे, {agency} च्या टीममधून कोणीतरी तुम्हाला लवकरच कॉल करेल. धन्यवाद.',
    en: 'Okay, someone from the {agency} team will call you soon. Thank you.',
  },
  end_unclear: {
    hi: 'लगता है अभी बात नहीं हो पा रही। हम बाद में फिर कॉल करेंगे। धन्यवाद।',
    mr: 'आत्ता बोलणं होत नाहीये असं दिसतंय. आम्ही नंतर पुन्हा कॉल करू. धन्यवाद.',
    en: 'It seems we cannot talk right now. We will call you again later. Thank you.',
  },
};

const DONT_KNOW = /(pata|patta|maloom|malum|maahit|mahit|माहीत|माहिती|पता|मालूम|don'?t know|not sure|sure nahi)/;
const fill = (tpl, vars) => tpl.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const line = (s, key) => ({ key, text: fill(L[key][s.lang] || L[key].en, s.vars), text_en: fill(L[key].en, s.varsEn || s.vars) });

/**
 * @param o { lang: 'hi'|'mr'|'en', name, agency, role, area, roleEn?, areaEn? }
 */
export function createConfirm(o) {
  const lang = ['hi', 'mr', 'en'].includes(o.lang) ? o.lang : 'hi';
  return {
    kind: 'confirm', lang, step: 'applied', tries: 0, done: false, outcome: null,
    vars: { name: o.name || '', agency: o.agency || 'Kaamyab', role: o.role || '', area: o.area || '' },
    varsEn: { name: o.name || '', agency: o.agency || 'Kaamyab', role: o.roleEn || o.role || '', area: o.areaEn || o.area || '' },
    answers: {},
  };
}

/** The greeting and the first question. */
export function start(state) {
  return { state, messages: [line(state, 'greet'), line(state, 'applied')] };
}

const ask = (s, step) => line(s, step);
const finish = (s, outcome, endKey, messages) => ({ state: { ...s, step: 'end', done: true, outcome }, messages: [...messages, line(s, endKey)] });

/** One retry in simpler words; on the second miss the call ends as unclear. */
function retry(s, messages = []) {
  if (s.tries >= 1) return finish(s, 'unclear', 'end_unclear', messages);
  const next = { ...s, tries: s.tries + 1 };
  return { state: next, messages: [...messages, line(next, 'again'), ask(next, `${s.step}_simpler`)] };
}

/**
 * @param input { text, confidence } | { silence: true } | { action: 'human' }
 */
export function respond(state, input = {}) {
  let s = { ...state, answers: { ...state.answers } };
  if (s.done) return { state: s, messages: [] };
  const text = String(input.text || '').trim();

  if (input.action === 'human' || (text && wantsHuman(text))) {
    s.answers.human = true;
    return finish(s, 'human', 'end_human', []);
  }
  if (input.silence || !text) return retry(s);
  if (wantsRepeat(text)) return { state: s, messages: [ask(s, s.tries ? `${s.step}_simpler` : s.step)] };

  const low = Number(input.confidence ?? 1) < 0.5;

  if (s.step === 'applied' || s.step === 'available' || s.step === 'later') {
    const yn = extractYesNo(text);
    if (yn.value === null || low) return retry(s);
    s.answers[s.step] = { value: yn.value, text };
    s.tries = 0;
    if (s.step === 'applied') {
      if (!yn.value) return finish(s, 'not_applied', 'end_not_applied', []);
      s.step = 'available';
      return { state: s, messages: [ask(s, 'available')] };
    }
    if (s.step === 'available') {
      s.step = yn.value ? 'join' : 'later';
      return { state: s, messages: [ask(s, s.step)] };
    }
    // later: not available for this job; keep calling them about other jobs or not.
    return finish(s, 'not_available', yn.value ? 'end_later_yes' : 'end_later_no', []);
  }

  if (s.step === 'join') {
    const j = extractJoinDate(text);
    if (j.value) {
      s.answers.join = { value: j.value, text };
      return finish(s, 'confirmed', 'end_confirmed', []);
    }
    // A plain "yes" (they are free) without a day still confirms them; the day stays unknown.
    // "I don't know" (pata nahi, माहीत नाही) is not a "no": it counts as no day given.
    const yn = DONT_KNOW.test(text.toLowerCase()) ? { value: null } : extractYesNo(text);
    if (yn.value === true || s.tries >= 1) {
      s.answers.join = { value: null, text };
      return finish(s, 'confirmed', 'end_confirmed', []);
    }
    if (yn.value === false) {
      // "No" to "when can you start" means they are not free after all.
      s.answers.available = { value: false, text };
      s.step = 'later';
      s.tries = 0;
      return { state: s, messages: [ask(s, 'later')] };
    }
    return retry(s);
  }
  return { state: s, messages: [] };
}

/** What the result means for the records, in plain words for the agency screen. */
export function resultOf(state) {
  const a = state.answers || {};
  return {
    outcome: state.outcome,
    applied: a.applied?.value ?? null,
    available: a.available?.value ?? null,
    join: a.join?.value ?? null,
    keepCalling: state.outcome === 'not_available' ? a.later?.value ?? null : null,
  };
}

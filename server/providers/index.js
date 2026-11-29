// Provider adapters. Every external service sits behind this file so it can be swapped,
// and every one is optional: with no keys the app runs in "Demo mode" using the browser's
// own speech recognition and synthesis, and rule-based summaries.
//
// Keys are read from the environment only, never logged and never sent to the browser.

import * as sarvam from './sarvam.js';
import * as llm from './llm.js';

export function status() {
  const sarvamOn = sarvam.configured();
  const llmProvider = llm.provider();
  return {
    mode: sarvamOn ? 'live' : 'demo',
    services: {
      sarvam: { configured: sarvamOn, label: sarvamOn ? 'Live voice (Sarvam)' : 'key not set', uses: 'Speech-to-text, English gloss and voice replies in Hindi, Marathi and English' },
      llm: { configured: !!llmProvider, provider: llmProvider, label: llmProvider ? `Summaries by ${llmProvider}` : 'key not set', uses: 'Optional: nicer scorecard summaries. Rules are used otherwise.' },
      browserSpeech: { configured: true, label: 'Browser speech (Chrome)', uses: 'Demo mode listening and speaking' },
    },
    languages: ['hi', 'mr', 'en'],
  };
}

export const speechToText = sarvam.speechToText;
export const textToSpeech = sarvam.textToSpeech;
export const translateToEnglish = sarvam.translateToEnglish;
export const translateText = sarvam.translateText;
export const sarvamConfigured = sarvam.configured;
export const writeSummary = llm.writeSummary;
export const llmConfigured = () => !!llm.provider();

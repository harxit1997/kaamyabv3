// Provider adapters. Every external service sits behind this file so it can be swapped,
// and every one is optional: with no keys the app runs in "Demo mode" using the browser's
// own speech recognition and synthesis, and rule-based summaries.
//
// Keys are read from the environment only, never logged and never sent to the browser.

import * as sarvam from './sarvam.js';
import * as llm from './llm.js';
import * as agent from './sarvam-agent.js';
import * as phone from './sarvam-phone.js';
import * as sarvamChat from './sarvamChat.js';

export function status() {
  const sarvamOn = sarvam.configured();
  const chatOn = sarvamChat.configured();
  const llmProvider = llm.provider();
  return {
    mode: sarvamOn ? 'live' : 'demo',
    realtime: sarvamOn && process.env.SARVAM_REALTIME !== 'off',
    phone: phone.configured(),
    services: {
      sarvam: { configured: sarvamOn, label: sarvamOn ? 'Live voice (Sarvam)' : 'key not set', uses: 'Speech-to-text, English gloss and voice replies in Hindi, Marathi and English' },
      agent: { configured: agent.configured(), model: agent.MODEL, label: agent.configured() ? `AI agent (${agent.MODEL})` : 'key not set', uses: 'Understands free-form answers and answers candidate questions from the job facts' },
      sarvamChat: { configured: chatOn, label: chatOn ? 'Conversational assist (Sarvam chat)' : sarvamOn ? 'off (set SARVAM_CHAT=on)' : 'key not set', uses: 'Optional: reads every answer first, adds a short checked acknowledgement, steers off-topic talk back. The rules still decide.' },
      realtime: { configured: sarvamOn, label: sarvamOn ? 'Realtime voice (Saaras streaming + Bulbul streaming)' : 'key not set', uses: 'Streaming speech-to-text with end-of-speech detection, streaming voice, interruptions' },
      phone: { configured: phone.configured(), label: phone.configured() ? 'Phone calls (Sarvam Voice Agents)' : 'not set up', missing: phone.configured() ? [] : phone.missing(), uses: "Rings the worker's real phone; results come back by webhook" },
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
export const streamSpeech = sarvam.streamSpeechCached;
export const openRealtimeStt = sarvam.openRealtimeStt;
export const interpret = sarvamChat.interpret;
export const chatConfigured = sarvamChat.configured;
export const writeSummary = llm.writeSummary;
export const llmConfigured = () => !!llm.provider();
export const agentConfigured = agent.configured;
/** The agent passed to the interview service, or null when no Sarvam key is set. */
export const callAgent = () => (agent.configured() ? { interpret: agent.interpret, answerQuestion: agent.answerQuestion } : null);
export const phoneConfigured = phone.configured;
export const placePhoneCall = phone.placeCall;
export const verifyPhoneWebhook = phone.verifyWebhookToken;

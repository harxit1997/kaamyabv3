// Provider adapters. Every external service sits behind this file so it can be swapped,
// and every one is optional: with no keys the app runs in "Demo mode" using the browser's
// own speech recognition and synthesis, and rule-based summaries.
//
// Keys are read from the environment only, never logged and never sent to the browser.

import * as sarvam from './sarvam.js';
import * as llm from './llm.js';
import * as agent from './sarvam-agent.js';
import * as phone from './sarvam-phone.js';
import * as converse from './sarvam-converse.js';
import { creditsAvailable, limitsConfig } from '../limits.js';

/** Sarvam can be used right now: a key is set and the credit is not used up. */
export const liveAvailable = () => sarvam.configured() && creditsAvailable();

export function status() {
  const sarvamOn = liveAvailable();
  const convMode = converse.mode();
  const llmProvider = llm.provider();
  return {
    mode: sarvamOn ? 'live' : 'demo',
    limits: { ...limitsConfig(), creditPaused: sarvam.configured() && !creditsAvailable() },
    conversation: convMode,
    realtime: sarvamOn && process.env.SARVAM_REALTIME !== 'off',
    phone: phone.configured(),
    services: {
      sarvam: { configured: sarvamOn, label: sarvamOn ? 'Live voice (Sarvam)' : 'key not set', uses: 'Speech-to-text, English gloss and voice replies in Hindi, Marathi and English' },
      agent: { configured: agent.configured() && convMode === 'rules', model: agent.MODEL, label: !agent.configured() ? 'key not set' : convMode === 'rules' ? `AI agent (${agent.MODEL})` : 'not used (LLM conversation is on)', uses: 'Rules mode: understands free-form answers the rules missed and answers candidate questions from the job facts' },
      conversation: { configured: convMode === 'llm', mode: convMode, model: converse.MODEL, label: convMode === 'llm' ? `LLM conversation (${converse.MODEL})` : sarvamOn ? 'rules (CONVERSATION_MODE=rules)' : 'rules (no key)', uses: 'One chat call per turn: understands answers in context, answers job questions, keeps the conversation natural. The engine decides every outcome.' },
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
export const transliterate = sarvam.transliterate;
export const sarvamConfigured = sarvam.configured;
export const streamSpeech = sarvam.streamSpeechCached;
export const openRealtimeStt = sarvam.openRealtimeStt;
export const conversationMode = converse.mode;
export const converseTurn = converse.converse;
export const understandTurn = converse.understand;
/** The speaking call (engine decides, the model words the line), or null when it is off. */
export const speakTurn = () => (converse.speakOn() ? converse.speak : null);
export const writeSummary = llm.writeSummary;
export const llmConfigured = () => !!llm.provider();
export const agentConfigured = agent.configured;
/** The agent passed to the interview service in rules mode, or null when no Sarvam key is set. */
export const callAgent = () => (agent.configured() ? { interpret: agent.interpret, answerQuestion: agent.answerQuestion } : null);
export const phoneConfigured = phone.configured;
export const placePhoneCall = phone.placeCall;
export const verifyPhoneWebhook = phone.verifyWebhookToken;

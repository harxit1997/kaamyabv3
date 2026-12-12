// All agency-screen translations, merged. Each file covers some screens:
// { 'English text exactly as passed to t()': { hi: '...', mr: '...' } }.
// Keep {placeholders} the same in every language.
//
// Shared words (use these so every screen says the same thing):
//   job नौकरी / नोकरी · jobs नौकरियाँ / नोकऱ्या · candidate उम्मीदवार / उमेदवार
//   caller कॉल करने वाला / कॉल करणारा · shortlisted शॉर्टलिस्ट / शॉर्टलिस्ट
//   needs review जाँच बाकी / तपासणी बाकी · call back फिर से कॉल / पुन्हा कॉल
//   not fit फिट नहीं / फिट नाही · joined जॉइन किया / जॉइन केले
//   interview इंटरव्यू / मुलाखत · hiring line भर्ती लाइन / भरती लाइन
//   must-have ज़रूरी शर्त / आवश्यक अट · fit फिट · intent इरादा / इच्छा
//   openings जगहें / जागा · pay वेतन / पगार · shift शिफ्ट · pack पैक / पॅक
//   close job नौकरी बंद करें / नोकरी बंद करा · reopen job नौकरी फिर खोलें / नोकरी पुन्हा उघडा
//   Kaamyab, WhatsApp, ₹ and all numbers stay as they are.
import common from './common.js';
import today from './today.js';
import jobs from './jobs.js';
import candidate from './candidate.js';
import newjob from './newjob.js';
import leads from './leads.js';
import shop from './shop.js';
import confirm from './confirm.js';
import live from './live.js';

export default { ...common, ...today, ...jobs, ...candidate, ...newjob, ...leads, ...shop, ...confirm, ...live };
export const FILES = { common, today, jobs, candidate, newjob, leads, shop, confirm, live };

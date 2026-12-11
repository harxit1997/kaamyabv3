// v3 demo data (labelled "Demo data" in the UI). QuickStaff Services runs one hiring line for all its
// jobs; jobs 214-217 are the ones on the screens. A second agency, SecurServe, exists so that the
// Kaamyab network has workers who first called someone else (network leads).
//
// Line calls are scripts of spoken answers played through the real engine, like seed-data.js.

const ALL = ['hi', 'mr', 'en'];
/** A date n days from today in Pune, as YYYY-MM-DD. */
const isoIn = (n) => new Date(Date.now() + 5.5 * 3600000 + n * 86400000).toISOString().slice(0, 10);
const MUST = { distance: true, shift: true, aadhaar: true, age: true };

export const AGENCIES = [
  { id: 'quickstaff', slug: 'quickstaff', name: 'QuickStaff', city: 'Pune', hiring_number: '020 4870 1122', recruiter: 'Priya S.', mobile: '98230 55412', data: { roles: ['security_guard', 'housekeeping', 'warehouse'], languages: ['mr', 'hi', 'en'], lead_pack: { size: 200, price: 1000 }, network_fee: 1500, referral_bonus: 500 } },
  { id: 'securserve', slug: 'securserve', name: 'SecurServe Facility', city: 'Pune', hiring_number: '020 4870 3344', recruiter: 'Anil D.', mobile: '98220 11873', data: { roles: ['security_guard', 'housekeeping'], languages: ['mr', 'hi'] } },
];

export const V3_JOBS = [
  { id: 'job-214', number: '214', agency_id: 'quickstaff', role_key: 'security_guard', area_key: 'wakad', client: 'Green Acres Society', address: 'Green Acres Society, Wakad', interview_at: 'QuickStaff office, Wakad', shift_type: 'night', shift_start: '20:00', shift_end: '08:00', pay: 16500, pay_note: 'in hand', days_month: 26, openings: 10, max_km: 12, age_min: 21, age_max: 45, slots: ['mon 11:00', 'tue 11:00', 'wed 15:00'], question_ids: ['guard_stranger', 'guard_experience'], languages: ALL, must_haves: MUST, work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], perks: ['uniform'], referral_bonus: 500, listing: 'Security Guard required for residential society in Wakad. Salary 16500 per month. 12 hrs night duty, 26 days. Age 21-45. Candidates near Wakad / Hinjewadi preferred. Call HR.' },
  { id: 'job-215', number: '215', agency_id: 'quickstaff', role_key: 'housekeeping', area_key: 'hinjewadi', client: 'Phase 1 IT park', address: 'Tech park, Phase 1, Hinjewadi', interview_at: 'QuickStaff office, Wakad', shift_type: 'day', shift_start: '08:00', shift_end: '17:00', pay: 13000, pf: true, days_month: 26, openings: 12, max_km: 10, age_min: 18, age_max: 50, slots: ['mon 10:00', 'tue 15:00'], question_ids: ['hk_spill', 'hk_experience'], languages: ALL, must_haves: MUST, work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], perks: ['meals', 'uniform', 'transport'], referral_bonus: 500 },
  { id: 'job-216', number: '216', agency_id: 'quickstaff', role_key: 'picker', area_key: 'chakan', client: 'Chakan MIDC warehouse', address: 'Warehouse 7, Chakan MIDC Phase 2', interview_at: 'QuickStaff office, Wakad', shift_type: 'day', shift_start: '09:00', shift_end: '18:00', pay: 15000, pf: true, days_month: 26, openings: 15, max_km: 15, age_min: 18, age_max: 40, slots: ['tue 11:00', 'thu 11:00'], question_ids: ['picker_missing', 'store_experience'], languages: ALL, must_haves: MUST, work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], perks: ['meals', 'transport'], referral_bonus: 500 },
  { id: 'job-217', number: '217', agency_id: 'quickstaff', role_key: 'security_supervisor', area_key: 'baner', client: 'Baner office tower', address: 'Office tower, Baner Road', interview_at: 'QuickStaff office, Wakad', shift_type: 'day', shift_start: '09:00', shift_end: '21:00', pay: 22000, pf: true, days_month: 26, openings: 2, max_km: 12, age_min: 25, age_max: 50, slots: ['wed 11:00', 'fri 11:00'], question_ids: ['sup_absent', 'sup_experience'], languages: ALL, must_haves: MUST, work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], perks: ['uniform'], referral_bonus: 500 },
  // Short-term: waiters for a wedding at a Baner hotel, two evenings, starting in 4 days.
  { id: 'job-219', number: '219', agency_id: 'quickstaff', role_key: 'waiter', area_key: 'baner', client: 'Hotel Sayaji banquet', address: 'Banquet hall, Baner Road', interview_at: 'QuickStaff office, Wakad', site_type: 'shop', duration: 'event', start_date: isoIn(4), end_date: isoIn(5), shift_type: 'day', shift_start: '17:00', shift_end: '23:30', pay: 800, pay_unit: 'day', pf: false, food: true, days_month: 2, openings: 12, max_km: 15, age_min: 18, age_max: 40, slots: ['mon 11:00', 'wed 11:00'], question_ids: ['waiter_experience'], languages: ALL, must_haves: { distance: true, dates: true, shift: true, aadhaar: 'preferred', age: true }, work_days: [] },
  { id: 'job-ss-101', number: '101', agency_id: 'securserve', role_key: 'security_guard', area_key: 'hinjewadi', client: 'Blue Ridge township', address: 'Blue Ridge, Hinjewadi Phase 1', interview_at: 'SecurServe office, Aundh', shift_type: 'night', shift_start: '20:00', shift_end: '08:00', pay: 16000, pf: true, days_month: 26, openings: 6, max_km: 12, age_min: 21, age_max: 50, slots: ['mon 11:00', 'thu 11:00'], question_ids: ['guard_stranger', 'guard_experience'], languages: ALL, must_haves: MUST, work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], perks: ['uniform'] },
];

// Line calls to QuickStaff's number, played through the engine. [text, english gloss].
const yes = { hi: ['हाँ जी।', 'Yes.'], mr: ['हो.', 'Yes.'], en: ['Yes.', 'Yes.'] };
export const LINE_CALLS = [
  {
    phone: '9850011201', lang: 'mr', channel: 'referral', referrer: '9850011290', hoursAgo: 14,
    script: [['मराठी', 'Marathi'], ['संतोष पवार', 'Santosh Pawar'], ['पिंपरी, वाकड जवळ', 'Pimpri, near Wakad'], ['सिक्युरिटी', 'Security'], ['एक', 'One'],
      ['हो, आधी रात्रपाळी केली आहे', 'Yes, I have done nights before'], ['हो आहे, घेऊन येईन', 'Yes, I have it and will bring it'], ['चौतीस', 'Thirty-four'], ['हो बरोबर', 'Yes, correct'],
      ['त्याला थांबवून सुपरवायझरला फोन करेन आणि रजिस्टरमध्ये नोंद करेन', 'I would stop him, call the supervisor and note it in the register'], ['दोन वर्षं पिंपरीत हाउसिंग सोसायटीत', 'Two years at a housing society in Pimpri'],
      ['सोळा हजार', 'Sixteen thousand'], ['सोमवारपासून', 'From Monday'], ['नाही, फक्त सिक्युरिटी', 'No, only security'], ['PF कापतात का?', 'Is PF deducted?'], ['नाही, एवढंच', "No, that's all"], yes.mr, yes.mr, ['हो, सोमवार चालेल', 'Yes, Monday works']],
  },
  {
    phone: '9850011202', lang: 'hi', channel: 'whatsapp_link', hoursAgo: 16,
    script: [['हिंदी', 'Hindi'], ['रवि कुमार', 'Ravi Kumar'], ['थेरगांव', 'Thergaon'], ['सिक्योरिटी गार्ड', 'Security guard'], ['पहला', 'The first'],
      ['हाँ, रात की ड्यूटी चलेगी', 'Yes, night duty is fine'], ['हाँ है', 'Yes, I have it'], ['अट्ठाईस साल', 'Twenty-eight'], ['हाँ सही है', "Yes, that's right"],
      ['उसे रोकूँगा, पास माँगूँगा, और सुपरवाइज़र को बताऊँगा', "I'd stop him, ask for the pass and tell the supervisor"], ['तीन साल मॉल में गार्ड था', 'Three years as a guard at a mall'],
      ['सोलह हज़ार पाँच सौ', 'Sixteen thousand five hundred'], ['कल से', 'From tomorrow'], ['हाँ, हाउसकीपिंग भी चलेगा', 'Yes, housekeeping too'], ['वर्दी मिलेगी?', 'Will I get a uniform?'], ['नहीं बस', "No, that's it"], yes.hi, yes.hi, ['मंगलवार', 'Tuesday']],
  },
  {
    phone: '9850011203', lang: 'hi', channel: 'missed_call', hoursAgo: 20,
    script: [['दो', 'Two'], ['अमित यादव', 'Amit Yadav'], ['ताथवडे', 'Tathawade'], ['गार्ड का काम', 'Guard work'], ['214', '214'],
      ['हाँ', 'Yes'], ['हाँ आधार है', 'Yes, I have Aadhaar'], ['बत्तीस', 'Thirty-two'], ['हाँ', 'Yes'],
      ['गेट बंद रखूँगा और ऑफिस को फ़ोन करूँगा', "I'd keep the gate shut and call the office"], ['एक साल फैक्ट्री गेट पर', 'One year at a factory gate'],
      ['अठारह हज़ार', 'Eighteen thousand'], ['अगले हफ्ते', 'Next week'], ['नहीं', 'No'], ['नहीं', 'No'], yes.hi, yes.hi, ['सोमवार', 'Monday']],
  },
  {
    phone: '9850011204', lang: 'mr', channel: 'inbound_call', hoursAgo: 0.2,
    script: [['मराठी', 'Marathi'], ['सुनीता कांबळे', 'Sunita Kamble'], ['हिंजवडी', 'Hinjewadi'], ['हाउसकीपिंग', 'Housekeeping'], ['मला माणसाशी बोलायचं आहे', 'I want to talk to a person']],
  },
  {
    phone: '9850011205', lang: 'hi', channel: 'inbound_call', hoursAgo: 0.7,
    script: [['हिंदी', 'Hindi'], ['इमरान शेख', 'Imran Shaikh'], ['चाकण', 'Chakan'], ['वेयरहाउस', 'Warehouse'], ['पहला वाला', 'The first one'],
      ['हाँ', 'Yes'], ['हाँ है', 'Yes'], ['छब्बीस', 'Twenty-six'], ['हाँ', 'Yes'],
      ['सुपरवाइज़र को बताऊँगा', "I'd tell the supervisor"], ['हाँ', 'Yes'],
      ['पता नहीं, जो भी', "Don't know, whatever"], ['पता नहीं', "Don't know"], ['पता नहीं', "Don't know"], ['पता नहीं', "Don't know"], ['अगले हफ्ते', 'Next week'], ['हाँ चलेगा', 'Yes, fine'], ['नहीं', 'No'], yes.hi, yes.hi, ['मंगलवार', 'Tuesday']],
  },
  {
    phone: '9850011206', lang: 'en', channel: 'portal', hoursAgo: 26,
    script: [['English', 'English'], ['Mohammed Khan', 'Mohammed Khan'], ['Ravet', 'Ravet'], ['security', 'security'], ['one', 'one'],
      ['yes', 'yes'], ['yes I have it', 'yes I have it'], ['29', '29'], ['yes', 'yes'],
      ['I will stop him and call the supervisor', 'I will stop him and call the supervisor'], ['Two years at a bank ATM', 'Two years at a bank ATM'],
      ['16000', '16000'], ['next week', 'next week'], ['no', 'no'], ['no', 'no'], ['yes', 'yes'], ['yes', 'yes'], ['the second one', 'the second one']],
  },
  {
    phone: '9850011207', lang: 'mr', channel: 'inbound_call', hoursAgo: 30,
    script: [['मराठी', 'Marathi'], ['नीलेश गायकवाड', 'Nilesh Gaikwad'], ['वाघोली', 'Wagholi'], ['सिक्युरिटी', 'Security'], ['एक', 'One'],
      ['हो', 'Yes'], ['हो आहे', 'Yes'], ['चाळीस', 'Forty'], ['हो', 'Yes'], ['नाही', 'No'], yes.mr],
  },
];

// Workers who first called SecurServe or QuickStaff in the last weeks: worker profiles only
// (their calls are not replayed). status/placed decide who may appear in soft leads.
const D = 86400000;
export const POOL_WORKERS = [
  { name: 'Sandeep Kale', phone: '9822041736', lang: 'mr', area_key: 'hinjewadi', roles: ['security_guard'], experience_years: 3, age: 31, aadhaar: 1, night_ok: 1, expected_pay: 16000, join_key: 'thisweek', travel_km: 12, consent: 1, status: 'available', intent_pct: 83, intent: 'Wants guard work, can join this week', daysAgo: 2, first: 'securserve', source: 'inbound_call' },
  { name: 'Mangesh Lokhande', phone: '9822041737', lang: 'mr', area_key: 'ravet', roles: ['security_guard'], experience_years: 6, age: 38, aadhaar: 1, night_ok: 1, expected_pay: 17000, join_key: 'nextweek', travel_km: 10, consent: 1, status: 'available', intent_pct: 67, intent: 'Wants guard work, joins next week', daysAgo: 7, first: 'securserve', source: 'referral' },
  { name: 'Prakash Jadhav', phone: '9822041738', lang: 'mr', area_key: 'punawale', roles: ['security_guard'], experience_years: 8, age: 41, aadhaar: 1, night_ok: 1, expected_pay: 17500, join_key: 'nextweek', travel_km: 10, consent: 1, status: 'available', intent_pct: 67, intent: 'Wants guard work', daysAgo: 21, first: 'securserve', source: 'whatsapp_link' },
  { name: 'Arjun Pawar', phone: '9822041739', lang: 'mr', area_key: 'pimplesaudagar', roles: ['security_guard'], experience_years: 4, age: 27, aadhaar: 1, night_ok: null, expected_pay: 15500, join_key: 'today', travel_km: 8, consent: 1, status: 'available', intent_pct: 83, intent: 'Can join today, accepts the pay', daysAgo: 12, first: 'securserve', source: 'inbound_call' },
  { name: 'Faiz Raza', phone: '9822041740', lang: 'hi', area_key: 'thergaon', roles: ['security_guard'], experience_years: 2, age: 24, aadhaar: 1, night_ok: null, expected_pay: 16000, join_key: 'thisweek', travel_km: 10, consent: 1, status: 'available', intent_pct: 67, intent: 'Can join this week', daysAgo: 4, first: 'securserve', source: 'missed_call' },
  { name: 'Nilesh Gawade', phone: '9822041741', lang: 'mr', area_key: 'wakad', roles: ['housekeeping'], experience_years: 1, age: 26, aadhaar: 1, night_ok: 0, expected_pay: 13000, join_key: 'thisweek', travel_km: 6, consent: 1, status: 'available', intent_pct: 83, intent: 'Wants housekeeping, can join this week', daysAgo: 6, first: 'securserve', source: 'inbound_call' },
  { name: 'Vishal More', phone: '9822041742', lang: 'hi', area_key: 'baner', roles: ['security_guard', 'security_supervisor'], experience_years: 9, age: 44, aadhaar: 1, night_ok: 1, expected_pay: 21000, join_key: 'nextweek', travel_km: 12, consent: 1, status: 'available', intent_pct: 67, intent: 'Supervisor experience', daysAgo: 9, first: 'securserve', source: 'portal' },
  { name: 'Kiran Shinde', phone: '9822041743', lang: 'mr', area_key: 'chinchwad', roles: ['picker', 'packer'], experience_years: 2, age: 23, aadhaar: 1, night_ok: null, expected_pay: 14500, join_key: 'tomorrow', travel_km: 20, consent: 1, status: 'available', intent_pct: 100, intent: 'Wants warehouse work, joins tomorrow', daysAgo: 3, first: 'securserve', source: 'inbound_call' },
  // Skilled trades on the network (Skilled trades tab on Kaamyab leads).
  { name: 'Ramesh Kshirsagar', phone: '9822041760', lang: 'mr', area_key: 'aundh', roles: ['barber'], skills: 'Haircut, shave, beard styling', experience_years: 6, age: 30, aadhaar: 1, expected_pay: 15000, join_key: 'thisweek', trade_info: { level: 'skilled', tools: true, lastPlace: 'Gents salon in Aundh, 4 years', workType: 'full_time', payUnit: 'month' }, travel_km: 8, consent: 1, status: 'available', intent_pct: 83, intent: 'Wants salon work near Aundh', daysAgo: 3, first: 'securserve', source: 'inbound_call' },
  { name: 'Salim Qureshi', phone: '9822041761', lang: 'hi', area_key: 'baner', roles: ['barber'], skills: 'Haircut, beard, hair colour, facial', experience_years: 9, age: 34, aadhaar: 1, expected_pay: 18000, join_key: 'nextweek', trade_info: { level: 'head', tools: true, lastPlace: 'Unisex salon in Baner, 6 years', workType: 'full_time', payUnit: 'month' }, travel_km: 10, consent: 1, status: 'available', intent_pct: 67, intent: 'Unisex salon preferred', daysAgo: 6, first: 'securserve', source: 'missed_call' },
  { name: 'Bharat Sonawane', phone: '9822041762', lang: 'mr', area_key: 'kothrud', roles: ['cook'], skills: 'Veg, Maharashtrian, South Indian', experience_years: 7, age: 38, aadhaar: 1, expected_pay: 20000, join_key: 'thisweek', trade_info: { level: 'head', tools: false, lastPlace: 'Veg restaurant in Kothrud, 5 years', workType: 'full_time', payUnit: 'month' }, travel_km: 6, consent: 1, status: 'available', intent_pct: 83, intent: 'Can start this week', daysAgo: 2, first: 'quickstaff', source: 'inbound_call' },
  { name: 'Rakesh Thakur', phone: '9822041763', lang: 'hi', area_key: 'hinjewadi', roles: ['cook'], skills: 'North Indian, Chinese, tandoor', experience_years: 5, age: 29, aadhaar: 1, expected_pay: 22000, join_key: 'today', trade_info: { level: 'skilled', tools: false, lastPlace: 'Dhaba on the Hinjewadi road, 3 years', workType: 'full_time', payUnit: 'month' }, travel_km: 12, consent: 1, status: 'available', intent_pct: 83, intent: 'Can start today', daysAgo: 1, first: 'securserve', source: 'inbound_call' },
  { name: 'Vinod Sutar', phone: '9822041764', lang: 'mr', area_key: 'hadapsar', roles: ['carpenter'], skills: 'Furniture, doors, modular kitchen', experience_years: 12, age: 44, aadhaar: 1, expected_pay: 1200, join_key: 'nextweek', trade_info: { level: 'head', tools: true, lastPlace: 'Own work, homes and offices', workType: 'per_job', payUnit: 'day' }, travel_km: 20, consent: 1, status: 'available', intent_pct: 67, intent: 'Has own tools', daysAgo: 9, first: 'securserve', source: 'inbound_call' },
  { name: 'Anil Pawar', phone: '9822041765', lang: 'mr', area_key: 'wakad', roles: ['electrician'], skills: 'Wiring, fittings, small repairs; own tools', experience_years: 8, age: 33, aadhaar: 1, expected_pay: 19000, join_key: 'thisweek', trade_info: { level: 'skilled', tools: true, lastPlace: 'Society maintenance in Wakad, 3 years', workType: 'full_time', payUnit: 'month' }, travel_km: 10, consent: 1, status: 'available', intent_pct: 83, intent: 'Society maintenance preferred', daysAgo: 4, first: 'quickstaff', source: 'missed_call' },
  { name: 'Iqbal Ansari', phone: '9822041766', lang: 'hi', area_key: 'kharadi', roles: ['plumber'], skills: 'Taps, pipes, leaks, tanks; own tools', experience_years: 10, age: 41, aadhaar: 1, expected_pay: 900, join_key: 'thisweek', trade_info: { level: 'skilled', tools: true, lastPlace: 'Building contractor in Kharadi, 4 years', workType: 'daily', payUnit: 'day' }, travel_km: 15, consent: 1, status: 'available', intent_pct: 67, intent: 'Can join this week', daysAgo: 8, first: 'securserve', source: 'inbound_call' },
  // Never shown: placed, said no to other jobs, not active for over 6 months, or not looking.
  { name: 'Ramesh Gaikwad', phone: '9822041750', lang: 'mr', area_key: 'wakad', roles: ['security_guard'], experience_years: 5, age: 35, aadhaar: 1, night_ok: 1, consent: 1, status: 'placed', intent_pct: 83, daysAgo: 12, first: 'securserve', source: 'inbound_call' },
  { name: 'Deepak Salve', phone: '9822041751', lang: 'hi', area_key: 'wakad', roles: ['security_guard'], experience_years: 3, age: 30, aadhaar: 1, night_ok: 1, consent: 0, status: 'available', intent_pct: 67, daysAgo: 3, first: 'securserve', source: 'inbound_call' },
  { name: 'Sagar Bhosale', phone: '9822041752', lang: 'mr', area_key: 'hinjewadi', roles: ['security_guard'], experience_years: 4, age: 29, aadhaar: 1, night_ok: 1, consent: 1, status: 'available', intent_pct: 83, daysAgo: 200, first: 'securserve', source: 'inbound_call' },
  { name: 'Tushar Mane', phone: '9822041753', lang: 'mr', area_key: 'ravet', roles: ['security_guard'], experience_years: 2, age: 27, aadhaar: 1, night_ok: 1, consent: 1, status: 'not_looking', intent_pct: 50, daysAgo: 5, first: 'securserve', source: 'inbound_call' },
  // Referrers (QuickStaff's own working guards).
  { name: 'Mahesh Jadhav', phone: '9850011290', lang: 'mr', area_key: 'wakad', roles: ['security_guard'], experience_years: 6, age: 39, aadhaar: 1, night_ok: 1, consent: 1, status: 'placed', intent_pct: 83, daysAgo: 40, first: 'quickstaff', source: 'inbound_call' },
  { name: 'Sunanda Patil', phone: '9850011291', lang: 'mr', area_key: 'hinjewadi', roles: ['housekeeping'], experience_years: 4, age: 36, aadhaar: 1, night_ok: 0, consent: 1, status: 'placed', intent_pct: 83, daysAgo: 50, first: 'quickstaff', source: 'inbound_call' },
].map((w) => ({ ...w, last_active_at: Date.now() - w.daysAgo * D }));

// Recent joiners on QuickStaff jobs (Placements screen). joinedDaysAgo decides the day-7 state.
export const PLACEMENTS = [
  { phone: '9850011260', name: 'Vijay Kadam', lang: 'mr', area_key: 'wakad', job: 'job-214', joinedDaysAgo: 11, source: 'referral', referrer: '9850011290', day7: 'working' },
  { phone: '9822041750', job: 'job-214', joinedDaysAgo: 12, source: 'network', day7: 'working', network: true },
  { phone: '9850011261', name: 'Ganesh More', lang: 'hi', area_key: 'baner', job: 'job-217', joinedDaysAgo: 10, source: 'network', day7: 'working', network: true, firstAgency: 'securserve' },
  { phone: '9850011262', name: 'Kavita Sonawane', lang: 'mr', area_key: 'hinjewadi', job: 'job-215', joinedDaysAgo: 14, source: 'referral', referrer: '9850011291', day7: 'working' },
  { phone: '9850011263', name: 'Imtiaz Ansari', lang: 'hi', area_key: 'chakan', job: 'job-216', joinedDaysAgo: 13, source: 'network', day7: 'left', leftOnDay: 4, network: true, firstAgency: 'securserve' },
  { phone: '9850011264', name: 'Asha Jadhav', lang: 'mr', area_key: 'hinjewadi', job: 'job-215', joinedDaysAgo: 7, source: 'whatsapp_link', day7: null },
  { phone: '9850011265', name: 'Suresh Naik', lang: 'hi', area_key: 'chakan', job: 'job-216', joinedDaysAgo: 6, source: 'missed_call', day7: null },
];

/** Calls by hour for the last 7 days, per job and channel (aggregate demo counts, not call records). */
export const LINE_STATS = {
  // calls per hour of day (0-23) on a typical day, for the "Calls by hour" chart
  hourly: [6, 2, 2, 0.5, 0.5, 2, 4, 8, 12, 16, 18, 20, 22, 18, 16, 13, 16, 18, 20, 28, 33, 18, 10, 2],
  // calls in the last 7 days per job and channel: [calls, shortlisted, joined]
  byJob: {
    'job-214': { referral: [78, 14, 4], whatsapp_link: [61, 8, 1], missed_call: [44, 5, 1], portal: [21, 2, 0], network: [8, 2, 0] },
    'job-215': { whatsapp_link: [70, 10, 2], referral: [40, 6, 2], inbound_call: [36, 4, 0], portal: [18, 2, 0] },
    'job-216': { missed_call: [41, 6, 3], inbound_call: [30, 4, 1], whatsapp_link: [19, 3, 1], portal: [8, 1, 0] },
    'job-217': { network: [15, 2, 1], inbound_call: [14, 2, 0], referral: [12, 1, 0] },
  },
};

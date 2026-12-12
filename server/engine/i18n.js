// Language helpers shared by the engine and the API: prompt lookup and
// formatting of shifts, interview slots and joining dates in hi / mr / en.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { areaName } from './areas.js';

const here = dirname(fileURLToPath(import.meta.url));
export const PROMPTS = JSON.parse(readFileSync(join(here, '..', 'prompts.json'), 'utf8'));
export const ROLES = JSON.parse(readFileSync(join(here, '..', 'roles.json'), 'utf8'));
delete ROLES._comment;
export const PERKS = JSON.parse(readFileSync(join(here, '..', 'perks.json'), 'utf8'));
delete PERKS._comment;

export const LANGS = ['hi', 'mr', 'en'];
export const LANG_NAMES = { hi: 'Hindi', mr: 'Marathi', en: 'English' };
export const LANG_CODES = { hi: 'hi-IN', mr: 'mr-IN', en: 'en-IN' };

/** Fill a prompt: t('area_ask', 'mr', { area: 'हडपसर' }). Unknown keys throw so typos surface in tests. */
export function t(key, lang, vars = {}) {
  const entry = PROMPTS[key];
  if (!entry) throw new Error(`Unknown prompt key: ${key}`);
  const tpl = entry[lang] ?? entry.en;
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : `{${k}}`));
}

export function roleName(roleKey, lang) {
  return ROLES[roleKey]?.name?.[lang] || ROLES[roleKey]?.name?.en || roleKey;
}

// ------------------------------------------------------------------ time formatting

function hourWord(h, lang) {
  // h is 0-23. Returns the part of day the way people say it.
  if (lang === 'hi') return h >= 5 && h < 12 ? 'सुबह' : h < 16 && h >= 12 ? 'दोपहर' : h >= 16 && h < 20 ? 'शाम' : 'रात';
  if (lang === 'mr') return h >= 5 && h < 12 ? 'सकाळी' : h < 16 && h >= 12 ? 'दुपारी' : h >= 16 && h < 20 ? 'संध्याकाळी' : 'रात्री';
  return '';
}

/** "22:00" -> "रात 10" (hi) / "रात्री 10" (mr) / "10 pm" (en) */
export function timeText(hhmm, lang) {
  const [h, m] = hhmm.split(':').map(Number);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const clock = m ? `${h12}:${String(m).padStart(2, '0')}` : `${h12}`;
  if (lang === 'en') return `${clock} ${h < 12 ? 'am' : 'pm'}`;
  return `${hourWord(h, lang)} ${clock}`;
}

export function shiftName(job, lang) {
  return t(job.shift_type === 'night' ? 'shift_name_night' : 'shift_name_day', lang);
}

/** "नाइट शिफ्ट, रात 10 से सुबह 7 बजे तक" */
export function shiftText(job, lang) {
  return t('shift_range', lang, { name: shiftName(job, lang), from: timeText(job.shift_start, lang), to: timeText(job.shift_end, lang) });
}

export const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const DAY_NAMES = {
  en: { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' },
  hi: { mon: 'सोमवार', tue: 'मंगलवार', wed: 'बुधवार', thu: 'गुरुवार', fri: 'शुक्रवार', sat: 'शनिवार', sun: 'रविवार' },
  mr: { mon: 'सोमवार', tue: 'मंगळवार', wed: 'बुधवार', thu: 'गुरुवार', fri: 'शुक्रवार', sat: 'शनिवार', sun: 'रविवार' },
};

/** Slot "tue 10:00" -> "मंगलवार, सुबह 10 बजे" / "मंगळवार, सकाळी 10 वाजता" / "Tuesday, 10 am" */
export function slotText(slot, lang) {
  if (!slot) return '';
  const [day, time] = slot.split(' ');
  const dayName = DAY_NAMES[lang]?.[day] || day;
  const tt = timeText(time, lang);
  if (lang === 'hi') return `${dayName}, ${tt} बजे`;
  if (lang === 'mr') return `${dayName}, ${tt} वाजता`;
  return `${dayName}, ${tt}`;
}

/** Short slot label for recruiter UI: "Tue 10:00" */
export function slotShort(slot) {
  if (!slot) return '';
  const [day, time] = slot.split(' ');
  return `${day[0].toUpperCase()}${day.slice(1)} ${time}`;
}

const JOIN_EN = {
  today: 'Today', tomorrow: 'Tomorrow', dayafter: 'Day after tomorrow', immediately: 'Immediately', nextweek: 'Next week',
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
  thisweek: 'This week', notthisweek: 'Not this week',
};
export function joinText(key) {
  if (!key) return null;
  if (key.startsWith('date:')) {
    const n = +key.slice(5);
    const suf = n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th';
    return `On the ${n}${suf}`;
  }
  return JOIN_EN[key] || key;
}

/** Working days of a job (Mon..Sun keys). Older jobs only had a count: assume the last days are off. */
export function workDaysOf(job) {
  if (Array.isArray(job.work_days) && job.work_days.length) return DAY_KEYS.filter((d) => job.work_days.includes(d));
  return DAY_KEYS.slice(0, Math.min(7, Math.max(1, job.days_per_week || 6)));
}

/** "रविवार" / "शनिवार और रविवार" / "Saturday and Sunday" */
export function offDaysText(job, lang) {
  const work = workDaysOf(job);
  const off = DAY_KEYS.filter((d) => !work.includes(d)).map((d) => DAY_NAMES[lang][d]);
  if (!off.length) return '';
  const and = { hi: 'और', mr: 'आणि', en: 'and' }[lang];
  return off.length === 1 ? off[0] : `${off.slice(0, -1).join(', ')} ${and} ${off[off.length - 1]}`;
}

/** Variables every prompt may use, for a given job and language. */
export function jobVars(job, lang, agency) {
  return {
    company: agency?.name || 'QuickStaff',
    role: roleName(job.role_key, lang),
    area: areaName(job.area_key, lang),
    address: job.address,
    shift: shiftText(job, lang),
    shiftName: shiftName(job, lang),
    pay: Number(job.pay).toLocaleString('en-IN'),
    slot1: slotText(job.slots[0], lang),
    slot2: slotText(job.slots[1], lang),
    workCount: workDaysOf(job).length,
    offDays: offDaysText(job, lang),
    maxKm: job.max_km || 10,
    ageMin: job.age_min || 18,
    ageMax: job.age_max || '',
    days: daysText(job, lang),
    num: job.number || '',
    client: job.client || '',
    payText: t(job.pay_unit === 'day' ? 'pay_day' : 'pay_month', lang, { pay: Number(job.pay).toLocaleString('en-IN') }),
    dates: datesText(job, lang),
    offText: job.weekly_off === true ? t('off_weekly', lang) : job.weekly_off === false ? t('off_none', lang) : '',
    pfText: job.pf === true ? t('pf_yes', lang) : job.pf === false && job.site_type ? t('pf_no', lang) : '',
  };
}

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  mr: ['जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून', 'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर'],
};
function dayText(iso, lang) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${Number(m[3])} ${MONTHS[lang][Number(m[2]) - 1]}` : '';
}

/** "24 अक्टूबर से 26 अक्टूबर तक" for a short-term job; one date for a one-day event. */
export function datesText(job, lang) {
  const from = dayText(job.start_date, lang);
  const to = dayText(job.end_date, lang);
  if (!from) return '';
  return to && to !== from ? t('dates_range', lang, { from, to }) : from;
}

/** "26 days a month" (when the job says so) or "6 days a week", read back word for word. */
export function daysText(job, lang) {
  // A short-term job or one event is read back with its dates, not "1 days a month".
  if (job.duration && job.duration !== 'permanent' && job.start_date) return datesText(job, lang);
  if (job.days_month) return t('days_month', lang, { n: job.days_month });
  return t('days_week', lang, { n: workDaysOf(job).length });
}

// Building blocks for the worker (end-user) app. Designed for people who may not read well:
// big touch targets, icons next to every fact, and a "Listen" button that reads things aloud
// in the worker's language.

import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Briefcase, CalendarDays, CircleUserRound, Clock, IndianRupee, ListChecks, LogOut, MapPin, Square, Volume2 } from 'lucide-react';
import { Logo } from './components.jsx';
import { useAuth } from './auth.jsx';
import { useStatus } from './status.jsx';
import { createVoice } from './voice.js';
import { LANG_LABEL, tr } from './i18n.js';

export function LangSwitch({ compact = false }) {
  const { lang, setLang } = useAuth();
  const L = lang || 'hi';
  return (
    <div className={`lang-switch ${compact ? 'compact' : ''}`} role="group" aria-label={tr('chooseLanguage', L)}>
      {['hi', 'mr', 'en'].map((l) => (
        <button key={l} type="button" aria-pressed={L === l} onClick={() => setLang(l)} lang={l}>
          {compact ? { hi: 'हिं', mr: 'म', en: 'EN' }[l] : LANG_LABEL[l]}
        </button>
      ))}
    </div>
  );
}

/** Phone-width page with header (logo, language, log out) and bottom tabs. */
export function WorkerShell({ children, tabs = true }) {
  const { lang } = useAuth();
  const L = lang || 'hi';
  return (
    <div className="phone-page">
      <div className="phone" lang={L}>
        <header className="w-head">
          <Logo to="/jobs" />
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <LangSwitch compact />
            <Link className="icon-btn" to="/logout" aria-label={tr('logout', L)} title={tr('logout', L)}><LogOut size={18} /></Link>
          </div>
        </header>
        <main className="w-main">{children}</main>
        {tabs && (
          <nav className="tabbar" aria-label="Main">
            <NavLink to="/jobs" end><Briefcase size={22} /><span>{tr('navJobs', L)}</span></NavLink>
            <NavLink to="/my"><ListChecks size={22} /><span>{tr('navMy', L)}</span></NavLink>
            <NavLink to="/account"><CircleUserRound size={22} /><span>{tr('navAccount', L)}</span></NavLink>
          </nav>
        )}
      </div>
    </div>
  );
}

/** Reads text aloud in the worker's language (browser voice, or Sarvam in Live mode). */
export function ListenButton({ text, lang, big = false }) {
  const status = useStatus();
  const [on, setOn] = useState(false);
  const voice = useRef(null);
  useEffect(() => () => voice.current?.cancel(), []);
  const toggle = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (on) {
      voice.current?.cancel();
      setOn(false);
      return;
    }
    voice.current = createVoice({ lang, live: status.mode === 'live' });
    setOn(true);
    await voice.current.speak(text);
    setOn(false);
  };
  return (
    <button type="button" className={`listen-btn ${big ? 'big' : ''} ${on ? 'on' : ''}`} onClick={toggle} aria-label={on ? tr('stop', lang) : tr('listen', lang)}>
      {on ? <Square size={big ? 16 : 14} fill="currentColor" /> : <Volume2 size={big ? 20 : 16} />}
      <span>{on ? tr('stop', lang) : tr('listen', lang)}</span>
    </button>
  );
}

const rupee = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

export function daysText(job, L) {
  const n = job.daysPerWeek || 6;
  return n >= 7 || !job.offDays ? tr('daysAll', L) : tr('days', L, { n, days: job.offDays });
}

/** Icon + fact rows: pay, hours, days, location. */
export function JobFacts({ job, L, full = false }) {
  return (
    <ul className="facts-list">
      <li><span className="fi pay"><IndianRupee size={18} /></span><div><small>{tr('pay', L)}</small><b>{rupee(job.pay)}{tr(job.payUnit === 'day' ? 'perDay' : 'perMonth', L)}{job.pf ? ` + PF` : ''}</b></div></li>
      <li><span className="fi"><Clock size={18} /></span><div><small>{tr('hours', L)}</small><b>{job.shift}</b></div></li>
      {full && <li><span className="fi"><CalendarDays size={18} /></span><div><small>{tr('workDays', L)}</small><b>{daysText(job, L)}</b></div></li>}
      <li><span className="fi"><MapPin size={18} /></span><div><small>{tr('location', L)}</small><b>{full ? `${job.area}, ${job.address}` : job.area}</b></div></li>
    </ul>
  );
}

/** The sentence the Listen button reads for a job. */
export function jobSpeech(job, L) {
  const pay = `${Number(job.pay).toLocaleString('en-IN')}`;
  const money = { hi: `${pay} रुपये महीना`, mr: `महिन्याला ${pay} रुपये`, en: `${pay} rupees a month` }[L];
  return [
    `${job.role}, ${job.area}.`,
    job.description,
    `${tr('pay', L)}: ${money}${job.pf ? ', PF' : ''}.`,
    `${tr('hours', L)}: ${job.shift}.`,
    `${daysText(job, L)}.`,
    ...(job.perks || []).map((p) => `${p}.`),
    // Only read the free-text note aloud when we have it in this language.
    job.notes && job.notesLang === L ? job.notes : '',
  ].filter(Boolean).join(' ');
}

/** Application status line for a worker, in their language. */
export function statusText(app, L) {
  if (!app) return '';
  if (app.status === 'fit') return tr('st_fit', L, { slot: app.slotLabel });
  if (app.status === 'rematched') return tr('st_rematched', L, { slot: app.slotLabel, job: app.target ? `${app.target.role} · ${app.target.area}` : '' });
  if (app.status === 'review' && app.slot) return tr('st_fit', L, { slot: app.slotLabel });
  return tr(`st_${app.status}`, L);
}

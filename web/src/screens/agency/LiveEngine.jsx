// Live engine: every call of this agency as the engine works through it (server-sent events from
// /api/admin/live, server/live.js). Built for the demo: one call at a time (a new call clears the
// screen). A banner says whether a call is on, for how long, who and which job. Below it:
//   1. the technical feed, line by line: what Sarvam heard, proposed and said, and what the Kaamyab
//      engine understood and decided (moments worth pointing at are marked orange);
//   2. the decisions for the call: what the caller told us, each must-have checked by code with its
//      evidence, fit and intent (computed by code at the end), the outcome, and the moments.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Pause, Play, Trash2, X } from 'lucide-react';
import Shell, { inr, useAgency } from './Shell.jsx';
import { adminLocale, useT } from './lang.jsx';

const KEEP = 600;
const time = (ms) => new Date(ms).toLocaleTimeString(adminLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const pick = (names, lang) => (names ? names[lang] || names.en || '' : '');

/** The tag shown on each line, and its colour class. */
const TAG = {
  call_start: ['CALL', 'pen'], jobs_loaded: ['JOBS', 'pen'], said: ['SAID', 'rem'], heard: ['HEARD', 'rem'], silence: ['HEARD', 'rem'], action: ['HEARD', 'rem'],
  ai: ['AI', 'pen'], agent: ['AI', 'pen'], fallback: ['FALLBACK', 'rev'], rule: ['RULES', 'rem'],
  lang: ['ENGINE', 'fit'], name: ['ENGINE', 'fit'], area: ['ENGINE', 'fit'], pay: ['ENGINE', 'fit'], join: ['ENGINE', 'fit'],
  jobs_matched: ['ENGINE', 'fit'], job_picked: ['ENGINE', 'fit'], job_switched: ['ENGINE', 'fit'], job_declined: ['ENGINE', 'fit'],
  must: ['CHECK', 'fit'], other_roles: ['ENGINE', 'fit'], terms: ['ENGINE', 'fit'], pool: ['ENGINE', 'fit'], question_flagged: ['FLAG', 'rev'],
  review: ['FLAG', 'rev'], human: ['FLAG', 'rev'], slot: ['ENGINE', 'fit'], step: ['ENGINE', 'step'],
  fit: ['CODE', 'code'], intent: ['CODE', 'code'], outcome: ['END', 'end'], profile_saved: ['END', 'end'],
  lead_answer: ['ENGINE', 'fit'], lead_result: ['END', 'end'],
};

function useLabels(t) {
  return useMemo(() => ({
    lang: { hi: t('Hindi'), mr: t('Marathi'), en: t('English') },
    must: { distance: t('Distance'), shift: t('Shift'), aadhaar: t('Aadhaar'), age: t('Age'), dates: t('Dates'), read: t('Reading'), police: t('Police verification') },
    signal: { wants_job: t('Wants this job'), starts_soon: t('Can start within 7 days'), accepts_pay: t('Accepts the pay'), asked_question: t('Asked about the job'), finished_call: t('Finished the call'), open_similar: t('Open to similar roles') },
    outcome: { other_work: t('Wanted other work'), fit: t('Shortlisted'), not_fit: t('Not fit'), review: t('Needs review'), callback: t('Call back'), rematched: t('Matched to another job'), confirmed: t('Said yes'), not_available: t('Not available'), not_applied: t('Did not apply'), human: t('Wants a person'), unclear: t('Unclear') },
    lead: { looking: t('Still looking for work'), applied: t('Applied'), available: t('Free to start'), interest: t('Wants this job'), join: t('Start day'), later: t('Can we call again later') },
    join: { today: t('today'), tomorrow: t('tomorrow'), dayafter: t('day after tomorrow'), immediately: t('right away'), thisweek: t('this week'), nextweek: t('next week') },
  }), [t]);
}

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
function joinText(key, L) {
  if (!key) return '';
  if (L.join[key]) return L.join[key];
  const wd = WEEKDAYS.indexOf(key);
  if (wd >= 0) return new Date(2024, 0, 1 + wd).toLocaleDateString(adminLocale(), { weekday: 'long' }); // 1 Jan 2024 was a Monday
  return key;
}

/** What the rules read, in plain words ("Said yes", "Hindi", "Security guard"), not raw values. */
function plainValue(d, t, L) {
  const v = d.value;
  if (v === true || v === 'true') return t('said yes');
  if (v === false || v === 'false') return t('said no');
  if (d.step === 'language' && L.lang[v]) return L.lang[v];
  if (typeof v === 'string' && /^[a-z]+(_[a-z]+)+$/.test(v)) return v.replace(/_/g, ' ');
  if (typeof v === 'string' && /^[a-z]+$/.test(v) && L.join[v]) return L.join[v];
  return String(v);
}

/** One event as a sentence (and optional detail chips) in the admin's language. */
function describe(ev, t, L) {
  const d = ev.data || {};
  const lang = t.lang;
  const yes = t('yes');
  const no = t('no');
  const yn = (v) => (v ? yes : no);
  const job = (j) => (j ? `#${j.number || '—'} ${pick(j.role, lang)}, ${pick(j.area, lang)}${j.pay ? ` · ${inr(j.pay)}${j.payUnit === 'day' ? t('/day') : t('/month')}` : ''}` : '');
  switch (ev.type) {
    case 'call_start': {
      const head = ev.call.kind === 'lead' ? t('Kaamyab called a network worker about {job}', { job: job(d.job) })
        : ev.call.kind === 'confirm' ? t('Kaamyab called an applicant about {job}', { job: job(d.job) })
          : ev.call.kind === 'app' ? t('Call started from the worker app') : t('Call answered on the hiring line');
      const chips = [];
      if (d.known !== undefined) chips.push(d.known ? t('Known caller: profile found') : t('New caller'));
      if (d.lang) chips.push(t('Starting language: {lang}', { lang: L.lang[d.lang] || d.lang }));
      if (d.demo) chips.push(t('Demo mode'));
      return { text: head, chips };
    }
    case 'jobs_loaded':
      return { text: t('Loaded {n} open jobs live from the portal', { n: d.open }), chips: [d.newest && t('Newest: {job}', { job: job(d.newest) }), d.preset && t('Came from the link of {job}', { job: job(d.preset) })].filter(Boolean) };
    case 'said':
      return { text: (d.lines || []).map((l) => l.text).join(' '), sub: (d.lines || []).map((l) => (l.en && l.en !== l.text ? l.en : '')).filter(Boolean).join(' ') || null, chips: (d.lines || []).some((l) => l.agent === 'answer') ? [t('Answer from the job record')] : [], quote: true };
    case 'heard':
      return { text: `“${d.text}”`, chips: d.confidence != null ? [t('Speech confidence {n}%', { n: Math.round(d.confidence * 100) })] : [] };
    case 'silence': return { text: t('Silence on the line') };
    case 'action': return { text: t('Pressed: {action}', { action: d.action }) };
    case 'ai': {
      const chips = [];
      for (const [k, v] of Object.entries(d.slots || {})) chips.push({ ok: true, text: `${k}: ${typeof v === 'object' && v ? pick(v, lang) : typeof v === 'boolean' ? yn(v) : v}` });
      for (const r of d.rejected || []) chips.push({ ok: false, text: t('Rejected {slot}: {reason}', { slot: r.slot || '?', reason: r.reason || '' }) });
      const reply = d.reply === 'used' ? t('Its reply passed the checks') : d.reply === 'blocked' ? t('Its reply was blocked by the guardrails: {why}', { why: (d.replyIssues || []).join(', ') }) : t('Spoken from the fixed script');
      return { text: t('Model read the answer as {intent}. {reply}', { intent: d.intent || '?', reply }), chips: [...chips, d.ms != null && t('{ms} ms', { ms: d.ms })].filter(Boolean) };
    }
    case 'fallback': return { text: t('Model failed ({reason}). This turn ran on the rules; the call goes on.', { reason: d.reason }), chips: d.ms ? [t('{ms} ms', { ms: d.ms })] : [] };
    case 'agent': return { text: t('AI understood: {value}', { value: d.value }) };
    case 'rule': {
      if (!d.understood) return { text: t('Rules could not understand this answer. Asking again in simpler words.') };
      const value = plainValue(d, t, L);
      return { text: d.by === 'ai' ? t('Answer taken: {value}', { value }) : t('Rules understood: {value}', { value }), chips: d.confidence != null ? [t('confidence {n}%', { n: Math.round(d.confidence * 100) })] : [] };
    }
    case 'changed': {
      const v = (x) => (x && typeof x === 'object' ? pick(x, lang) : String(x ?? ''));
      const what = { area: t('area'), name: t('name'), age: t('age') }[d.what] || d.what;
      return { text: t('Changed their {what} from {from} to {to}. The engine took the new answer.', { what, from: v(d.from), to: v(d.to) }) };
    }
    case 'lang': return { text: t('Language fixed for the call: {lang}', { lang: L.lang[d.lang] || d.lang }) };
    case 'name': return { text: t('Name: {name}', { name: d.value }) };
    case 'area': return { text: d.area ? t('Understood area: {area}', { area: pick(d.area, lang) }) : t('Lives near the job: {v}', { v: d.near == null ? '?' : yn(d.near) }) };
    case 'pay': return { text: t('Expected pay: {pay}', { pay: inr(d.value) }) };
    case 'join': return { text: t('Can join: {when}', { when: joinText(d.key, L) }) };
    case 'jobs_matched':
      return { text: (d.jobs || []).length === 1 ? t('Matched 1 open job') : t('Matched {n} open jobs, nearest first', { n: (d.jobs || []).length }), list: (d.jobs || []).map(job), chips: d.skipped ? [t('{n} already heard or declined, skipped', { n: d.skipped })] : [] };
    case 'job_picked': return { text: t('Job picked: {job}', { job: job(d.job) }) };
    case 'job_switched': return { text: t('Switched to: {job}', { job: job(d.job) }) };
    case 'job_declined': return { text: t('Not interested in {job}', { job: job(d.job) }) };
    case 'must': {
      const name = L.must[d.key] || d.key;
      let text = d.pass ? t('{must}: pass', { must: name }) : t('{must}: fail', { must: name });
      const dv = { km: d.km, area: pick(d.area, lang), max: d.max };
      if (d.key === 'distance' && d.km != null) text = d.pass ? t('Distance: pass, {km} km from {area} (limit {max} km)', dv) : t('Distance: fail, {km} km from {area} (limit {max} km)', dv);
      if (d.key === 'age' && d.value) text += ` (${d.value})`;
      return { text, good: d.pass, bad: !d.pass && !d.preferred, chips: d.preferred ? [t('Preferred: a no does not fail')] : [t('Must-have')] };
    }
    case 'other_roles': return { text: t('Open to other kinds of work: {v}', { v: yn(d.ok) }) };
    case 'terms': return { text: d.ok ? t('Read-back of pay, shift and days: agreed, time saved') : t('Read-back of pay, shift and days: not agreed'), good: d.ok };
    case 'pool': return { text: t('Can we call about other jobs: {v}', { v: yn(d.consent) }) };
    case 'question_flagged': return { text: t('Question not in the job record: "I will ask the agency", flagged') };
    case 'review': return { text: t('Flagged for review: {reason}', { reason: d.reason }) };
    case 'human': return { text: t('Asked for a person') };
    case 'slot': return { text: t('Interview booked'), good: true };
    case 'step': return { text: t('Next question: {step}', { step: d.to }) };
    case 'fit':
      return { text: t('Fit {pct}: {met} of {total} must-haves met', { pct: d.pct == null ? '—' : `${d.pct}%`, met: d.met, total: d.total }), chips: [t('Computed by code, not the model'), ...(d.items || []).map((i) => ({ ok: i.pass === true, text: L.must[i.key] || i.key }))] };
    case 'intent':
      return { text: t('Intent {pct}: {met} of {total} signals', { pct: `${d.pct}%`, met: d.met, total: d.total }), chips: [t('Computed by code, not the model'), ...(d.signals || []).map((s) => ({ ok: s.met, text: L.signal[s.key] || s.key }))] };
    case 'outcome': return { text: t('Outcome: {outcome}', { outcome: L.outcome[d.outcome] || d.outcome }), good: d.outcome === 'fit' || d.outcome === 'rematched' };
    case 'profile_saved': return { text: d.consent ? t('Worker profile saved and added to the Kaamyab network') : t('Worker profile saved') };
    case 'lead_answer': return { text: `${L.lead[d.key] || d.key}: ${d.key === 'join' ? joinText(d.value, L) : typeof d.value === 'boolean' ? yn(d.value) : d.value}` };
    case 'lead_result':
      return d.unlocked ? { text: t('Worker said yes: the number unlocks for you, {fee} on the bill', { fee: inr(d.fee) }), good: true } : { text: t('Call ended: {outcome}', { outcome: L.outcome[d.outcome] || d.outcome }) };
    default: return { text: ev.type };
  }
}

const ENDS = new Set(['outcome', 'lead_result']);
// Moments worth pointing at in a demo: marked in orange and listed in the panel.
const isMoment = (ev) => ['changed', 'job_switched', 'job_declined', 'question_flagged', 'review', 'human', 'fallback'].includes(ev.type)
  || (ev.type === 'ai' && ((ev.data?.rejected || []).length > 0 || ev.data?.reply === 'blocked'))
  || (ev.type === 'terms' && ev.data?.ok === false)
  || (ev.type === 'rule' && ev.data?.understood === false);

function LiveEngineInner() {
  const t = useT();
  const L = useLabels(t);
  const agency = useAgency();
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [paused, setPaused] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [now, setNow] = useState(Date.now());
  const held = useRef([]);
  const pausedRef = useRef(false);
  const seen = useRef(new Set());
  const current = useRef(null); // the one call on screen
  const cleared = useRef(0);
  const box = useRef(null);
  const stick = useRef(true);

  useEffect(() => {
    const es = new EventSource('/api/admin/live');
    es.onopen = () => setStatus('live');
    es.onerror = () => setStatus('reconnecting');
    es.onmessage = (m) => {
      let ev;
      try { ev = JSON.parse(m.data); } catch { return; }
      if (seen.current.has(ev.seq) || ev.seq <= cleared.current) return;
      seen.current.add(ev.seq);
      // One call at a time: a new call clears the screen; events of any other call are ignored.
      if (ev.type === 'call_start' || !current.current) {
        if (ev.call.id !== current.current) {
          current.current = ev.call.id;
          held.current = [];
          setEvents([ev]);
          return;
        }
      }
      if (ev.call.id !== current.current) return;
      if (pausedRef.current) { held.current.push(ev); return; }
      setEvents((list) => [...list, ev].slice(-KEEP));
    };
    return () => es.close();
  }, []);

  const togglePause = () => {
    const next = !paused;
    pausedRef.current = next;
    setPaused(next);
    if (!next && held.current.length) {
      const more = held.current;
      held.current = [];
      setEvents((list) => [...list, ...more].slice(-KEEP));
    }
  };
  const clear = () => {
    cleared.current = Math.max(cleared.current, ...events.map((e) => e.seq), ...held.current.map((e) => e.seq), 0);
    held.current = [];
    current.current = null;
    setEvents([]);
  };

  // The call on screen.
  const call = useMemo(() => {
    if (!events.length) return null;
    const e0 = events[0];
    const end = events.find((e) => ENDS.has(e.type));
    const named = [...events].reverse().find((e) => e.call.name);
    return { id: e0.call.id, kind: e0.call.kind, name: named?.call.name || '', phone: e0.call.phone, first: e0.at, last: events.at(-1).at, ended: !!end, endAt: end?.at || null, outcome: end?.data?.outcome || null, unlocked: !!end?.data?.unlocked };
  }, [events]);
  useEffect(() => {
    if (!call || call.ended) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [call?.id, call?.ended]);

  // The caller's words in English arrive as their own event; shown under the HEARD line.
  const english = useMemo(() => {
    const out = new Map();
    const lastHeard = new Map();
    for (const e of events) {
      if (e.type === 'heard') lastHeard.set(e.call.id, e.seq);
      else if (e.type === 'heard_en' && lastHeard.has(e.call.id)) out.set(lastHeard.get(e.call.id), e.data?.en);
    }
    return out;
  }, [events]);

  const shown = events.filter((e) => e.type !== 'heard_en' && (showSteps || e.type !== 'step'));
  const counts = useMemo(() => ({
    fallback: events.filter((e) => e.type === 'fallback').length,
    rejected: events.filter((e) => e.type === 'ai').reduce((n, e) => n + (e.data?.rejected?.length || 0) + (e.data?.reply === 'blocked' ? 1 : 0), 0),
    checks: events.filter((e) => e.type === 'must').length,
  }), [events]);

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown.length]);
  const onScroll = () => {
    const el = box.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };
  const jumpTo = (seq) => {
    const el = document.getElementById(`ev-${seq}`);
    if (!el) return;
    stick.current = false;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1400);
  };

  const kindLabel = { line: t('Hiring line'), app: t('Worker app'), lead: t('Kaamyab lead call'), confirm: t('Applicant call') };
  const callName = (c) => c.name || c.phone || t('Caller');

  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('Live engine')}</h1>
          <p>{t('Every call, as the engine works through it. The model listens and talks; code makes every decision: must-haves, fit, intent and the outcome.')}</p>
        </div>
        <div className="live-actions">
          <span className={`live-status st-${status}`}><span className="dot" />{status === 'live' ? (paused ? t('Paused') : t('Live')) : status === 'reconnecting' ? t('Reconnecting') : t('Connecting')}</span>
          <button type="button" className="btn btn-white btn-sm" onClick={togglePause}>{paused ? <Play size={16} /> : <Pause size={16} />}{paused ? t('Resume') : t('Pause')}</button>
          <button type="button" className="btn btn-white btn-sm" onClick={clear} disabled={!events.length}><Trash2 size={16} />{t('Clear')}</button>
        </div>
      </div>

      <dl className="live-legend" aria-label={t('What the tags mean')}>
        <dt>{t('Sarvam')}</dt>
        <dd>
          <span><b className="tag tag-rem">HEARD</b>{t('what the worker said')}</span>
          <span><b className="tag tag-pen">AI</b>{t('what the model proposed')}</span>
          <span><b className="tag tag-rem">SAID</b>{t('what Riya said')}</span>
        </dd>
        <dt>{t('Kaamyab engine')}</dt>
        <dd>
          <span><b className="tag tag-rem">RULES</b>{t('what the rules understood')}</span>
          <span><b className="tag tag-fit">CHECK</b>{t('a must-have decided by code')}</span>
          <span><b className="tag tag-code">CODE</b>{t('scores computed by code')}</span>
          <span><b className="tag tag-rev">FALLBACK</b>{t('model failed, rules took over')}</span>
        </dd>
      </dl>

      <CallBanner call={call} events={events} counts={counts} now={now} t={t} L={L} kindLabel={kindLabel} callName={callName} />

      <div className="live">
        <section className="live-log card" ref={box} onScroll={onScroll} aria-live="polite">
          {!shown.length && (
            <div className="live-empty">
              <b>{t('Waiting for a call')}</b>
              <p>{t('Call your hiring line, or try a call as a worker. Each step appears here as it happens.')}</p>
              {agency && <a className="link-accent" href={`/j/${agency.slug || 'quickstaff'}/${agency.tryJob || ''}`} target="_blank" rel="noreferrer">{t('Try a call as a worker')}</a>}
            </div>
          )}
          {shown.map((ev) => {
            const [tag, tone] = TAG[ev.type] || ['ENGINE', 'fit'];
            const d = describe(ev, t, L);
            const gloss = ev.type === 'heard' ? english.get(ev.seq) : d.sub;
            return (
              <div key={ev.seq} id={`ev-${ev.seq}`}>
                <div className={`live-ev ${tone === 'step' ? 'muted' : ''} ${d.good ? 'good' : ''} ${d.bad ? 'bad' : ''} ${isMoment(ev) ? 'moment' : ''}`}>
                  <time>{time(ev.at)}</time>
                  <b className={`tag tag-${tone === 'step' ? 'rem' : tone}`}>{tag}</b>
                  <div className="what">
                    <div className={d.quote ? 'said' : ''}>{d.text}</div>
                    {gloss && gloss !== d.text && <div className="gloss">{gloss}</div>}
                    {d.list?.length > 0 && <ol className="jobs">{d.list.map((x, k) => <li key={k}>{x}</li>)}</ol>}
                    {d.chips?.length > 0 && (
                      <div className="chips">{d.chips.map((c, k) => (typeof c === 'string' ? <span key={k} className="chip">{c}</span> : <span key={k} className={`chip ${c.ok ? 'ok' : 'no'}`}>{c.ok ? <Check size={12} /> : <X size={12} />}{c.text}</span>))}</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        <DecisionPanel events={events} call={call} t={t} L={L} onJump={jumpTo} />
      </div>
      <label className="live-steps"><input type="checkbox" checked={showSteps} onChange={(e) => setShowSteps(e.target.checked)} /> {t('Show each step change')}</label>
    </>
  );
}

const clock = (ms) => {
  const sec = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
};

/** Above the feed: is a call on, for how long, who, in which language, about which job. */
function CallBanner({ call, events, counts, now, t, L, kindLabel, callName }) {
  if (!call) {
    return (
      <div className="live-banner idle">
        <span className="live-banner-state"><span className="dot" />{t('Waiting for a call')}</span>
        <span className="live-banner-note">{t('The next call to your hiring line appears here and replaces the last one.')}</span>
      </div>
    );
  }
  const lang = t.lang;
  const last = (types) => [...events].reverse().find((e) => types.includes(e.type));
  const lng = last(['lang']);
  const start = last(['call_start']);
  const job = last(['job_picked', 'job_switched']);
  const turns = events.filter((e) => e.type === 'heard').length;
  const outcome = call.unlocked ? t('Said yes') : L.outcome[call.outcome] || call.outcome;
  const items = [
    [t('Caller'), callName(call)],
    [t('Call type'), kindLabel[call.kind] || call.kind],
    [t('Started at'), time(call.first)],
    [t('Language'), lng ? L.lang[lng.data.lang] || lng.data.lang : start?.data?.lang ? t('Starting in {lang}', { lang: L.lang[start.data.lang] || start.data.lang }) : '–'],
    [t('Job'), job?.data?.job ? `${job.data.job.number ? `${job.data.job.number} · ` : ''}${pick(job.data.job.role, lang)}, ${pick(job.data.job.area, lang)}` : t('Not picked yet')],
    [t('Turns'), String(turns)],
    [t('Checks'), String(counts.checks)],
    [t('Fallbacks'), String(counts.fallback)],
    [t('Blocked'), String(counts.rejected)],
  ];
  return (
    <div className={`live-banner ${call.ended ? 'ended' : 'on'}`}>
      <span className="live-banner-state">
        <span className="dot" />{call.ended ? t('Call ended') : t('Live call')}
        <span className="live-timer">{clock((call.ended ? call.endAt : now) - call.first)}</span>
      </span>
      {call.ended && outcome && <span className={`pill ${call.outcome === 'fit' || call.unlocked ? 'fit' : call.outcome === 'review' ? 'review' : 'rematched'}`}>{outcome}</span>}
      <dl className="live-banner-facts">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </div>
  );
}

/** The decisions for one call, filling in as it goes. Everything here was decided by code. */
function DecisionPanel({ events, call, t, L, onJump }) {
  if (!call) {
    return (
      <aside className="live-panel card">
        <h2>{t('Decisions')}</h2>
        <p className="live-panel-empty">{t('What the caller says, each must-have checked by code, and the scores fill in here during the call.')}</p>
      </aside>
    );
  }
  const last = (type) => [...events].reverse().find((e) => e.type === type);
  const lastOf = (types) => [...events].reverse().find((e) => types.includes(e.type));
  const lang = t.lang;
  const facts = [];
  const lng = last('lang');
  if (lng) facts.push([t('Language'), L.lang[lng.data.lang] || lng.data.lang]);
  const nm = last('name');
  if (nm) facts.push([t('Name'), nm.data.value]);
  const ar = last('area');
  if (ar?.data?.area) facts.push([t('Lives in'), pick(ar.data.area, lang)]);
  const jb = lastOf(['job_picked', 'job_switched']);
  if (jb?.data?.job) facts.push([t('Job'), `${jb.data.job.number ? `${jb.data.job.number} · ` : ''}${pick(jb.data.job.role, lang)}, ${pick(jb.data.job.area, lang)}`]);
  const py = last('pay');
  if (py) facts.push([t('Expected pay'), inr(py.data.value)]);
  const jn = last('join');
  if (jn) facts.push([t('Can join'), joinText(jn.data.key, L)]);
  const pool = last('pool');
  if (pool) facts.push([t('Other jobs'), pool.data.consent ? t('yes') : t('no')]);

  const must = new Map();
  for (const e of events) if (e.type === 'must') must.set(e.data.key, e);
  const fit = last('fit');
  const intent = last('intent');
  const out = lastOf(['outcome', 'lead_result']);
  const moments = events.filter(isMoment);

  return (
    <aside className="live-panel card" aria-label={t('Decisions')}>
      <h2>{t('Decisions')}</h2>
      <section>
        <h3>{t('What the caller told us')}</h3>
        {facts.length ? <dl className="live-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p className="live-panel-empty">{t('Fills in as the caller answers.')}</p>}
      </section>

      <section>
        <h3>{t('Must-haves, checked by code')}</h3>
        {must.size ? (
          <ul className="live-must">
            {[...must.values()].map((e) => {
              const d = e.data;
              const name = L.must[d.key] || d.key;
              const why = d.key === 'distance' && d.km != null ? t('{km} km from {area}, limit {max} km', { km: d.km, area: pick(d.area, lang), max: d.max }) : d.key === 'age' && d.value ? String(d.value) : d.preferred ? t('Preferred') : '';
              return (
                <li key={d.key} className={d.pass ? 'ok' : d.preferred ? 'soft' : 'no'}>
                  <button type="button" onClick={() => onJump(e.seq)}>
                    <span className="mark">{d.pass ? <Check size={14} /> : <X size={14} />}</span>
                    <span><b>{name}</b>{why && <span className="why">{why}</span>}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="live-panel-empty">{t('Checked one by one once a job is picked.')}</p>}
      </section>

      <section>
        <h3>{t('Scores, computed by code')}</h3>
        <div className="live-scores">
          <div><span className="num">{fit?.data?.pct != null ? `${fit.data.pct}%` : '–'}</span><span>{t('Fit')}</span></div>
          <div><span className="num">{intent?.data?.pct != null ? `${intent.data.pct}%` : '–'}</span><span>{t('Intent')}</span></div>
        </div>
        {intent ? (
          <div className="chips">{(intent.data.signals || []).map((s) => <span key={s.key} className={`chip ${s.met ? 'ok' : 'no'}`}>{s.met ? <Check size={12} /> : <X size={12} />}{L.signal[s.key] || s.key}</span>)}</div>
        ) : <p className="live-panel-empty">{t('Computed when the call ends. The model never sets them.')}</p>}
      </section>

      <section>
        <h3>{t('Moments to point at')}</h3>
        {moments.length ? (
          <ul className="live-moments">
            {moments.map((e) => <li key={e.seq}><button type="button" onClick={() => onJump(e.seq)}><time>{time(e.at)}</time><span>{describe(e, t, L).text}</span></button></li>)}
          </ul>
        ) : <p className="live-panel-empty">{t('A changed answer, a question for the agency, or the model failing shows up here.')}</p>}
      </section>
    </aside>
  );
}

export default function LiveEngine() {
  return <Shell><LiveEngineInner /></Shell>;
}

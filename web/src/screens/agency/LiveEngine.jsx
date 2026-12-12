// Live engine: every call of this agency as the engine works through it, event by event (server-sent
// events from /api/admin/live, server/live.js). Shows what was heard, what the model proposed and what
// the guardrails rejected, what the rules understood, each must-have decision with its evidence, and
// the scores, which code computes at the end of the call.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Trash2 } from 'lucide-react';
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
    outcome: { fit: t('Shortlisted'), not_fit: t('Not fit'), review: t('Needs review'), callback: t('Call back'), rematched: t('Matched to another job'), confirmed: t('Said yes'), not_available: t('Not available'), not_applied: t('Did not apply'), human: t('Wants a person'), unclear: t('Unclear') },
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
      return { text: (d.lines || []).map((l) => l.text).join(' '), sub: lang === 'en' ? null : (d.lines || []).map((l) => l.en).filter(Boolean).join(' '), chips: (d.lines || []).some((l) => l.agent === 'answer') ? [t('Answer from the job record')] : [], quote: true };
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
    case 'rule':
      if (!d.understood) return { text: t('Rules could not understand this answer. Asking again in simpler words.') };
      return { text: d.by === 'ai' ? t('Answer taken: {value}', { value: String(d.value) }) : t('Rules understood: {value}', { value: String(d.value) }), chips: d.confidence != null ? [t('confidence {n}%', { n: Math.round(d.confidence * 100) })] : [] };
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

function LiveEngineInner() {
  const t = useT();
  const L = useLabels(t);
  const agency = useAgency();
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [paused, setPaused] = useState(false);
  const [callId, setCallId] = useState(null);
  const [showSteps, setShowSteps] = useState(false);
  const held = useRef([]);
  const pausedRef = useRef(false);
  const seen = useRef(new Set());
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
    setEvents([]);
    setCallId(null);
  };

  // The calls in the log, newest first.
  const calls = useMemo(() => {
    const by = new Map();
    for (const e of events) {
      const c = by.get(e.call.id) || { id: e.call.id, kind: e.call.kind, name: '', phone: e.call.phone, first: e.at, last: e.at, n: 0, ended: false, outcome: null };
      c.name = e.call.name || c.name;
      c.last = e.at;
      c.n += 1;
      if (ENDS.has(e.type)) { c.ended = true; c.outcome = e.data?.outcome || null; }
      by.set(e.call.id, c);
    }
    return [...by.values()].sort((a, b) => b.first - a.first);
  }, [events]);

  const shown = events.filter((e) => (!callId || e.call.id === callId) && (showSteps || e.type !== 'step'));
  const counts = useMemo(() => ({
    fallback: events.filter((e) => e.type === 'fallback').length,
    rejected: events.filter((e) => e.type === 'ai').reduce((n, e) => n + (e.data?.rejected?.length || 0) + (e.data?.reply === 'blocked' ? 1 : 0), 0),
    checks: events.filter((e) => e.type === 'must').length,
  }), [events]);

  useEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown.length, callId]);
  const onScroll = () => {
    const el = box.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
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

      <div className="live-legend" aria-label={t('What the tags mean')}>
        <span><b className="tag tag-rem">HEARD</b>{t('what the worker said')}</span>
        <span><b className="tag tag-pen">AI</b>{t('what the model proposed')}</span>
        <span><b className="tag tag-rem">RULES</b>{t('what the rules understood')}</span>
        <span><b className="tag tag-fit">CHECK</b>{t('a must-have decided by code')}</span>
        <span><b className="tag tag-code">CODE</b>{t('scores computed by code')}</span>
        <span><b className="tag tag-rev">FALLBACK</b>{t('model failed, rules took over')}</span>
      </div>

      <div className="live">
        <aside className="live-calls card">
          <button type="button" className={`live-call ${!callId ? 'on' : ''}`} onClick={() => setCallId(null)}>
            <b>{t('All calls')}</b>
            <span className="sub">{t('{n} events', { n: events.length })} · {t('{n} checks', { n: counts.checks })} · {t('{n} fallbacks', { n: counts.fallback })} · {t('{n} blocked by guardrails', { n: counts.rejected })}</span>
          </button>
          {calls.map((c) => (
            <button type="button" key={c.id} className={`live-call ${callId === c.id ? 'on' : ''}`} onClick={() => setCallId(callId === c.id ? null : c.id)}>
              <span className="live-call-top"><b>{callName(c)}</b>{!c.ended ? <span className="pill-live"><span className="dot" />{t('On call')}</span> : c.outcome && <span className="pill-end">{L.outcome[c.outcome] || c.outcome}</span>}</span>
              <span className="sub">{kindLabel[c.kind] || c.kind} · {time(c.first)} · {t('{n} events', { n: c.n })}</span>
            </button>
          ))}
        </aside>

        <section className="live-log card" ref={box} onScroll={onScroll} aria-live="polite">
          {!shown.length && (
            <div className="live-empty">
              <b>{t('Waiting for a call')}</b>
              <p>{t('Call your hiring line, or try a call as a worker. Each step appears here as it happens.')}</p>
              {agency && <a className="link-accent" href={`/j/${agency.slug || 'quickstaff'}/${agency.tryJob || ''}`} target="_blank" rel="noreferrer">{t('Try a call as a worker')}</a>}
            </div>
          )}
          {shown.map((ev, i) => {
            const [tag, tone] = TAG[ev.type] || ['ENGINE', 'fit'];
            const d = describe(ev, t, L);
            const newCall = !callId && (i === 0 || shown[i - 1].call.id !== ev.call.id);
            return (
              <div key={ev.seq}>
                {newCall && <div className="live-sep"><span>{callName(calls.find((c) => c.id === ev.call.id) || { phone: ev.call.phone })}</span></div>}
                <div className={`live-ev ${tone === 'step' ? 'muted' : ''} ${d.good ? 'good' : ''} ${d.bad ? 'bad' : ''}`}>
                  <time>{time(ev.at)}</time>
                  <b className={`tag tag-${tone === 'step' ? 'rem' : tone}`}>{tag}</b>
                  <div className="what">
                    <div className={d.quote ? 'said' : ''}>{d.text}</div>
                    {d.sub && <div className="gloss">{d.sub}</div>}
                    {d.list?.length > 0 && <ol className="jobs">{d.list.map((x, k) => <li key={k}>{x}</li>)}</ol>}
                    {d.chips?.length > 0 && (
                      <div className="chips">{d.chips.map((c, k) => (typeof c === 'string' ? <span key={k} className="chip">{c}</span> : <span key={k} className={`chip ${c.ok ? 'ok' : 'no'}`}>{c.ok ? '✓ ' : '✕ '}{c.text}</span>))}</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      </div>
      <label className="live-steps"><input type="checkbox" checked={showSteps} onChange={(e) => setShowSteps(e.target.checked)} /> {t('Show each step change')}</label>
    </>
  );
}

export default function LiveEngine() {
  return <Shell><LiveEngineInner /></Shell>;
}

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Plus, Trash2 } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, useAgency } from './Shell.jsx';
import { useT } from './lang.jsx';
import { TranslitField, TypingLang } from './TranslitField.jsx';
import RolePicker from './RolePicker.jsx';
import ConfirmDialog from './ConfirmDialog.jsx';

const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const LANGS = [['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']];

// Labels here are English keys; they are passed through t() when shown.
// What the guard agency owner told us: the kind of site decides the usual hours, PF and days off.
// The role now picks the kind of site (no separate question); everything stays editable under
// "Hours and benefits". A role not listed here (one an agency added) gets the company terms.
const SITES = {
  society: { days_month: 30, weekly_off: false, pf: false, esic: false, insurance: false },
  company: { days_month: 26, weekly_off: true, pf: true, esic: true, insurance: true },
  shop: { days_month: 26, weekly_off: true, pf: false, esic: false, insurance: false },
};
const SITE_OF = {
  security_guard: 'society', security_supervisor: 'society', housekeeping: 'society', gardener: 'society',
  picker: 'company', packer: 'company', loader: 'company', delivery_rider: 'company', bouncer: 'company',
  waiter: 'shop', banquet_server: 'shop', kitchen_helper: 'shop', cook: 'shop', shop_helper: 'shop', barber: 'shop', plumber: 'shop', electrician: 'shop', carpenter: 'shop',
};
const DURATIONS = [['permanent', 'Permanent'], ['temporary', 'Short-term'], ['event', 'One event']];
const BENEFITS = [['pf', 'PF'], ['esic', 'ESIC'], ['insurance', 'Insurance'], ['room', 'Room to stay'], ['food', 'Food'], ['overtime_paid', 'Overtime paid']];
const LEVELS = [[true, 'Must'], ['preferred', 'Nice to have'], [false, 'Off']];
const MAX_Q = 3; // role questions on one call; each adds about 20 seconds

const BLANK = {
  role_key: 'security_guard', client: 'Silver Oak Society', area_key: 'wakad', openings: 5,
  duration: 'permanent', start_date: '', end_date: '',
  pay: 16000, pay_unit: 'month', shift_type: 'night', shift_start: '20:00', shift_end: '08:00', days_month: 26, weekly_off: true,
  pf: true, esic: false, insurance: false, room: false, food: false, overtime_paid: false,
  max_km: 10, age_min: 18, age_max: '',
  must: { distance: true, shift: true, aadhaar: true, age: true, read: false, police: false },
  question_ids: [], interview_at: '', slots: ['mon 11:00', 'tue 11:00'], languages: ['mr', 'hi', 'en'],
};

// A translated sentence with form inputs in it, so word order follows the language:
// withInputs(t('Age {min} to {max}', MARK('min', 'max')), { min: <input />, max: <input /> }).
const MARK = (...names) => Object.fromEntries(names.map((n) => [n, `\u0001${n}\u0001`]));
const withInputs = (text, inputs) => text.split(/\u0001(\w+)\u0001/).map((p, i) => (i % 2 ? <span key={i} style={{ display: 'contents' }}>{inputs[p]}</span> : p));

const addHours = (hhmm, h) => {
  const [a, b] = hhmm.split(':').map(Number);
  return `${String((a + h) % 24).padStart(2, '0')}:${String(b).padStart(2, '0')}`;
};
const hoursBetween = (from, to) => {
  const m = (x) => { const [a, b] = x.split(':').map(Number); return a * 60 + b; };
  return Math.round((((m(to) - m(from)) % 1440) + 1440) % 1440 / 60) || 12;
};

/** One line of "More details": what is set now, opens to change it. */
const Chev = () => <ChevronDown className="sheet-chev" size={18} strokeWidth={2} aria-hidden="true" />;

function More({ title, summary, children }) {
  const t = useT();
  return (
    <details className="more-row">
      <summary><span className="k">{title}</span><span className="v">{summary}</span><span className="chg">{t('Change')}</span></summary>
      <div className="more-body">{children}</div>
    </details>
  );
}

function Seg({ value, options, onChange, label, fit = true }) {
  // options: [value, label already in the admin's language]
  return (
    <div className={`seg ${fit ? 'seg-fit' : ''}`} role="group" aria-label={label} style={{ marginBottom: 0 }}>
      {options.map(([k, l]) => <button key={String(k)} type="button" data-k={String(k)} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

function Inner() {
  const t = useT();
  const L = t.lang;
  const agency = useAgency();
  const navigate = useNavigate();
  const [roles, setRoles] = useState([]);
  const [areas, setAreas] = useState([]);
  const [f, setF] = useState(BLANK);
  const [listing, setListing] = useState('');
  const [showListing, setShowListing] = useState(false);
  const [found, setFound] = useState(null);
  const [lang, setLang] = useState('mr');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nextNo, setNextNo] = useState('');
  const [newQ, setNewQ] = useState('');
  const [addingQ, setAddingQ] = useState(false);
  const [delQ, setDelQ] = useState(null);

  useEffect(() => {
    api.get('/admin/roles').then(setRoles).catch(() => {});
    api.get('/areas').then(setAreas).catch(() => {});
    api.get('/admin/jobs').then((all) => {
      const mine = all.filter((j) => j.agencyId === (agency?.id || 'quickstaff')).map((j) => Number(j.number)).filter(Boolean);
      setNextNo(String(Math.max(100, ...mine) + 1));
    }).catch(() => {});
  }, [agency]);
  useEffect(() => {
    api.get(`/admin/preview?role=${f.role_key}&area=${f.area_key}&lang=${lang}`).then((p) => setPreview(p.text)).catch(() => setPreview(''));
  }, [f.role_key, f.area_key, lang]);

  const put = (patch) => setF((x) => ({ ...x, ...patch }));
  const set = (k) => (e) => put({ [k]: e.target.value });
  const role = roles.find((r) => r.key === f.role_key);
  const areaName = useMemo(() => areas.find((a) => a.key === f.area_key)?.en || '', [areas, f.area_key]); // English: goes into the saved address
  const areaShown = useMemo(() => { const a = areas.find((x) => x.key === f.area_key); return a ? (a[L] || a.en) : ''; }, [areas, f.area_key, L]);
  const nameOf = (r) => r.name?.[L] || r.name?.en;
  const qText = (q) => q?.[L] || q?.en;
  const siteOf = (key) => SITE_OF[key] || 'company';
  // A role brings its usual pay and shift, and the usual days off and benefits for where it works.
  const pickRole = (key, list = roles) => {
    const d = list.find((r) => r.key === key)?.defaults || {};
    const site = SITES[siteOf(key)];
    put({
      role_key: key, question_ids: [], pay: d.pay ?? f.pay, pay_unit: d.pay_unit || 'month', shift_type: d.shift_type || f.shift_type, shift_start: d.shift_start || f.shift_start, shift_end: d.shift_end || f.shift_end,
      days_month: site.days_month, weekly_off: site.weekly_off, pf: d.pf ?? site.pf, esic: site.esic, insurance: site.insurance,
    });
  };
  const addRole = async (name) => {
    try {
      const r = await api.post('/admin/roles', { name });
      const list = roles.some((x) => x.key === r.key) ? roles : [...roles, r];
      setRoles(list);
      pickRole(r.key, list);
      return r;
    } catch (e) { setError(e.message); return null; }
  };
  const pickShift = (type) => {
    const hours = hoursBetween(f.shift_start, f.shift_end);
    const start = type === 'night' ? '20:00' : (siteOf(f.role_key) === 'shop' ? '10:00' : '09:00');
    put({ shift_type: type, shift_start: start, shift_end: addHours(start, hours) });
  };
  const setMust = (k, v) => setF((x) => ({ ...x, must: { ...x.must, [k]: v } }));
  const questions = role?.questions || [];
  const chosenQ = f.question_ids.length ? f.question_ids : questions.slice(0, 1).map((q) => q.id);
  const toggleQ = (id) => setF((x) => {
    const cur = x.question_ids.length ? x.question_ids : questions.slice(0, 1).map((q) => q.id);
    if (!cur.includes(id) && cur.length >= MAX_Q) return x; // untick one first
    const next = cur.includes(id) ? cur.filter((q) => q !== id) : [...cur, id];
    return { ...x, question_ids: next };
  });

  // The agency's own question for this role: saved with the role, ticked when there is room.
  const addQuestion = async () => {
    const text = newQ.trim();
    if (text.length < 5 || addingQ) return;
    setAddingQ(true); setError('');
    try {
      const q = await api.post(`/admin/roles/${f.role_key}/questions`, { text });
      setRoles((list) => list.map((r) => (r.key === f.role_key && !r.questions.some((x) => x.id === q.id) ? { ...r, questions: [...r.questions, q] } : r)));
      setF((x) => {
        const cur = x.question_ids.length ? x.question_ids : questions.slice(0, 1).map((y) => y.id);
        return cur.includes(q.id) || cur.length >= MAX_Q ? x : { ...x, question_ids: [...cur, q.id] };
      });
      setNewQ('');
    } catch (e) { setError(e.message); }
    setAddingQ(false);
  };

  // Deletes a question this agency added. Jobs already posted with it keep asking it.
  const deleteQuestion = async () => {
    const q = delQ;
    setDelQ(null);
    if (!q) return;
    setError('');
    try {
      await api.del(`/admin/roles/${f.role_key}/questions/${q.id}`);
      setRoles((list) => list.map((r) => (r.key === f.role_key ? { ...r, questions: r.questions.filter((x) => x.id !== q.id) } : r)));
      setF((x) => ({ ...x, question_ids: x.question_ids.filter((id) => id !== q.id) }));
    } catch (e) { setError(e.message); }
  };

  const fill = async () => {
    setError('');
    if (!listing.trim()) return setError(t('Paste a listing first'));
    try {
      const p = await api.post('/admin/parse-listing', { text: listing });
      setFound(p.found);
      setF((x) => {
        const n = { ...x };
        for (const k of ['role_key', 'area_key', 'pay', 'shift_type', 'shift_start', 'shift_end', 'days_month', 'age_min', 'age_max', 'max_km', 'openings', 'client', 'pf']) if (p[k] !== undefined) n[k] = p[k];
        if (!n.interview_at && agency) n.interview_at = `${agency.name} office`;
        return n;
      });
    } catch (e) { setError(e.message); }
  };

  const shortTerm = f.duration !== 'permanent';
  const publish = async () => {
    setBusy(true); setError('');
    try {
      const body = {
        site_type: siteOf(f.role_key), role_key: f.role_key, area_key: f.area_key, client: f.client, address: f.client ? `${f.client}, ${areaName}` : '', interview_at: f.interview_at,
        duration: f.duration, start_date: shortTerm ? f.start_date : null, end_date: shortTerm ? (f.duration === 'event' ? f.start_date : f.end_date) : null,
        shift_type: f.shift_type, shift_start: f.shift_start, shift_end: f.shift_end, pay: Number(f.pay), pay_unit: f.pay_unit,
        days_month: Number(f.days_month) || null, weekly_off: f.weekly_off,
        pf: !!f.pf, esic: !!f.esic, insurance: !!f.insurance, room: !!f.room, food: !!f.food, overtime_paid: !!f.overtime_paid,
        openings: Number(f.openings), max_km: Number(f.max_km), age_min: Number(f.age_min), age_max: f.age_max ? Number(f.age_max) : null,
        languages: f.languages, slots: f.slots, work_days: DAYS.slice(0, f.weekly_off ? 6 : 7).map(([d]) => d),
        must_haves: f.must, question_ids: chosenQ, listing,
      };
      const r = await api.post('/admin/jobs', body);
      navigate(`/admin/jobs/${r.id}/share`, { replace: true });
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const slot = (i) => f.slots[i] || '';
  const setSlot = (i, part, v) => setF((x) => {
    const slots = [...x.slots];
    const [d, tm] = (slots[i] || 'mon 11:00').split(' ');
    slots[i] = part === 'd' ? `${v} ${tm}` : `${d} ${v}`;
    return { ...x, slots };
  });

  // What the call will ask, in order, with a rough time: the agency sees the call stays short.
  const REQS = [
    ['distance', areaShown ? t('Lives within {km} km of {area}', { km: f.max_km, area: areaShown }) : t('Lives within {km} km of the site', { km: f.max_km }), t('Where do you live?')],
    ['shift', t(f.shift_type === 'night' ? 'Can do the night shift, {from} to {to}' : 'Can do the day shift, {from} to {to}', { from: f.shift_start, to: f.shift_end }), t(f.shift_type === 'night' ? 'Night shift, {from} to {to}. Is that okay?' : 'Day shift, {from} to {to}. Is that okay?', { from: f.shift_start, to: f.shift_end })],
    ['aadhaar', t('Has an Aadhaar card'), t('Do you have an Aadhaar card?')],
    ['age', f.age_max ? t('Age {min} to {max}', { min: f.age_min, max: f.age_max }) : t('Age {min} or more', { min: f.age_min }), t('How old are you?')],
    ['read', t('Can read Hindi, Marathi or English'), t('Can you read?')],
    ['police', t('Will do police verification'), t('Will you get police verification done?')],
  ];
  const asked = REQS.filter(([k]) => f.must[k] !== false);
  const callSteps = [
    [t('Greeting: the call is recorded, and Kaamyab never asks for money'), 25],
    [t('Language, name and area'), 25],
    [t('The work they want, then this job'), 35],
    ...(shortTerm ? [[t('Free on the dates?'), 10]] : []),
    ...asked.filter(([k]) => k !== 'distance').map(([k, , q]) => [q, 10]),
    ...chosenQ.map((id) => { const q = questions.find((x) => x.id === id); return [qText(q) || t('Role question'), 20, !!q?.agency]; }),
    [t('Expected pay and joining date'), 20],
    [t('Open to other kinds of work?'), 10],
    [t('Read-back of pay, shift and the no-fee promise'), 25],
    [t('Permission to call about other jobs, then an interview slot'), 15],
  ];
  const secs = callSteps.reduce((n, [, s]) => n + s, 0);
  const opts = (list) => list.map(([k, l]) => [k, t(l)]);

  return (
    <>
      <div className="ag-head">
        <div><h1>{t('Post a job')}</h1><p>{t('Describe the job once. Kaamyab interviews every caller against it.')}</p></div>
        <div className="actions">
          <button className="btn btn-white" onClick={() => setShowListing((v) => !v)}>{t('Paste a listing')}</button>
          <button className="btn btn-white" onClick={() => navigate('/admin/jobs')}>{t('Cancel')}</button>
          <button className="btn btn-accent" onClick={publish} disabled={busy}>{busy ? t('Publishing') : t('Publish job {n}', { n: nextNo })}</button>
        </div>
      </div>
      <ErrorBox error={error} onClear={() => setError('')} />
      <TypingLang>
      <div className="grid-2">
        <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
          {showListing && (
            <section className="card card-pad">
              <div className="fld"><label htmlFor="listing">{t('Paste a listing from Apna, Job Hai, WhatsApp or your notes')}</label><TranslitField as="textarea" id="listing" value={listing} onChange={(e) => setListing(e.target.value)} placeholder={t('Security Guard required for residential society in Wakad. Salary 16500 per month. 12 hrs night duty, 26 days. Age 21-45.')} /></div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
                <button className="btn btn-white" onClick={fill}>{t('Fill in the form')}</button>
                <span className="hint-line">{found ? <span className="found">{t('Filled {n} fields. Check them below', { n: found.length })}</span> : t('Check the fields after it fills them')}</span>
              </div>
            </section>
          )}

          <section className="card sheet" aria-label={t('Job details')}>
            <details className="sheet-sec" open>
              <summary className="sheet-head"><h2>{t('The job')}</h2><Chev /></summary>
            <div className="job-form">
              <div className="fld"><label htmlFor="role">{t('Role')}</label>
                <RolePicker roles={roles} value={f.role_key} onPick={(k) => pickRole(k)} onAdd={addRole} />
                {role?.custom && <div className="field-hint">{t('New role. Callers hear it as {hi} (Hindi) and {mr} (Marathi).', { hi: role.name.hi, mr: role.name.mr })}</div>}
              </div>
              <div className="fld"><label htmlFor="area">{t('Area')}</label><select id="area" value={f.area_key} onChange={set('area_key')}>{areas.map((a) => <option key={a.key} value={a.key}>{a[L] || a.en}</option>)}</select></div>
              <div className="fld"><label htmlFor="pay">{t('Pay (₹, in hand)')}</label><input id="pay" inputMode="numeric" value={f.pay} onChange={set('pay')} /></div>
              <div className="fld"><label>{t('Paid')}</label><Seg label={t('Paid per')} value={f.pay_unit} options={[['month', t('Per month')], ['day', t('Per day')]]} onChange={(v) => put({ pay_unit: v })} /></div>
              <div className="fld"><label>{t('Shift')}</label><Seg label={t('Shift')} value={f.shift_type} options={[['day', t('Day')], ['night', t('Night')]]} onChange={pickShift} /></div>
              <div className="fld"><label htmlFor="ss">{t('Timing')}</label>
                <div className="shift-row">
                  <input id="ss" aria-label={t('Starts')} type="time" value={f.shift_start} onChange={set('shift_start')} />
                  <span className="to">{t('to')}</span>
                  <input aria-label={t('Ends')} type="time" value={f.shift_end} onChange={set('shift_end')} />
                </div>
              </div>
              <div className="fld"><label htmlFor="open">{t('People needed')}</label><input id="open" inputMode="numeric" value={f.openings} onChange={set('openings')} /></div>
              <div className="fld"><label>{t('Duration')}</label><Seg label={t('Duration')} value={f.duration} options={opts(DURATIONS)} onChange={(v) => put({ duration: v })} /></div>
              {shortTerm && <div className="fld"><label htmlFor="from">{f.duration === 'event' ? t('Date') : t('From')}</label><input id="from" type="date" value={f.start_date} onChange={set('start_date')} /></div>}
              {f.duration === 'temporary' && <div className="fld"><label htmlFor="to">{t('To')}</label><input id="to" type="date" value={f.end_date} onChange={set('end_date')} /></div>}
            </div>
            {shortTerm && <p className="card-sub" style={{ margin: '12px 0 0' }}>{t('The call asks every caller if they are free on these dates. A no means not fit.')}</p>}
            </details>

            <details className="sheet-sec" open>
              <summary className="sheet-head">
                <h2>{t('Requirements')}</h2>
                <span className="sheet-sum">{t('{n} must', { n: asked.filter(([k]) => f.must[k] === true).length })}</span>
                <Chev />
                <p>{t('Yes-or-no checks on every call. A "no" to a Must means the caller is not a fit.')}</p>
              </summary>
            <ul className="must-list">
                {REQS.map(([k, label]) => (
                  <li key={k} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {k === 'distance' ? withInputs(t('Lives within {km} km of {area}', { ...MARK('km'), area: areaShown }), { km: <input aria-label={t('Kilometres')} className="mono num-in" value={f.max_km} onChange={set('max_km')} /> })
                        : k === 'age' ? withInputs(t('Age {min} to {max}', MARK('min', 'max')), {
                          min: <input aria-label={t('Minimum age')} className="mono num-in" value={f.age_min} onChange={set('age_min')} />,
                          max: <input aria-label={t('Maximum age')} className="mono num-in" value={f.age_max} onChange={set('age_max')} placeholder={t('any')} />,
                        })
                          : label}
                    </span>
                    <Seg fit={false} label={t('{label}: must, preferred or off', { label })} value={f.must[k]} options={opts(LEVELS)} onChange={(v) => setMust(k, v)} />
                  </li>
                ))}
              </ul>
            </details>

            <details className="sheet-sec" open>
              <summary className="sheet-head">
                <h2>{t('Your questions')}</h2>
                <Chev />
                <p>{t("Open questions the caller answers in their own words. You read the answers; they never rule anyone out.")}</p>
              </summary>
            <ul className="q-list">
              {questions.map((q) => {
                const on = chosenQ.includes(q.id);
                const full = !on && chosenQ.length >= MAX_Q;
                return (
                  <li key={q.id} className="q-item">
                    <button type="button" className="q-opt" aria-pressed={on} disabled={full} title={full ? t('Untick one to pick this; a call asks at most 3') : undefined} onClick={() => toggleQ(q.id)}>
                      <span className="q-check" aria-hidden="true">{on && <Check size={15} strokeWidth={3} />}</span>
                      <span className="q-text">{qText(q)}</span>
                      {q.agency && <span className="q-tag">{t('Added by you')}</span>}
                    </button>
                    {q.agency && <button type="button" className="q-trash" aria-label={t('Delete this question?')} onClick={() => setDelQ(q)}><Trash2 size={17} strokeWidth={1.8} /></button>}
                  </li>
                );
              })}
            </ul>
            <div className="q-new">
              <Plus size={18} strokeWidth={2} aria-hidden="true" />
              <TranslitField id="newq" aria-label={t('Add your own question')} value={newQ} onChange={(e) => setNewQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addQuestion(); } }} placeholder={t('Add a question, for example: Can you drive a two-wheeler?')} maxLength={200} />
              <button type="button" className="btn btn-primary btn-sm" disabled={addingQ || newQ.trim().length < 5} onClick={addQuestion}>{addingQ ? t('Adding…') : t('Add')}</button>
            </div>
            </details>

            <details className="sheet-sec sheet-more" open>
              <summary className="sheet-head"><h2>{t('Other details')}</h2><Chev /><p>{t('Already set for this role. Open one only to change it.')}</p></summary>
            <More title={t('Hours and benefits')} summary={[t('{n} days a month', { n: f.days_month || '–' }), f.weekly_off ? t('weekly off') : t('no weekly off'), BENEFITS.filter(([k]) => f[k]).map(([, l]) => t(l)).join(', ') || t('no benefits')].join(' · ')}>
              <div className="fgrid">
                <div className="fld"><label htmlFor="days">{t('Working days a month')}</label><input id="days" inputMode="numeric" value={f.days_month} onChange={set('days_month')} /></div>
                <div className="fld"><label>{t('Weekly off')}</label><Seg label={t('Weekly off')} value={f.weekly_off} options={[[true, t('Yes')], [false, t('No')]]} onChange={(v) => put({ weekly_off: v })} /></div>
              </div>
              <div className="fld" style={{ marginTop: 14 }}><label>{t('Comes with')}</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {BENEFITS.map(([k, l]) => <button key={k} type="button" className="chip-toggle" aria-pressed={!!f[k]} onClick={() => put({ [k]: !f[k] })}>{t(l)}</button>)}
                </div>
              </div>
              <p className="card-sub" style={{ margin: '12px 0 0' }}>{t('Callers often ask about days off, PF, food and a room. The call answers from what you set here.')}</p>
            </More>
            <More title={t('Interview')} summary={[f.interview_at || (agency?.name ? t('{name} office', { name: agency.name }) : t('Agency office')), f.slots.map((x) => { const [d, tm] = x.split(' '); return `${t(DAYS.find(([k]) => k === d)?.[1] || d)} ${tm}`; }).join(', ')].join(' · ')}>
              <div className="fgrid">
                <div className="fld"><label htmlFor="iat">{t('Interview at')}</label><TranslitField id="iat" value={f.interview_at} onChange={set('interview_at')} placeholder={agency?.name ? t('{name} office', { name: agency.name }) : t('Agency office')} /></div>
                <div className="fld" style={{ gridColumn: 'span 2' }}><label>{t('Interview times offered on the call')}</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr auto 1fr 1fr', gap: 8, alignItems: 'center' }}>
                    {[0, 1].map((i) => (
                      <span key={i} style={{ display: 'contents' }}>
                        <span className="card-sub" style={{ margin: 0 }}>{i ? t('Or') : t('First')}</span>
                        <select aria-label={t('Slot {n} day', { n: i + 1 })} value={slot(i).split(' ')[0] || 'mon'} onChange={(e) => setSlot(i, 'd', e.target.value)}>{DAYS.map(([d, l]) => <option key={d} value={d}>{t(l)}</option>)}</select>
                        <input aria-label={t('Slot {n} time', { n: i + 1 })} type="time" value={slot(i).split(' ')[1] || '11:00'} onChange={(e) => setSlot(i, 't', e.target.value)} />
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </More>
            <More title={t('Call languages')} summary={LANGS.filter(([k]) => f.languages.includes(k)).map(([, l]) => l).join(', ') || '–'}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {LANGS.map(([k, l]) => (
                  <button key={k} type="button" className="chip-toggle" aria-pressed={f.languages.includes(k)} onClick={() => setF((x) => ({ ...x, languages: x.languages.includes(k) ? x.languages.filter((y) => y !== k) : [...x.languages, k] }))}>{l}</button>
                ))}
              </div>
            </More>
            <More title={t('Client (optional)')} summary={f.client || t('Not added')}>
              <div className="fld"><label htmlFor="client">{t('Client')}</label><TranslitField id="client" value={f.client} onChange={set('client')} placeholder="Green Acres Society" /></div>
            </More>
            </details>
          </section>
        </div>

        <div style={{ display: 'grid', gap: 20, alignContent: 'start', position: 'sticky', top: 24 }}>
          <section className="card card-pad call-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2>{t('What Kaamyab asks every caller')}</h2><span className="dur-pill">{t('About {m} min per call', { m: Math.max(1, Math.round(secs / 30) / 2) })}</span>
            </div>
            <ol className="steps-list">{callSteps.map(([step, , own]) => <li key={step} className={own ? 'own' : ''}><span>{step}{own && <span className="q-tag">{t('Your question')}</span>}</span></li>)}</ol>
            <p className="card-sub" style={{ lineHeight: 1.6, marginTop: 10 }}>{t("Callers can ask about the job at any point. Kaamyab answers only from this job's details, and flags anything else for you.")}</p>
          </section>
          <section className="card card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2>{t('What callers hear first')}</h2>{nextNo && <span className="num-tag">{nextNo}</span>}</div>
            <div className="seg" style={{ marginTop: 14 }} role="group" aria-label={t('Language')}>{LANGS.map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}</div>
            <p lang={lang} style={{ fontSize: 17, lineHeight: 1.55, margin: '4px 0 0' }}>{preview}</p>
          </section>
        </div>
      </div>
      </TypingLang>
      <ConfirmDialog
        open={!!delQ}
        title={t('Delete this question?')}
        body={delQ ? `"${qText(delQ)}" ${t('will no longer be offered for new jobs. Jobs already posted with it keep asking it.')}` : ''}
        confirmLabel={t('Delete')}
        onConfirm={deleteQuestion}
        onCancel={() => setDelQ(null)}
      />
    </>
  );
}

export default function NewJobV3() {
  return <Shell><Inner /></Shell>;
}

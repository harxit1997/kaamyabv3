import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import Shell, { ErrorBox, useAgency } from './Shell.jsx';
import { useT } from './lang.jsx';
import { TranslitField, TypingLang } from './TranslitField.jsx';

const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const LANGS = [['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']];

// Labels here are English keys; they are passed through t() when shown.
// What the guard agency owner told us: the kind of site decides the usual hours, PF and days off.
const SITES = [
  { key: 'society', label: 'Society or construction', hint: '12 hours, no PF, no weekly off', set: { days_month: 30, weekly_off: false, pf: false, esic: false, insurance: false, hours: 12 } },
  { key: 'company', label: 'Company, IT park or factory', hint: '8 hours, PF and ESIC, weekly off', set: { days_month: 26, weekly_off: true, pf: true, esic: true, insurance: true, hours: 8 } },
  { key: 'shop', label: 'Shop, hotel or cafe', hint: 'Day shift, weekly off', set: { days_month: 26, weekly_off: true, pf: false, esic: false, insurance: false, hours: 11 } },
];
const DURATIONS = [['permanent', 'Permanent'], ['temporary', 'Short-term'], ['event', 'One event']];
const BENEFITS = [['pf', 'PF'], ['esic', 'ESIC'], ['insurance', 'Insurance'], ['room', 'Room to stay'], ['food', 'Food'], ['overtime_paid', 'Overtime paid']];
const LEVELS = [[true, 'Must'], ['preferred', 'Preferred'], [false, 'Off']];

const BLANK = {
  site_type: 'society', role_key: 'security_guard', client: '', area_key: 'wakad', openings: 5,
  duration: 'permanent', start_date: '', end_date: '',
  pay: 16000, pay_unit: 'month', shift_type: 'night', shift_start: '20:00', shift_end: '08:00', days_month: 30, weekly_off: false,
  pf: false, esic: false, insurance: false, room: false, food: false, overtime_paid: false,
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

  useEffect(() => {
    api.get('/roles').then(setRoles).catch(() => {});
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
  const general = roles.filter((r) => r.name?.en && !r.trade);
  const trades = roles.filter((r) => r.name?.en && r.trade);

  const pickSite = (key) => {
    const s = SITES.find((x) => x.key === key).set;
    setF((x) => ({ ...x, site_type: key, days_month: s.days_month, weekly_off: s.weekly_off, pf: s.pf, esic: s.esic, insurance: s.insurance, shift_end: addHours(x.shift_start, s.hours) }));
  };
  const pickRole = (key) => {
    const d = roles.find((r) => r.key === key)?.defaults || {};
    put({ role_key: key, question_ids: [], pay: d.pay ?? f.pay, pay_unit: d.pay_unit || 'month', shift_type: d.shift_type || f.shift_type, shift_start: d.shift_start || f.shift_start, shift_end: d.shift_end || f.shift_end });
  };
  const pickShift = (type) => {
    const hours = SITES.find((x) => x.key === f.site_type)?.set.hours || 12;
    const start = type === 'night' ? '20:00' : (f.site_type === 'shop' ? '10:00' : '08:00');
    put({ shift_type: type, shift_start: start, shift_end: addHours(start, hours) });
  };
  const setMust = (k, v) => setF((x) => ({ ...x, must: { ...x.must, [k]: v } }));
  const questions = role?.questions || [];
  const chosenQ = f.question_ids.length ? f.question_ids : questions.slice(0, 1).map((q) => q.id);
  const toggleQ = (id) => setF((x) => {
    const cur = x.question_ids.length ? x.question_ids : questions.slice(0, 1).map((q) => q.id);
    const next = cur.includes(id) ? cur.filter((q) => q !== id) : [...cur, id].slice(-2);
    return { ...x, question_ids: next };
  });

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
        site_type: f.site_type, role_key: f.role_key, area_key: f.area_key, client: f.client, address: f.client ? `${f.client}, ${areaName}` : '', interview_at: f.interview_at,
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
    ['shift', t(f.shift_type === 'night' ? 'Can do the night shift, {from} to {to}' : 'Can do the day shift, {from} to {to}', { from: f.shift_start, to: f.shift_end }), t('This job is the ... shift. Is that okay?')],
    ['aadhaar', t('Has an Aadhaar card'), t('Do you have an Aadhaar card?')],
    ['age', f.age_max ? t('Age {min} to {max}', { min: f.age_min, max: f.age_max }) : t('Age {min} or more', { min: f.age_min }), t('How old are you?')],
    ['read', t('Can read Hindi, Marathi or English'), t('Can you read?')],
    ['police', t('Will do police verification'), t('Will you get police verification done?')],
  ];
  const asked = REQS.filter(([k]) => f.must[k] !== false);
  const callSteps = [
    [t('Greeting, no-fee line, language'), 25],
    [t('Name and area'), 25],
    [t('Kind of work, then picks this job'), 35],
    ...(shortTerm ? [[t('Free on the dates?'), 10]] : []),
    ...asked.filter(([k]) => k !== 'distance').map(([k, , q]) => [q, 10]),
    ...chosenQ.map((id) => [qText(questions.find((q) => q.id === id)) || t('Role question'), 20]),
    [t('Expected pay, and when they can start'), 20],
    [t('Would they do other work too?'), 10],
    [t('Read-back of their answers and the job terms'), 25],
    [t('Consent for other jobs, then the outcome'), 15],
  ];
  const secs = callSteps.reduce((n, [, s]) => n + s, 0);
  const opts = (list) => list.map(([k, l]) => [k, t(l)]);

  return (
    <>
      <div className="ag-head">
        <div><h1>{t('Post a job')}</h1><p>{t('Describe the work once. It goes on the hiring line, the job link and the worker app.')}</p></div>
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

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">1</span>{t('Where is the work')}</h2>
            <div className="fld"><label>{t('Kind of site')}</label>
              <Seg label={t('Kind of site')} value={f.site_type} options={SITES.map((s) => [s.key, t(s.label)])} onChange={pickSite} />
              <div className="card-sub" style={{ marginTop: 8 }}>{t('{hint}. You can change any of it below.', { hint: t(SITES.find((s) => s.key === f.site_type)?.hint || '') })}</div>
            </div>
            <div className="fgrid" style={{ marginTop: 16 }}>
              <div className="fld"><label htmlFor="role">{t('Role')}</label>
                <select id="role" value={f.role_key} onChange={(e) => pickRole(e.target.value)}>
                  <optgroup label={t('Staff')}>{general.map((r) => <option key={r.key} value={r.key}>{nameOf(r)}</option>)}</optgroup>
                  <optgroup label={t('Skilled trades')}>{trades.map((r) => <option key={r.key} value={r.key}>{nameOf(r)}</option>)}</optgroup>
                </select>
              </div>
              <div className="fld"><label htmlFor="client">{t('Client')}</label><TranslitField id="client" value={f.client} onChange={set('client')} placeholder="Green Acres Society" /></div>
              <div className="fld"><label htmlFor="area">{t('Area')}</label><select id="area" value={f.area_key} onChange={set('area_key')}>{areas.map((a) => <option key={a.key} value={a.key}>{a[L] || a.en}</option>)}</select></div>
            </div>
          </section>

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">2</span>{t('How long and how many')}</h2>
            <div className="fgrid">
              <div className="fld" style={{ gridColumn: 'span 2' }}><label>{t('Duration')}</label><Seg label={t('Duration')} value={f.duration} options={opts(DURATIONS)} onChange={(v) => put({ duration: v })} /></div>
              <div className="fld"><label htmlFor="open">{t('People needed')}</label><input id="open" inputMode="numeric" value={f.openings} onChange={set('openings')} /></div>
              {shortTerm && <div className="fld"><label htmlFor="from">{f.duration === 'event' ? t('Date') : t('From')}</label><input id="from" type="date" value={f.start_date} onChange={set('start_date')} /></div>}
              {f.duration === 'temporary' && <div className="fld"><label htmlFor="to">{t('To')}</label><input id="to" type="date" value={f.end_date} onChange={set('end_date')} /></div>}
            </div>
            {shortTerm && <p className="card-sub" style={{ margin: '10px 0 0' }}>{t('The call asks every caller if they are free on these dates. A no means not fit.')}</p>}
          </section>

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">3</span>{t('Pay and hours')}</h2>
            <div className="fgrid">
              <div className="fld"><label htmlFor="pay">{t('Pay (₹, in hand)')}</label><input id="pay" inputMode="numeric" value={f.pay} onChange={set('pay')} /></div>
              <div className="fld"><label>{t('Paid')}</label><Seg label={t('Paid per')} value={f.pay_unit} options={[['month', t('Per month')], ['day', t('Per day')]]} onChange={(v) => put({ pay_unit: v })} /></div>
              <div className="fld"><label>{t('Shift')}</label><Seg label={t('Shift')} value={f.shift_type} options={[['day', t('Day')], ['night', t('Night')]]} onChange={pickShift} /></div>
              <div className="fld"><label htmlFor="ss">{t('Starts')}</label><input id="ss" type="time" value={f.shift_start} onChange={set('shift_start')} /></div>
              <div className="fld"><label htmlFor="se">{t('Ends')}</label><input id="se" type="time" value={f.shift_end} onChange={set('shift_end')} /></div>
              <div className="fld"><label htmlFor="days">{t('Working days a month')}</label><input id="days" inputMode="numeric" value={f.days_month} onChange={set('days_month')} /></div>
              <div className="fld"><label>{t('Weekly off')}</label><Seg label={t('Weekly off')} value={f.weekly_off} options={[[true, t('Yes')], [false, t('No')]]} onChange={(v) => put({ weekly_off: v })} /></div>
              <div className="fld" style={{ gridColumn: 'span 2' }}><label>{t('Comes with')}</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {BENEFITS.map(([k, l]) => <button key={k} type="button" className="chip-toggle" aria-pressed={!!f[k]} onClick={() => put({ [k]: !f[k] })}>{t(l)}</button>)}
                </div>
              </div>
            </div>
            <p className="card-sub" style={{ margin: '12px 0 0' }}>{t('Callers often ask about days off, PF, food and a room. The call answers from what you set here.')}</p>
          </section>

          <section className="card">
            <div className="card-head"><h2 className="sec-h" style={{ marginBottom: 0 }}><span className="sec-n">4</span>{t('What the caller needs')}</h2><span className="meta">{t('Must: a no means not fit. Preferred: asked, and shown on the scorecard, but they still go through.')}</span></div>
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
          </section>

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">5</span>{t('Role question and interview')}</h2>
            <div className="fld"><label>{t('Role question (one keeps the call short; pick up to two)')}</label>
              <div style={{ display: 'grid', gap: 8 }}>
                {questions.map((q) => (
                  <label key={q.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', color: 'var(--ink)', fontSize: 15, marginBottom: 0 }}>
                    <input type="checkbox" className="chk" checked={chosenQ.includes(q.id)} onChange={() => toggleQ(q.id)} />{qText(q)}
                  </label>
                ))}
              </div>
            </div>
            <div className="fgrid" style={{ marginTop: 16 }}>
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
              <div className="fld" style={{ gridColumn: 'span 3' }}><label>{t('Languages callers can use')}</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {LANGS.map(([k, l]) => (
                    <button key={k} type="button" className="chip-toggle" aria-pressed={f.languages.includes(k)} onClick={() => setF((x) => ({ ...x, languages: x.languages.includes(k) ? x.languages.filter((y) => y !== k) : [...x.languages, k] }))}>{l}</button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        <div style={{ display: 'grid', gap: 20, alignContent: 'start', position: 'sticky', top: 24 }}>
          <section className="card card-pad call-preview">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <h2>{t('The call')}</h2><span className="mono dur">{secs % 60 ? t('about {m} min {s} s', { m: Math.floor(secs / 60), s: secs % 60 }) : t('about {m} min', { m: Math.floor(secs / 60) })}</span>
            </div>
            <ol className="steps-list">{callSteps.map(([step]) => <li key={step}>{step}</li>)}</ol>
            <p className="card-sub" style={{ lineHeight: 1.6, marginTop: 10 }}>{t('Plus any questions the caller asks. Each answer is said back once; a correction repeats only that answer.')}</p>
          </section>
          <section className="card card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2>{t('What callers hear first')}</h2>{nextNo && <span className="num-tag">{nextNo}</span>}</div>
            <div className="seg" style={{ marginTop: 14 }} role="group" aria-label={t('Language')}>{LANGS.map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}</div>
            <p lang={lang} style={{ fontSize: 17, lineHeight: 1.55, margin: '4px 0 0' }}>{preview}</p>
          </section>
        </div>
      </div>
      </TypingLang>
    </>
  );
}

export default function NewJobV3() {
  return <Shell><Inner /></Shell>;
}

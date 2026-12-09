import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import Shell, { ErrorBox, useAgency } from './Shell.jsx';

const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const LANGS = [['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']];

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

const addHours = (hhmm, h) => {
  const [a, b] = hhmm.split(':').map(Number);
  return `${String((a + h) % 24).padStart(2, '0')}:${String(b).padStart(2, '0')}`;
};

function Seg({ value, options, onChange, label, fit = true }) {
  return (
    <div className={`seg ${fit ? 'seg-fit' : ''}`} role="group" aria-label={label} style={{ marginBottom: 0 }}>
      {options.map(([k, l]) => <button key={String(k)} type="button" data-k={String(k)} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

function Inner() {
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
  const areaName = useMemo(() => areas.find((a) => a.key === f.area_key)?.en || '', [areas, f.area_key]);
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
    if (!listing.trim()) return setError('Paste a listing first');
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
    const [d, t] = (slots[i] || 'mon 11:00').split(' ');
    slots[i] = part === 'd' ? `${v} ${t}` : `${d} ${v}`;
    return { ...x, slots };
  });

  // What the call will ask, in order, with a rough time: the agency sees the call stays short.
  const REQS = [
    ['distance', `Lives within ${f.max_km} km of ${areaName || 'the site'}`, 'Where do you live?'],
    ['shift', `Can do the ${f.shift_type} shift, ${f.shift_start} to ${f.shift_end}`, 'This job is the ... shift. Is that okay?'],
    ['aadhaar', 'Has an Aadhaar card', 'Do you have an Aadhaar card?'],
    ['age', `Age ${f.age_min} to ${f.age_max || 'any'}`, 'How old are you?'],
    ['read', 'Can read Hindi, Marathi or English', 'Can you read?'],
    ['police', 'Will do police verification', 'Will you get police verification done?'],
  ];
  const asked = REQS.filter(([k]) => f.must[k] !== false);
  const callSteps = [
    ['Greeting, no-fee line, language', 25],
    ['Name and area', 25],
    ['Kind of work, then picks this job', 35],
    ...(shortTerm ? [['Free on the dates?', 10]] : []),
    ...asked.filter(([k]) => k !== 'distance').map(([k, , q]) => [q, 10]),
    ...chosenQ.map((id) => [questions.find((q) => q.id === id)?.en || 'Role question', 20]),
    ['Expected pay, and when they can start', 20],
    ['Would they do other work too?', 10],
    ['Read-back of their answers and the job terms', 25],
    ['Consent for other jobs, then the outcome', 15],
  ];
  const secs = callSteps.reduce((n, [, s]) => n + s, 0);

  return (
    <>
      <div className="ag-head">
        <div><h1>Post a job</h1><p>Describe the work once. It goes on the hiring line, the job link and the worker app.</p></div>
        <div className="actions">
          <button className="btn btn-white" onClick={() => setShowListing((v) => !v)}>Paste a listing</button>
          <button className="btn btn-white" onClick={() => navigate('/admin/jobs')}>Cancel</button>
          <button className="btn btn-accent" onClick={publish} disabled={busy}>{busy ? 'Publishing' : `Publish job ${nextNo}`}</button>
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="grid-2">
        <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
          {showListing && (
            <section className="card card-pad">
              <div className="fld"><label htmlFor="listing">Paste a listing from Apna, Job Hai, WhatsApp or your notes</label><textarea id="listing" value={listing} onChange={(e) => setListing(e.target.value)} placeholder="Security Guard required for residential society in Wakad. Salary 16500 per month. 12 hrs night duty, 26 days. Age 21-45." /></div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
                <button className="btn btn-white" onClick={fill}>Fill in the form</button>
                <span className="hint-line">{found ? <span className="found">Filled {found.length} fields. Check them below</span> : 'Check the fields after it fills them'}</span>
              </div>
            </section>
          )}

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">1</span>Where is the work</h2>
            <div className="fld"><label>Kind of site</label>
              <Seg label="Kind of site" value={f.site_type} options={SITES.map((s) => [s.key, s.label])} onChange={pickSite} />
              <div className="card-sub" style={{ marginTop: 8 }}>{SITES.find((s) => s.key === f.site_type)?.hint}. You can change any of it below.</div>
            </div>
            <div className="fgrid" style={{ marginTop: 16 }}>
              <div className="fld"><label htmlFor="role">Role</label>
                <select id="role" value={f.role_key} onChange={(e) => pickRole(e.target.value)}>
                  <optgroup label="Staff">{general.map((r) => <option key={r.key} value={r.key}>{r.name.en}</option>)}</optgroup>
                  <optgroup label="Skilled trades">{trades.map((r) => <option key={r.key} value={r.key}>{r.name.en}</option>)}</optgroup>
                </select>
              </div>
              <div className="fld"><label htmlFor="client">Client</label><input id="client" value={f.client} onChange={set('client')} placeholder="Green Acres Society" /></div>
              <div className="fld"><label htmlFor="area">Area</label><select id="area" value={f.area_key} onChange={set('area_key')}>{areas.map((a) => <option key={a.key} value={a.key}>{a.en}</option>)}</select></div>
            </div>
          </section>

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">2</span>How long and how many</h2>
            <div className="fgrid">
              <div className="fld" style={{ gridColumn: 'span 2' }}><label>Duration</label><Seg label="Duration" value={f.duration} options={DURATIONS} onChange={(v) => put({ duration: v })} /></div>
              <div className="fld"><label htmlFor="open">People needed</label><input id="open" inputMode="numeric" value={f.openings} onChange={set('openings')} /></div>
              {shortTerm && <div className="fld"><label htmlFor="from">{f.duration === 'event' ? 'Date' : 'From'}</label><input id="from" type="date" value={f.start_date} onChange={set('start_date')} /></div>}
              {f.duration === 'temporary' && <div className="fld"><label htmlFor="to">To</label><input id="to" type="date" value={f.end_date} onChange={set('end_date')} /></div>}
            </div>
            {shortTerm && <p className="card-sub" style={{ margin: '10px 0 0' }}>The call asks every caller if they are free on these dates. A no means not fit.</p>}
          </section>

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">3</span>Pay and hours</h2>
            <div className="fgrid">
              <div className="fld"><label htmlFor="pay">Pay (₹, in hand)</label><input id="pay" inputMode="numeric" value={f.pay} onChange={set('pay')} /></div>
              <div className="fld"><label>Paid</label><Seg label="Paid per" value={f.pay_unit} options={[['month', 'Per month'], ['day', 'Per day']]} onChange={(v) => put({ pay_unit: v })} /></div>
              <div className="fld"><label>Shift</label><Seg label="Shift" value={f.shift_type} options={[['day', 'Day'], ['night', 'Night']]} onChange={pickShift} /></div>
              <div className="fld"><label htmlFor="ss">Starts</label><input id="ss" type="time" value={f.shift_start} onChange={set('shift_start')} /></div>
              <div className="fld"><label htmlFor="se">Ends</label><input id="se" type="time" value={f.shift_end} onChange={set('shift_end')} /></div>
              <div className="fld"><label htmlFor="days">Working days a month</label><input id="days" inputMode="numeric" value={f.days_month} onChange={set('days_month')} /></div>
              <div className="fld"><label>Weekly off</label><Seg label="Weekly off" value={f.weekly_off} options={[[true, 'Yes'], [false, 'No']]} onChange={(v) => put({ weekly_off: v })} /></div>
              <div className="fld" style={{ gridColumn: 'span 2' }}><label>Comes with</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {BENEFITS.map(([k, l]) => <button key={k} type="button" className="chip-toggle" aria-pressed={!!f[k]} onClick={() => put({ [k]: !f[k] })}>{l}</button>)}
                </div>
              </div>
            </div>
            <p className="card-sub" style={{ margin: '12px 0 0' }}>Callers often ask about days off, PF, food and a room. The call answers from what you set here.</p>
          </section>

          <section className="card">
            <div className="card-head"><h2 className="sec-h" style={{ marginBottom: 0 }}><span className="sec-n">4</span>What the caller needs</h2><span className="meta">Must: a no means not fit. Preferred: asked, and shown on the scorecard, but they still go through.</span></div>
            <ul className="must-list">
              {REQS.map(([k, label]) => (
                <li key={k} style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {k === 'distance' ? <>Lives within <input aria-label="Kilometres" className="mono num-in" value={f.max_km} onChange={set('max_km')} /> km of {areaName}</>
                      : k === 'age' ? <>Age <input aria-label="Minimum age" className="mono num-in" value={f.age_min} onChange={set('age_min')} /> to <input aria-label="Maximum age" className="mono num-in" value={f.age_max} onChange={set('age_max')} placeholder="any" /></>
                        : label}
                  </span>
                  <Seg fit={false} label={`${label}: must, preferred or off`} value={f.must[k]} options={LEVELS} onChange={(v) => setMust(k, v)} />
                </li>
              ))}
            </ul>
          </section>

          <section className="card card-pad">
            <h2 className="sec-h"><span className="sec-n">5</span>Role question and interview</h2>
            <div className="fld"><label>Role question (one keeps the call short; pick up to two)</label>
              <div style={{ display: 'grid', gap: 8 }}>
                {questions.map((q) => (
                  <label key={q.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', color: 'var(--ink)', fontSize: 15, marginBottom: 0 }}>
                    <input type="checkbox" className="chk" checked={chosenQ.includes(q.id)} onChange={() => toggleQ(q.id)} />{q.en}
                  </label>
                ))}
              </div>
            </div>
            <div className="fgrid" style={{ marginTop: 16 }}>
              <div className="fld"><label htmlFor="iat">Interview at</label><input id="iat" value={f.interview_at} onChange={set('interview_at')} placeholder={`${agency?.name || 'Agency'} office`} /></div>
              <div className="fld" style={{ gridColumn: 'span 2' }}><label>Interview times offered on the call</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr auto 1fr 1fr', gap: 8, alignItems: 'center' }}>
                  {[0, 1].map((i) => (
                    <span key={i} style={{ display: 'contents' }}>
                      <span className="card-sub" style={{ margin: 0 }}>{i ? 'Or' : 'First'}</span>
                      <select aria-label={`Slot ${i + 1} day`} value={slot(i).split(' ')[0] || 'mon'} onChange={(e) => setSlot(i, 'd', e.target.value)}>{DAYS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select>
                      <input aria-label={`Slot ${i + 1} time`} type="time" value={slot(i).split(' ')[1] || '11:00'} onChange={(e) => setSlot(i, 't', e.target.value)} />
                    </span>
                  ))}
                </div>
              </div>
              <div className="fld" style={{ gridColumn: 'span 3' }}><label>Languages callers can use</label>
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
              <h2>The call</h2><span className="mono dur">about {Math.floor(secs / 60)} min {secs % 60 ? `${secs % 60} s` : ''}</span>
            </div>
            <ol className="steps-list">{callSteps.map(([t]) => <li key={t}>{t}</li>)}</ol>
            <p className="card-sub" style={{ lineHeight: 1.6, marginTop: 10 }}>Plus any questions the caller asks. Each answer is said back once; a correction repeats only that answer.</p>
          </section>
          <section className="card card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2>What callers hear first</h2>{nextNo && <span className="num-tag">{nextNo}</span>}</div>
            <div className="seg" style={{ marginTop: 14 }} role="group" aria-label="Language">{LANGS.map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}</div>
            <p lang={lang} style={{ fontSize: 17, lineHeight: 1.55, margin: '4px 0 0' }}>{preview}</p>
          </section>
        </div>
      </div>
    </>
  );
}

export default function NewJobV3() {
  return <Shell><Inner /></Shell>;
}

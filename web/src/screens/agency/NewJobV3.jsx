import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api.js';
import Shell, { ErrorBox, useAgency } from './Shell.jsx';

const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const LANGS = [['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']];
const BLANK = {
  role_key: 'security_guard', client: '', area_key: 'wakad', pay: 16000, shift_type: 'night', shift_start: '20:00', shift_end: '08:00',
  days_month: 26, openings: 5, interview_at: '', max_km: 10, age_min: 18, age_max: '', pf: false, referral_bonus: 500,
  languages: ['mr', 'hi', 'en'], slots: ['mon 11:00', 'tue 11:00'],
  must: { age: true, shift: true, distance: true, aadhaar: true },
};

function Inner() {
  const agency = useAgency();
  const navigate = useNavigate();
  const [roles, setRoles] = useState([]);
  const [areas, setAreas] = useState([]);
  const [f, setF] = useState(BLANK);
  const [listing, setListing] = useState('');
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

  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const areaName = useMemo(() => areas.find((a) => a.key === f.area_key)?.en || '', [areas, f.area_key]);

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

  const publish = async () => {
    setBusy(true); setError('');
    try {
      const body = {
        role_key: f.role_key, area_key: f.area_key, client: f.client, address: f.client ? `${f.client}, ${areaName}` : '', interview_at: f.interview_at,
        shift_type: f.shift_type, shift_start: f.shift_start, shift_end: f.shift_end, pay: Number(f.pay), pf: !!f.pf,
        days_month: Number(f.days_month) || null, openings: Number(f.openings), max_km: Number(f.max_km), age_min: Number(f.age_min), age_max: f.age_max ? Number(f.age_max) : null,
        referral_bonus: Number(f.referral_bonus) || 0, languages: f.languages, slots: f.slots, work_days: DAYS.slice(0, 6).map(([d]) => d),
        must_haves: f.must, listing,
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

  return (
    <>
      <div className="ag-head">
        <div><div className="crumb">Jobs</div><h1>New job</h1></div>
        <div className="actions">
          <button className="btn btn-white" onClick={() => navigate('/admin/jobs')}>Cancel</button>
          <button className="btn btn-black" onClick={publish} disabled={busy}>{busy ? 'Publishing' : `Publish job ${nextNo}`}</button>
        </div>
      </div>
      <ErrorBox error={error} />
      <div className="grid-2">
        <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
          <section className="card card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
              <h2>Start from a listing you already have</h2><span className="card-sub" style={{ marginTop: 0 }}>Apna, Job Hai, a WhatsApp message or your own notes</span>
            </div>
            <div className="fld"><label htmlFor="listing">Paste the listing</label><textarea id="listing" value={listing} onChange={(e) => setListing(e.target.value)} placeholder="Security Guard required for residential society in Wakad. Salary 16500 per month. 12 hrs night duty, 26 days. Age 21-45." /></div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
              <button className="btn btn-white" onClick={fill}>Fill in from listing</button>
              <span className="hint-line">{found ? <span className="found">Filled {found.length} fields. Check them before you publish</span> : 'Check the fields below before you publish'}</span>
            </div>
          </section>

          <section className="card card-pad">
            <div className="fgrid">
              <div className="fld"><label htmlFor="role">Role</label><select id="role" value={f.role_key} onChange={set('role_key')}>{roles.filter((r) => r.name?.en).map((r) => <option key={r.key} value={r.key}>{r.name.en}</option>)}</select></div>
              <div className="fld"><label htmlFor="client">Client</label><input id="client" value={f.client} onChange={set('client')} placeholder="Green Acres Society" /></div>
              <div className="fld"><label htmlFor="area">Work location</label><select id="area" value={f.area_key} onChange={set('area_key')}>{areas.map((a) => <option key={a.key} value={a.key}>{a.en}, Pune</option>)}</select></div>
              <div className="fld"><label htmlFor="pay">Pay per month (₹, in hand)</label><input id="pay" inputMode="numeric" value={f.pay} onChange={set('pay')} /></div>
              <div className="fld"><label htmlFor="shift">Shift</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                  <select id="shift" value={f.shift_type} onChange={set('shift_type')}><option value="day">Day</option><option value="night">Night</option></select>
                  <input aria-label="Shift starts" type="time" value={f.shift_start} onChange={set('shift_start')} />
                  <input aria-label="Shift ends" type="time" value={f.shift_end} onChange={set('shift_end')} />
                </div>
              </div>
              <div className="fld"><label htmlFor="days">Days a month</label><input id="days" inputMode="numeric" value={f.days_month} onChange={set('days_month')} /></div>
              <div className="fld"><label htmlFor="open">Openings</label><input id="open" inputMode="numeric" value={f.openings} onChange={set('openings')} /></div>
              <div className="fld"><label htmlFor="iat">Interview at</label><input id="iat" value={f.interview_at} onChange={set('interview_at')} placeholder={`${agency?.name || 'Agency'} office`} /></div>
              <div className="fld"><label htmlFor="bonus">Referral bonus (₹, paid by you on day 7)</label><input id="bonus" inputMode="numeric" value={f.referral_bonus} onChange={set('referral_bonus')} /></div>
              <div className="fld"><label>Interview slots</label>
                {[0, 1].map((i) => (
                  <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                    <select aria-label={`Slot ${i + 1} day`} value={slot(i).split(' ')[0] || 'mon'} onChange={(e) => setSlot(i, 'd', e.target.value)}>{DAYS.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select>
                    <input aria-label={`Slot ${i + 1} time`} type="time" value={slot(i).split(' ')[1] || '11:00'} onChange={(e) => setSlot(i, 't', e.target.value)} />
                  </div>
                ))}
              </div>
              <div className="fld"><label>Languages callers can use</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {LANGS.map(([k, l]) => (
                    <button key={k} type="button" className={`btn btn-sm ${f.languages.includes(k) ? 'btn-black' : 'btn-white'}`} aria-pressed={f.languages.includes(k)} onClick={() => setF((x) => ({ ...x, languages: x.languages.includes(k) ? x.languages.filter((y) => y !== k) : [...x.languages, k] }))}>{l}</button>
                  ))}
                </div>
              </div>
              <div className="fld"><label><input type="checkbox" className="chk" checked={!!f.pf} onChange={set('pf')} style={{ verticalAlign: -4, marginRight: 8 }} />PF deducted</label></div>
            </div>
          </section>

          <section className="card">
            <div className="card-head"><h2>Must-haves</h2><span className="meta">The call reads each one back. A no on any of them ends in not fit, with other jobs offered</span></div>
            <ul className="must-list">
              <li><input type="checkbox" className="chk" checked={f.must.age} onChange={(e) => setF((x) => ({ ...x, must: { ...x.must, age: e.target.checked } }))} id="m-age" />
                <label htmlFor="m-age">Age</label>
                <input aria-label="Minimum age" className="mono" style={{ width: 70, minHeight: 40, border: '1px solid #dcdcd7', borderRadius: 10, padding: '0 10px' }} value={f.age_min} onChange={set('age_min')} /> to
                <input aria-label="Maximum age" className="mono" style={{ width: 70, minHeight: 40, border: '1px solid #dcdcd7', borderRadius: 10, padding: '0 10px' }} value={f.age_max} onChange={set('age_max')} placeholder="any" />
              </li>
              <li><input type="checkbox" className="chk" checked={f.must.shift} onChange={(e) => setF((x) => ({ ...x, must: { ...x.must, shift: e.target.checked } }))} id="m-shift" /><label htmlFor="m-shift">Can do the {f.shift_type === 'night' ? 'night' : 'day'} shift, {f.shift_start} to {f.shift_end}</label></li>
              <li><input type="checkbox" className="chk" checked={f.must.distance} onChange={(e) => setF((x) => ({ ...x, must: { ...x.must, distance: e.target.checked } }))} id="m-km" />
                <label htmlFor="m-km">Lives within</label>
                <input aria-label="Kilometres" className="mono" style={{ width: 60, minHeight: 40, border: '1px solid #dcdcd7', borderRadius: 10, padding: '0 10px' }} value={f.max_km} onChange={set('max_km')} /> km of {areaName}
              </li>
              <li><input type="checkbox" className="chk" checked={f.must.aadhaar} onChange={(e) => setF((x) => ({ ...x, must: { ...x.must, aadhaar: e.target.checked } }))} id="m-aad" /><label htmlFor="m-aad">Has Aadhaar for verification</label></li>
            </ul>
          </section>
        </div>

        <div style={{ display: 'grid', gap: 20, alignContent: 'start' }}>
          <section className="card card-pad">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h2>What callers hear</h2>{nextNo && <span className="num-tag">{nextNo}</span>}</div>
            <div className="seg" style={{ marginTop: 14 }} role="group" aria-label="Language">{LANGS.map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}</div>
            <p lang={lang} style={{ fontSize: 18, lineHeight: 1.55, margin: '4px 0 14px' }}>{preview}</p>
            <p className="card-sub" style={{ lineHeight: 1.6 }}>The caller picks the language in the first answer. Pay, shift and days are read back exactly as written here, and every call says there is no fee.</p>
          </section>
          <section className="card card-pad">
            <h2>After you publish</h2>
            <ol className="steps-list">
              <li>Share the hiring line and job number from one screen</li>
              <li>Callers are interviewed straight away, day or night</li>
              <li>We also show available workers from the pool who fit</li>
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}

export default function NewJobV3() {
  return <Shell><Inner /></Shell>;
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, ExternalLink, Languages, Play, Plus, Square, X } from 'lucide-react';
import { api } from '../api.js';
import { RecruiterLayout } from '../components.jsx';
import { createVoice } from '../voice.js';
import { useStatus } from '../status.jsx';
import Dropdown from '../Dropdown.jsx';
import TimePicker, { shiftHours } from '../TimePicker.jsx';

const LANGS = [
  { key: 'hi', label: 'Hindi' },
  { key: 'mr', label: 'Marathi' },
  { key: 'en', label: 'English' },
];
const ALL_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const SHIFT_DEFAULTS = { day: ['09:00', '18:00'], night: ['22:00', '07:00'] };
const MUST = [
  { key: 'distance', label: 'Lives within 10 km of the site' },
  { key: 'shift', label: 'Okay with the shift' },
  { key: 'aadhaar', label: 'Has Aadhaar' },
  { key: 'age', label: 'Age 18 or older' },
];

export default function NewJob() {
  const status = useStatus();
  const [roles, setRoles] = useState([]);
  const [areas, setAreas] = useState([]);
  const [form, setForm] = useState({
    role_key: 'picker', area_key: 'hadapsar', address: '', shift_type: 'night', shift_start: '22:00', shift_end: '07:00',
    pay: 16500, pf: true, must_haves: { distance: true, shift: true, aadhaar: true, age: true },
    question_ids: [], languages: ['hi', 'mr', 'en'], slots: [['tue', '10:00'], ['wed', '16:00']],
    notes: { en: '', hi: '', mr: '' }, perks: [], work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], openings: 5,
  });
  const [preview, setPreview] = useState(null);
  const [previewLang, setPreviewLang] = useState('hi');
  const [playing, setPlaying] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [published, setPublished] = useState(null);
  const [copied, setCopied] = useState(false);
  const [perkList, setPerkList] = useState([]);
  const [translating, setTranslating] = useState(false);
  const sarvamOn = !!status.services?.sarvam?.configured;

  useEffect(() => {
    api.get('/roles').then(setRoles);
    api.get('/areas').then(setAreas);
    api.get('/perks').then(setPerkList);
  }, []);

  const togglePerk = (k) => setForm((f) => ({ ...f, perks: f.perks.includes(k) ? f.perks.filter((x) => x !== k) : [...f.perks, k] }));

  // English note -> Hindi + Marathi through Sarvam (only when the key is set).
  const autoTranslate = async () => {
    setTranslating(true);
    setError('');
    try {
      const r = await api.post('/admin/translate', { text: form.notes.en });
      setForm((f) => ({ ...f, notes: { ...f.notes, hi: r.hi || f.notes.hi, mr: r.mr || f.notes.mr } }));
    } catch (e) {
      setError(e.message);
    } finally {
      setTranslating(false);
    }
  };

  const role = roles.find((r) => r.key === form.role_key);
  const areaLabel = areas.find((a) => a.key === form.area_key)?.en || '';

  // Default questions and shift when the role changes.
  useEffect(() => {
    if (!role) return;
    setForm((f) => ({
      ...f,
      question_ids: role.questions.slice(0, 2).map((q) => q.id),
      shift_type: role.defaults.shift_type,
      shift_start: role.defaults.shift_start,
      shift_end: role.defaults.shift_end,
      pay: role.defaults.pay,
      pf: role.defaults.pf,
    }));
  }, [form.role_key, roles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.get(`/admin/preview?role=${form.role_key}&area=${form.area_key}&lang=${previewLang}`).then(setPreview).catch(() => {});
  }, [form.role_key, form.area_key, previewLang]);

  useEffect(() => () => playing?.cancel(), [playing]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const toggleLang = (k) => set({ languages: form.languages.includes(k) ? form.languages.filter((l) => l !== k) : [...form.languages, k] });
  const setQuestion = (i, id) => {
    const q = [...form.question_ids];
    const other = 1 - i;
    // Picking the question already used in the other slot swaps them instead of duplicating it.
    if (q[other] === id) q[other] = q[i];
    q[i] = id;
    set({ question_ids: q });
  };
  // Day / Night switches the hours to sensible defaults; picking evening hours switches to Night.
  const setShiftType = (type) => {
    if (type === form.shift_type) return;
    const [s, e] = SHIFT_DEFAULTS[type];
    set({ shift_type: type, shift_start: s, shift_end: e });
  };
  const setShiftTime = (field, value) => {
    const next = { ...form, [field]: value };
    const startHour = Number(next.shift_start.split(':')[0]);
    set({ [field]: value, shift_type: startHour >= 18 || startHour < 5 ? 'night' : 'day' });
  };
  const toggleDay = (d) => {
    const has = form.work_days.includes(d);
    if (has && form.work_days.length === 1) return; // keep at least one working day
    set({ work_days: has ? form.work_days.filter((x) => x !== d) : ALL_DAYS.filter((x) => x === d || form.work_days.includes(x)) });
  };
  const offDays = ALL_DAYS.filter((d) => !form.work_days.includes(d));
  const daysSummary = `${form.work_days.length} day${form.work_days.length > 1 ? 's' : ''} a week · ${offDays.length ? `${offDays.map((d) => DAY_LABEL[d]).join(', ')} off` : 'no weekly off'}`;
  const addSlot = () => {
    const used = new Set(form.slots.map(([d]) => d));
    const day = ALL_DAYS.find((d) => !used.has(d) && form.work_days.includes(d)) || 'mon';
    set({ slots: [...form.slots, [day, '11:00']] });
  };
  const removeSlot = (i) => set({ slots: form.slots.filter((_, k) => k !== i) });
  const setSlot = (i, part, value) => {
    const slots = form.slots.map((s) => [...s]);
    slots[i][part] = value;
    set({ slots });
  };

  const playSample = async () => {
    if (playing) {
      playing.cancel();
      setPlaying(null);
      return;
    }
    if (!preview) return;
    const v = createVoice({ lang: previewLang, live: status.mode === 'live' });
    setPlaying(v);
    await v.speak(preview.text);
    setPlaying(null);
  };

  const publish = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.languages.length) return setError('Pick at least one language.');
    if (form.question_ids[0] && form.question_ids[0] === form.question_ids[1]) return setError('Pick two different role questions.');
    const keys = form.slots.map(([d, t]) => `${d} ${t}`);
    if (new Set(keys).size !== keys.length) return setError('Two interview slots are the same. Change or remove one.');
    setSaving(true);
    try {
      const res = await api.post('/admin/jobs', { ...form, slots: form.slots.map(([d, t]) => `${d} ${t}`) });
      setPublished(res);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const link = published ? `${location.origin}${published.workerPath}` : '';
  const copy = () => {
    navigator.clipboard?.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const questions = useMemo(() => role?.questions || [], [role]);

  return (
    <RecruiterLayout>
      <div className="page-head">
        <div>
          <div className="kicker">Jobs</div>
          <h1 className="title">New job</h1>
          <p className="subtitle">Set it up once. Kaamyab runs every screening call from it. Candidates never see a form.</p>
        </div>
      </div>

      {published && (
        <div className="success" role="status">
          <h3><Check size={20} style={{ verticalAlign: -3, color: 'var(--primary)' }} /> Job published</h3>
          <p className="subtitle" style={{ margin: 0 }}>Workers now see this job in their app, in Hindi, Marathi or English. You can also share this link in WhatsApp groups.</p>
          <div className="link-box" style={{ fontSize: 14 }}>
            {link}
            <button onClick={copy} aria-label="Copy apply link">{copied ? 'Copied' : <Copy size={16} />}</button>
          </div>
          <div className="actions">
            <a className="btn btn-primary" href={published.workerPath} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Open worker view</a>
            <Link className="btn btn-outline" to={`/admin/jobs/${published.id}`}>Review this job</Link>
            <button className="btn btn-outline" onClick={() => setPublished(null)}>Create another</button>
          </div>
        </div>
      )}

      <form className="two-col" onSubmit={publish}>
        <div>
          <div className="group-label">Basics</div>
          <div className="inset">
            <div className="inset-row">
              <label htmlFor="role">Role</label>
              <Dropdown id="role" label="Role" value={form.role_key} onChange={(v) => set({ role_key: v })}
                options={roles.map((r) => ({ value: r.key, label: r.name.en, hint: r.name.hi }))} />
            </div>
            <div className="inset-row">
              <label htmlFor="area">Location</label>
              <Dropdown id="area" label="Area" searchable value={form.area_key} onChange={(v) => set({ area_key: v })}
                options={areas.map((a) => ({ value: a.key, label: `${a.en}, Pune`, hint: a.mr }))} />
            </div>
            <div className="inset-row">
              <label htmlFor="address">Site address</label>
              <input id="address" type="text" placeholder={`Dark store, ${areaLabel}`} value={form.address} onChange={(e) => set({ address: e.target.value })} maxLength={120} />
            </div>
            <div className="inset-row">
              <span className="lbl">Shift</span>
              <div className="inline-fields">
                <div className="mini-seg" role="group" aria-label="Shift type">
                  <button type="button" aria-pressed={form.shift_type === 'day'} onClick={() => setShiftType('day')}>Day</button>
                  <button type="button" aria-pressed={form.shift_type === 'night'} onClick={() => setShiftType('night')}>Night</button>
                </div>
              </div>
            </div>
            <div className="inset-row">
              <span className="lbl">Working hours</span>
              <div className="inline-fields">
                <TimePicker id="shift-start" label="Shift starts" value={form.shift_start} onChange={(v) => setShiftTime('shift_start', v)} />
                <span className="to-word">to</span>
                <TimePicker id="shift-end" label="Shift ends" value={form.shift_end} onChange={(v) => setShiftTime('shift_end', v)} />
                <span className={`hours-pill ${shiftHours(form.shift_start, form.shift_end) > 14 ? 'long' : ''}`}
                  title={shiftHours(form.shift_start, form.shift_end) > 14 ? 'That is a very long shift. Check the start and end times.' : 'Shift length'}>
                  {shiftHours(form.shift_start, form.shift_end)} hrs{shiftHours(form.shift_start, form.shift_end) > 14 ? ' · check times' : ''}
                </span>
              </div>
            </div>
            <div className="inset-row">
              <label htmlFor="pay">Monthly pay (₹)</label>
              <div className="inline-fields">
                <input id="pay" type="number" min="0" step="500" value={form.pay} onChange={(e) => set({ pay: e.target.value })} style={{ maxWidth: 120 }} />
                <label className="chip-toggle" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={form.pf} onChange={(e) => set({ pf: e.target.checked })} style={{ accentColor: 'var(--primary)' }} /> + PF
                </label>
              </div>
            </div>
          </div>

          <div className="group-label">What workers see</div>
          <div className="inset">
            <div className="inset-row stack">
              <span className="lbl">Role description (shown in the worker's language)</span>
              <p style={{ margin: '2px 0 0', fontSize: 15, lineHeight: 1.5 }}>{role?.description?.en}</p>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)' }} lang="hi">{role?.description?.hi}</p>
            </div>
            <div className="inset-row stack">
              <div className="row-between">
                <span className="lbl">Working days (tap to turn a day off)</span>
                <span className="days-summary">{daysSummary}</span>
              </div>
              <div className="day-chips" role="group" aria-label="Working days">
                {ALL_DAYS.map((d) => (
                  <button key={d} type="button" className="day-chip" aria-pressed={form.work_days.includes(d)} onClick={() => toggleDay(d)} title={DAY_LABEL[d]}>
                    {DAY_LABEL[d].slice(0, 3)}
                  </button>
                ))}
              </div>
              <div className="day-presets">
                <span>Quick:</span>
                <button type="button" onClick={() => set({ work_days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] })}>Mon–Sat</button>
                <button type="button" onClick={() => set({ work_days: ['mon', 'tue', 'wed', 'thu', 'fri'] })}>Mon–Fri</button>
                <button type="button" onClick={() => set({ work_days: [...ALL_DAYS] })}>All 7 days</button>
              </div>
            </div>
            <div className="inset-row">
              <label htmlFor="openings">Openings</label>
              <input id="openings" type="number" min="1" max="500" value={form.openings} onChange={(e) => set({ openings: e.target.value })} style={{ maxWidth: 100 }} />
            </div>
            <div className="inset-row stack">
              <span className="lbl">Perks and requirements (workers see these in their own language)</span>
              <div className="perk-pick" role="group" aria-label="Perks and requirements">
                {perkList.map((p) => (
                  <button key={p.key} type="button" className="chip-toggle" aria-pressed={form.perks.includes(p.key)} onClick={() => togglePerk(p.key)} title={`${p.hi} · ${p.mr}`}>
                    {p.en}
                  </button>
                ))}
              </div>
            </div>
            <div className="inset-row stack">
              <span className="lbl">Anything else? (optional free-text note, shown in the worker's language)</span>
              {[['en', 'English'], ['hi', 'हिंदी'], ['mr', 'मराठी']].map(([l, label]) => (
                <div className="note-row" key={l}>
                  <label htmlFor={`note-${l}`}>{label}</label>
                  <input id={`note-${l}`} type="text" lang={l} value={form.notes[l]} maxLength={300}
                    onChange={(e) => set({ notes: { ...form.notes, [l]: e.target.value } })}
                    placeholder={{ en: 'e.g. Bring 2 photos on the first day', hi: 'जैसे: पहले दिन 2 फ़ोटो लाएँ', mr: 'उदा. पहिल्या दिवशी 2 फोटो आणा' }[l]} />
                </div>
              ))}
              <div className="note-actions">
                <button type="button" className="btn btn-soft btn-sm" onClick={autoTranslate} disabled={!sarvamOn || translating || !form.notes.en.trim()}>
                  <Languages size={14} /> {translating ? 'Translating…' : 'Auto-translate from English'}
                </button>
                <span className="note-hint">
                  {sarvamOn
                    ? 'Missing Hindi or Marathi is also filled in automatically when you publish.'
                    : 'Auto-translate needs a Sarvam key (key not set). Type the Hindi and Marathi yourself, or use the perks above. Workers see the closest language available.'}
                </span>
              </div>
            </div>
          </div>

          <div className="group-label">Must-haves, checked on every call</div>
          <div className="inset">
            {MUST.map((m) => (
              <div className="inset-row" key={m.key}>
                <label className="check">
                  <span>{m.key === 'shift' ? `Okay with ${form.shift_type} shift` : m.label}</span>
                  <input type="checkbox" checked={form.must_haves[m.key]} onChange={(e) => set({ must_haves: { ...form.must_haves, [m.key]: e.target.checked } })} />
                </label>
              </div>
            ))}
          </div>

          <div className="group-label">Role questions, judged by a person if unclear</div>
          <div className="inset">
            {[0, 1].map((i) => (
              <div className="inset-row stack" key={i}>
                <label className="lbl" htmlFor={`q${i}`}>Question {i + 1}</label>
                <Dropdown id={`q${i}`} label={`Question ${i + 1}`} block align="left" value={form.question_ids[i] || ''} onChange={(v) => setQuestion(i, v)}
                  options={questions.map((q) => ({ value: q.id, label: q.en, hint: q.label }))} />
              </div>
            ))}
          </div>

          <div className="group-label">Interview slots offered on the call</div>
          <div className="inset">
            {form.slots.map((sl, i) => (
              <div className="inset-row" key={i}>
                <span className="lbl">Slot {i + 1}</span>
                <div className="inline-fields">
                  <Dropdown label={`Slot ${i + 1} day`} value={sl[0]} onChange={(v) => setSlot(i, 0, v)}
                    options={ALL_DAYS.map((d) => ({ value: d, label: DAY_LABEL[d] }))} />
                  <TimePicker label={`Slot ${i + 1} time`} value={sl[1]} onChange={(v) => setSlot(i, 1, v)} />
                  <button type="button" className="icon-btn slot-remove" onClick={() => removeSlot(i)} disabled={form.slots.length === 1}
                    aria-label={`Remove slot ${i + 1}`} title={form.slots.length === 1 ? 'At least one slot is needed' : 'Remove slot'}><X size={16} /></button>
                </div>
              </div>
            ))}
            <div className="inset-row slot-foot">
              <button type="button" className="btn btn-soft btn-sm" onClick={addSlot} disabled={form.slots.length >= 4}><Plus size={14} /> Add slot</button>
              <span className="note-hint">{form.slots.length >= 4 ? 'Up to 4 slots.' : 'Kaamyab offers these in order on the call; a candidate can also pick one by naming the day.'}</span>
            </div>
          </div>

          <div className="lang-row" role="group" aria-label="Interview languages">
            <span>Languages</span>
            {LANGS.map((l) => (
              <button key={l.key} type="button" className="chip-toggle" aria-pressed={form.languages.includes(l.key)} onClick={() => toggleLang(l.key)}>{l.label}</button>
            ))}
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-lg" disabled={saving}>{saving ? 'Publishing…' : 'Publish job and get apply link'}</button>
        </div>

        <aside>
          <div className="side-card dark">
            <div className="over">WHAT CANDIDATES HEAR</div>
            <div className="mini-tabs" role="group" aria-label="Preview language">
              {LANGS.map((l) => (
                <button key={l.key} type="button" aria-pressed={previewLang === l.key} onClick={() => setPreviewLang(l.key)}>{l.label}</button>
              ))}
            </div>
            <div className="hear-bubble">
              <div className="orig" lang={previewLang}>{preview?.text || '…'}</div>
              {previewLang !== 'en' && <div className="gloss">{preview?.text_en}</div>}
            </div>
            <button type="button" className="btn btn-dark-outline btn-block" onClick={playSample}>
              {playing ? <><Square size={14} /> Stop</> : <><Play size={14} /> Play sample call</>}
            </button>
          </div>
          <div className="side-card white">
            <h3>How candidates apply</h3>
            <p>Missed call to 020 [YOUR NUMBER]</p>
            <p>WhatsApp "Hi" to the same number</p>
            <p>Open the Kaamyab worker app, pick a language and log in with a mobile number</p>
            <p>Or tap the job link in WhatsApp groups</p>
            <div className="link-box">{location.host}/jobs/{form.role_key.replace(/_/g, '-')}-{form.area_key}</div>
          </div>
          <div className="side-card soft">
            <h3>Fair by design</h3>
            <p>Never scores accent, grammar or fluency. Only must-haves decide "not fit", and unclear answers go to a person.</p>
          </div>
        </aside>
      </form>
    </RecruiterLayout>
  );
}

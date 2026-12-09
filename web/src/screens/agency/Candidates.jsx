import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Lock, Search } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, JobSelect, Loading, ago, clock, inr } from './Shell.jsx';
import { useAgencyJobs } from './AgJobs.jsx';

const TABS = [['new', 'New'], ['shortlisted', 'Shortlisted'], ['review', 'Needs review'], ['callback', 'Call back'], ['not_fit', 'Not fit'], ['joined', 'Joined']];
const TAB_HELP = {
  new: 'Everyone who called since you last opened this job.',
  shortlisted: 'Met every must-have and picked an interview time. Confirm the interview.',
  review: 'Kaamyab was not sure about an answer. Read the call and decide.',
  callback: 'Asked to talk to a person, or the call dropped. Call them back.',
  not_fit: 'Missed a must-have. Kaamyab offered them your other jobs.',
  joined: 'Started work. They no longer show to any agency.',
};
const STATUS = { fit: ['Shortlisted', 'ok'], rematched: ['Shortlisted (other job)', 'ok'], review: ['Needs review', 'warn'], callback: ['Call back', ''], calling: ['Calling', 'warn'], on_call: ['On the call', 'warn'], not_fit: ['Not fit', 'bad'] };
const dates = (j) => {
  const f = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return j.endDate && j.endDate !== j.startDate ? `${f(j.startDate)} to ${f(j.endDate)}` : f(j.startDate);
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Scorecard({ id, onChange }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setC(null); api.get(`/admin/scorecards/${id}`).then(setC).catch((e) => setError(e.message)); }, [id]);
  const act = async (action, extra = {}) => {
    setBusy(true); setError('');
    try {
      if (action === 'joined') await api.post(`/admin/candidates/${id}/joined`);
      else await api.post(`/admin/candidates/${id}/decision`, { action, ...extra });
      setC(await api.get(`/admin/scorecards/${id}`));
      onChange?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  if (error) return <section className="card card-pad"><ErrorBox error={error} /></section>;
  if (!c) return <section className="card card-pad"><Loading /></section>;
  const [label, tone] = STATUS[c.status] || [c.status, ''];
  const sc = c.scorecard || {};
  const intentWhy = c.intent ? `${c.intent.met} of ${c.intent.total} signals: ${c.intent.signals.filter((s) => s.met).map((s) => s.why.charAt(0).toLowerCase() + s.why.slice(1)).join(', ')}.${c.intent.signals.some((s) => !s.met) ? ` Not: ${c.intent.signals.filter((s) => !s.met).map((s) => s.label.toLowerCase()).join(', ')}.` : ''}` : '';
  const turns = c.phoneCall?.transcript?.length ? c.phoneCall.transcript.map((t, i) => ({ id: i, speaker: t.role === 'worker' ? 'me' : 'bot', text: t.local || t.en, text_en: t.local ? t.en : '' })) : c.turns;
  const firstName = c.name.split(' ')[0];
  const canBook = ['fit', 'rematched', 'review'].includes(c.status) && c.slot;
  return (
    <section className="card card-pad" aria-label={`Scorecard for ${c.name}`}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        <div className="av lg">{c.initials}</div>
        <div style={{ flex: 1 }}>
          <h2 style={{ fontSize: 24 }}>{c.name}</h2>
          <div className="card-sub">{c.language}{c.area ? ` · lives in ${c.area}${c.km !== null && c.km !== undefined ? `, ${c.km} km` : ''}` : ''}{c.referrer ? ` · referred by ${c.referrer}` : ` · ${c.channel}`}</div>
        </div>
        <span style={{ alignSelf: 'flex-start', fontSize: 14 }}><span className={`dot ${tone}`} />{c.placed ? 'Joined' : label}</span>
      </div>

      {c.slot && !c.placed && c.status !== 'not_fit' && (
        <div className="iv-line">
          <b>Interview: {c.slotLabel}</b>
          <span>{c.decision === 'confirmed' ? 'Confirmed. After they join, mark them as joined.' : `${firstName} picked this time on the call. Confirm it, or call them to change it.`}</span>
        </div>
      )}
      <ErrorBox error={error} />
      <div className="sc-actions">
        {c.placed ? <span className="hint-line"><span className="dot ok" />Joined. Hidden from every other agency's candidate lists.</span> : (
          <>
            {canBook && c.decision !== 'confirmed' && <button className="btn btn-black" disabled={busy} onClick={() => act('confirm')}>Confirm interview</button>}
            {c.decision === 'confirmed' && <button className="btn btn-black" disabled={busy} onClick={() => act('joined')}>Mark as joined</button>}
            {c.decision !== 'calling_myself' && !c.locked && <button className="btn btn-white" disabled={busy} onClick={() => act('call')}>Call myself</button>}
            <span className="grow" />
            {c.decision !== 'not_fit' && c.status !== 'not_fit' && <button className="btn btn-white" disabled={busy} onClick={() => { const r = window.prompt('Why not fit?'); if (r) act('not_fit', { reason: r }); }}>Not fit</button>}
            {c.decision && <button className="btn btn-ghost" disabled={busy} onClick={() => act('undo')}>Undo</button>}
          </>
        )}
      </div>

      <div className="score-pair">
        <div className="score"><div className="k">Fit<span className="est">estimate</span></div><div className="v">{c.fit?.pct ?? '–'}{c.fit?.pct !== null && c.fit?.pct !== undefined ? '%' : ''}</div><div className="s">{c.fit ? `${c.fit.met} of ${c.fit.total} must-haves met` : 'No job picked'}</div></div>
        <div className="score"><div className="k">Intent<span className="est">estimate</span></div><div className="v">{c.intent?.pct ?? '–'}{c.intent ? '%' : ''}</div><div className="s">{intentWhy}</div></div>
      </div>

      {c.must.length > 0 && (
        <div className="must-grid">
          {c.must.map((m) => <div key={m.key} className={`must ${m.pass === false ? 'no' : m.pass === null ? 'q' : ''}`}><div className="k">{m.label}</div><div className="v">{m.evidence}</div></div>)}
        </div>
      )}

      <div className="kv">
        {sc.answers?.[1] && <div><span className="k">Experience</span><span className="v">{sc.answers[1].text_en || sc.answers[1].text}</span></div>}
        {sc.answers?.[0] && <div><span className="k">{sc.answers[0].label}</span><span className="v">{sc.answers[0].text_en || sc.answers[0].text}</span></div>}
        {sc.pay !== null && sc.pay !== undefined && <div><span className="k">Expects</span><span className="v">{inr(sc.pay)} a month</span></div>}
        {sc.join && <div><span className="k">Can join</span><span className="v">{sc.join}</span></div>}
        {(sc.otherQuestions?.length > 0 || sc.asked?.length > 0) && <div><span className="k">{firstName} asked</span><span className="v">{[...(sc.asked || []).filter((a) => a !== 'Other'), ...(sc.otherQuestions || []).map((q) => `${q.text_en || q.text || q} (agency to answer)`)].join('; ')}</span></div>}
        <div><span className="k">Read-back</span><span className="v">{c.terms ? (c.terms.ok ? `Pay, shift, days and no-fee line confirmed at ${clock(c.terms.at)}` : 'Did not accept the terms') : 'Not reached'}</span></div>
        <div><span className="k">Other jobs</span><span className="v">{c.pool ? (c.pool.consent ? 'Agreed to be called for other jobs' : 'Does not want other calls') : 'Not asked'}</span></div>
        <div><span className="k">Phone</span><span className="v">{c.locked ? <span className="hint-line" style={{ justifyContent: 'flex-end' }}><Lock size={14} /> Unlocks when they say yes</span> : <span className="mono">{c.phone}</span>}</span></div>
        {c.summary && <div><span className="k">Summary</span><span className="v">{c.summary}</span></div>}
      </div>

      <div className="rec">
        <div className="rec-head">
          <span>{c.phoneCall?.hasRecording ? 'Call recording' : 'Call transcript'}</span>
          <span className="meta">{c.duration ? mmss(c.duration) : c.phoneCall?.duration ? mmss(c.phoneCall.duration) : ''}{c.calledAt ? ` · ${clock(c.calledAt)}` : ''}</span>
        </div>
        {c.phoneCall?.hasRecording && <audio controls preload="none" src={`/api/admin/candidates/${c.id}/recording`} style={{ width: '100%', margin: '6px 0 10px' }} />}
        <div className="rec-lines">
          {turns.map((t) => (
            <div key={t.id} className="rec-line">
              <div className="who">{t.speaker === 'bot' ? 'Kaamyab' : firstName}{t.offset !== undefined ? ` · ${mmss(t.offset)}` : ''}</div>
              <div className="t" lang={c.lang}>{t.text}</div>
              {t.text_en && c.lang !== 'en' && <div className="g">{t.text_en}</div>}
            </div>
          ))}
        </div>
      </div>

    </section>
  );
}

export default function Candidates() {
  const { id, cid } = useParams();
  const navigate = useNavigate();
  return <Shell><Inner id={id} cid={cid} navigate={navigate} /></Shell>;
}

function Inner({ id, cid, navigate }) {
  const { jobs } = useAgencyJobs();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(null);
  const [q, setQ] = useState('');
  const load = (first = false) => api.get(`/admin/jobs/${id}/candidates`).then((x) => {
    setD(x);
    if (cid) {
      const t = TABS.slice(1).find(([k]) => x.tabs[k].some((r) => r.id === cid));
      if (t) setTab(t[0]);
    } else if (first) {
      // Open on what is new since the last visit, else on the shortlist.
      setTab(x.counts.new ? 'new' : 'shortlisted');
    }
    // Calls shown now are no longer "new" next time.
    if (first) api.post(`/admin/jobs/${id}/seen`, {}).catch(() => {});
    return x;
  }).catch((e) => setError(e.message));
  useEffect(() => { setD(null); setTab(null); load(true); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (d?.tabs[tab || 'shortlisted'] || []).filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()));
  const selected = cid || rows.find((r) => !r.placement)?.id;

  return (
    <>
      <div className="ag-head">
        <div>
          {d && <div className="crumb"><Link to="/admin/jobs" style={{ color: 'inherit' }}>Jobs</Link> / <span className="num-tag">{d.job.number}</span>{d.job.label}{d.job.client ? ` · ${d.job.client}` : ''}</div>}
          <h1>Applications</h1>
          {d && <p style={{ margin: '6px 0 0' }}>{d.job.pay}{d.job.term === 'short' ? ` · ${dates(d.job)}` : ''} · {d.job.term === 'short' ? `${d.job.confirmed} of ${d.job.openings} said yes` : `${d.job.filled} of ${d.job.openings} filled`}</p>}
        </div>
        <div className="actions" style={{ alignItems: 'flex-end' }}>
          <Link className="btn btn-white" to={`/admin/leads?job=${id}`}>Find more on Kaamyab</Link>
          <Link className="btn btn-white" to={`/admin/jobs/${id}/share`}>Share job</Link>
          {jobs && <JobSelect jobs={jobs.filter((j) => j.status === 'open' || j.id === id)} value={id} onChange={(v) => navigate(`/admin/jobs/${v}/candidates`)} label="Job" />}
          <div className="fld" style={{ minWidth: 220 }}>
            <label htmlFor="q"><Search size={13} style={{ verticalAlign: -2 }} /> Search</label>
            <input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name" />
          </div>
        </div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="seg" role="group" aria-label="Candidate status">
            {TABS.map(([k, l]) => <button key={k} aria-pressed={(tab || 'shortlisted') === k} onClick={() => { setTab(k); navigate(`/admin/jobs/${id}/candidates`); }}>{l}<span className="c">{d.counts[k]}</span></button>)}
          </div>
          <p className="tab-help">{TAB_HELP[tab || 'shortlisted']}</p>
          <div className="md">
            <section className="card c-list" aria-label="Candidates">
              {rows.length === 0 && <p className="card-sub" style={{ padding: 16 }}>Nobody here yet.</p>}
              {rows.map((r) => r.placement ? (
                <div key={r.id} className="c-row" style={{ cursor: 'default' }}>
                  <span className="av">{r.initials}</span>
                  <span>
                    <div className="nm">{r.name}</div>
                    <div className="mt">{[r.language, r.area, r.channel].filter(Boolean).join(' · ')}</div>
                  </span>
                  <span className="sc"><div>Joined</div><div className="i">{new Date(r.joinedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div></span>
                </div>
              ) : (
                <button key={r.id} className="c-row" aria-current={selected === r.id} onClick={() => navigate(`/admin/jobs/${id}/candidates/${r.id}`)}>
                  <span className="av">{r.initials}</span>
                  <span>
                    <div className="nm">{r.name}{r.isNew && tab !== 'new' && <span className="new-dot" title="New since your last visit" />}</div>
                    <div className="mt">{[tab === 'new' ? STATUS[r.status]?.[0] : null, r.language, r.area, r.referrer ? 'Referral' : r.channel, ago(r.at)].filter(Boolean).join(' · ')}</div>
                  </span>
                  <span className="sc">{r.fit !== null && <div>Fit {r.fit}%</div>}{r.intent !== null && <div className="i">Intent {r.intent}%</div>}</span>
                </button>
              ))}
            </section>
            {selected ? <Scorecard id={selected} onChange={load} /> : <div />}
          </div>
        </>
      )}
    </>
  );
}

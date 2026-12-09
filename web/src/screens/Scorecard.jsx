import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { AlertTriangle, Check, ChevronLeft, Copy, HelpCircle, MessageCircle, Pause, Phone, Play, PhoneCall, Sparkles, X } from 'lucide-react';
const fmtPhone = (p = '') => (/^\d{10}$/.test(p) ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p);
import { api } from '../api.js';
import { Avatar, Logo, ModeBadge, Waveform, fmtClock, fmtDuration, rupees, seedOf } from '../components.jsx';
import { createVoice } from '../voice.js';
import { useStatus } from '../status.jsx';
import { LANG_EN } from '../i18n.js';

export default function Scorecard() {
  const { id } = useParams();
  // Which job dashboard we came from (a rematched person appears on two jobs).
  const fromJob = useLocation().state?.fromJob;
  const status = useStatus();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [askReason, setAskReason] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [replay, setReplay] = useState({ playing: false, index: -1, elapsed: 0 });
  const voiceRef = useRef(null);
  const stopRef = useRef(false);
  const bubbleRefs = useRef({});

  useEffect(() => {
    api.get(`/admin/candidates/${id}`).then(setC).catch((e) => setError(e.message));
    return () => { stopRef.current = true; voiceRef.current?.cancel(); };
  }, [id]);

  const decide = async (action) => {
    setBusy(true);
    try {
      setC(await api.post(`/admin/candidates/${id}/decision`, { action, reason }));
      setAskReason(false);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  // "Call recording": replays the conversation turn by turn with synthesised voices.
  const toggleReplay = async () => {
    if (replay.playing) {
      stopRef.current = true;
      voiceRef.current?.cancel();
      setReplay((r) => ({ ...r, playing: false }));
      return;
    }
    stopRef.current = false;
    const v = createVoice({ lang: c.lang, live: status.mode === 'live' });
    voiceRef.current = v;
    const start = replay.index >= 0 && replay.index < c.turns.length - 1 ? replay.index : 0;
    for (let i = start; i < c.turns.length; i++) {
      if (stopRef.current) return;
      const t = c.turns[i];
      setReplay({ playing: true, index: i, elapsed: t.offset || 0 });
      bubbleRefs.current[t.id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      await v.speak(t.text);
      await new Promise((r) => setTimeout(r, 250));
    }
    setReplay({ playing: false, index: -1, elapsed: 0 });
  };

  if (error && !c) return <Shell><div className="error-box" role="alert">{error}</div></Shell>;
  if (!c) return <Shell><div className="skeleton" style={{ height: 120, borderRadius: 26 }} /></Shell>;

  const sc = c.scorecard;
  const fitLabel = { fit: 'Fit', review: 'Needs review', rematched: 'Rematched', not_fit: 'Not fit', callback: 'Call back', on_call: 'On call', calling: 'Calling' }[c.status];
  const headPill = sc?.total ? `${fitLabel} · ${sc.met} of ${sc.total} must-haves` : fitLabel;
  const showGloss = c.lang !== 'en';

  return (
    <Shell backTo={`/admin/jobs/${fromJob || c.jobId}`} backLabel="Back to job">
      <div className="sc-wrap">
        <div>
          <header className="sc-head">
            <Avatar initials={c.initials} seed={seedOf(c.name)} />
            <div>
              <h1>{c.name}</h1>
              <div className="meta">{c.job} · {c.language}{c.duration ? ` · ${fmtDuration(c.duration)}` : ''}</div>
            </div>
            <div className="right">
              <span className="pill">{headPill}</span>
              {c.slot && <span className="when">Interview {c.slotLabel}{c.status === 'rematched' && sc?.rematch ? ` · ${sc.rematch.label}` : ''}</span>}
              {c.status === 'callback' && c.retryAt && <span className="when">Kaamyab retries at {c.retryAt}</span>}
            </div>
          </header>

          <section className="contact-card" aria-label="Contact details">
            <div>
              <div className="k">Mobile</div>
              <div className="v">{fmtPhone(c.phone)}</div>
            </div>
            <div>
              <div className="k">Applied</div>
              <div className="v">{new Date(c.appliedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</div>
            </div>
            <div>
              <div className="k">Prefers</div>
              <div className="v">{c.language}</div>
            </div>
            <div className="contact-actions">
              <a className="btn btn-primary btn-sm" href={`tel:+91${c.phone}`} onClick={() => decide('call')}><Phone size={14} /> Call</a>
              <a className="btn btn-outline btn-sm" href={`https://wa.me/91${c.phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>
              <button className="btn btn-outline btn-sm" onClick={() => { navigator.clipboard?.writeText(c.phone); setCopiedPhone(true); setTimeout(() => setCopiedPhone(false), 1500); }}>
                <Copy size={14} /> {copiedPhone ? 'Copied' : 'Copy'}
              </button>
            </div>
          </section>
          <div style={{ height: 16 }} />
          {c.status === 'review' && sc?.review?.length > 0 && (
            <div className="banner" role="note">
              <AlertTriangle size={18} style={{ flex: 'none', marginTop: 1 }} />
              <span>Needs a person: {sc.review.join(' · ')}.{c.humanCallback ? ` Please call ${c.phone}.` : ''}</span>
            </div>
          )}
          {c.status === 'rematched' && sc?.rematch && (
            <div className="banner blue" role="note">
              <HelpCircle size={18} style={{ flex: 'none', marginTop: 1 }} />
              <span>Did not meet a must-have for this job, so Kaamyab offered the {sc.rematch.label} job on the same call, and the candidate accepted.</span>
            </div>
          )}
          {c.status === 'callback' && (
            <div className="banner blue" role="note">
              <PhoneCall size={18} style={{ flex: 'none', marginTop: 1 }} />
              <span>{c.note}. Kaamyab will call again{c.retryAt ? ` at ${c.retryAt}` : ''}.</span>
            </div>
          )}

          {sc?.must?.length > 0 && sc.total > 0 && (
            <div className="tiles" style={{ marginTop: 0 }}>
              {sc.must.map((m) => (
                <div key={m.key} className={`tile ${m.pass === false ? 'fail' : m.pass === null ? 'unknown' : ''}`}>
                  <div className="tile-label">
                    {m.pass === true ? <Check size={15} strokeWidth={3} /> : m.pass === false ? <X size={15} strokeWidth={3} /> : <HelpCircle size={15} />}
                    {m.label}
                  </div>
                  <div className="tile-value">{m.value}</div>
                  <div className="tile-detail">{m.detail}</div>
                </div>
              ))}
            </div>
          )}

          {sc && (sc.answers.length > 0 || sc.pay || sc.join) && (
            <div className="card">
              {sc.answers.map((a) => (
                <div className="card-sec" key={a.label}>
                  <h4>{a.label}{a.unclear && <span className="pill review" style={{ fontSize: 11, padding: '2px 8px' }}>Unclear</span>}</h4>
                  <p>{a.text_en || a.text}</p>
                  {showGloss && a.text_en && <p className="orig" lang={c.lang}>{a.text}</p>}
                  {showGloss && !a.text_en && <p className="orig">English gloss needs Live voice (Sarvam key).</p>}
                </div>
              ))}
              <div className="card-sec facts">
                <div><div className="k">Expected pay</div><div className="v">{sc.pay ? `${rupees(sc.pay)}/month` : 'Not stated'}</div></div>
                <div><div className="k">Can join</div><div className="v">{sc.join || 'Not stated'}</div></div>
                <div><div className="k">Asked about</div><div className="v">{sc.asked.length ? sc.asked.join(', ') : 'Nothing'}</div></div>
              </div>
            </div>
          )}

          <div className="actions">
            <button className="btn btn-black btn-lg" disabled={busy || c.decision === 'confirmed'} onClick={() => decide('confirm')}>
              {c.decision === 'confirmed' ? <><Check size={18} /> Interview confirmed</> : 'Confirm interview'}
            </button>
            <button className="btn btn-outline btn-lg" onClick={() => setAskReason((v) => !v)} disabled={busy}>Mark not fit (reason needed)</button>
          </div>
          {askReason && (
            <form className="reason-box" onSubmit={(e) => { e.preventDefault(); decide('not_fit'); }}>
              <label htmlFor="reason" className="sr-only">Reason</label>
              <input id="reason" autoFocus placeholder="Reason, for example: wants day shift only" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="btn btn-black" disabled={reason.trim().length < 3 || busy}>Save</button>
            </form>
          )}
          {c.decision === 'not_fit' && (
            <div className="decision bad"><X size={16} /> Marked not fit by recruiter: {c.decisionReason}
              <button className="btn btn-ghost btn-sm" onClick={() => decide('undo')}>Undo</button>
            </div>
          )}
          {c.decision === 'calling_myself' && <div className="decision"><PhoneCall size={16} /> You are calling {c.phone}</div>}
          {error && <p className="form-error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
        </div>

        <aside className="rec" aria-label="Call recording and transcript">
          <div className="rec-head">
            <h3>Call recording</h3>
            <button className="play-btn" onClick={toggleReplay} disabled={!c.turns.length} aria-label={replay.playing ? 'Pause replay' : 'Play replay'}>
              {replay.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 3 }} />}
            </button>
          </div>
          <div className="rec-wave">
            <Waveform active={replay.playing} bars={12} />
            <span>{fmtClock(replay.elapsed)} / {fmtClock(c.duration || 0)}</span>
          </div>
          <div className="rec-label">TRANSCRIPT · {LANG_EN[c.lang]?.toUpperCase()}{showGloss ? ' WITH ENGLISH' : ''}</div>
          <div className="rec-scroll">
            {c.turns.length === 0 && <p style={{ color: 'var(--faint)', fontSize: 14 }}>No conversation yet.</p>}
            <div className="bubbles">
              {c.turns.map((t, i) => (
                <div
                  key={t.id}
                  ref={(el) => { bubbleRefs.current[t.id] = el; }}
                  className={`bubble ${t.speaker === 'bot' ? 'bot' : 'me'} ${replay.index === i ? 'speaking-now' : ''}`}
                  style={t.kind === 'readback' ? { border: '1.5px solid var(--accent)' } : undefined}
                >
                  <div lang={c.lang}>{t.text}</div>
                  {showGloss && t.text_en && <div className="gloss">{t.text_en}</div>}
                  {t.agent?.type === 'understood' && <div className="agent-note" title="The rules could not parse this reply; the Sarvam AI agent interpreted it, then the same rules decided."><Sparkles size={11} /> AI understood: {t.agent.value}</div>}
                  {t.agent?.type === 'question' && <div className="agent-note"><Sparkles size={11} /> Asked a question; AI answered</div>}
                  {t.agent?.type === 'answer' && <div className="agent-note"><Sparkles size={11} /> AI answer from job facts</div>}
                </div>
              ))}
            </div>
          </div>
          <div className="rec-foot">
            {c.turns.length ? 'Consent to record stated at the start of the call. Replay uses a synthesised voice.' : ''}
          </div>
        </aside>
      </div>
    </Shell>
  );
}

function Shell({ children, backTo = '/admin/jobs', backLabel = 'Jobs' }) {
  return (
    <div>
      <div className="topbar">
        <Link to={backTo} className="back-pill" title={`Back to ${backLabel}`}><ChevronLeft size={18} /> {backLabel}</Link>
        <Logo to="/admin" />
        <div className="right"><span className="agency-name">QuickStaff · Pune</span><ModeBadge /><Link to="/admin/logout" className="btn btn-outline btn-sm">Log out</Link></div>
      </div>
      {children}
    </div>
  );
}

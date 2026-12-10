import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, Check, ChevronLeft, Copy, HelpCircle, Lock, MessageCircle, Pause, Phone, PhoneCall, Play, Sparkles, X } from 'lucide-react';
import { api } from '../../api.js';
import { Avatar, Waveform, fmtClock, fmtDuration, seedOf } from '../../components.jsx';
import { createVoice } from '../../voice.js';
import { useStatus } from '../../status.jsx';
import { LANG_EN } from '../../i18n.js';
import Shell, { ErrorBox, Loading, clock, inr } from './Shell.jsx';
import { fmtPhone } from './Candidates.jsx';

// One caller's scorecard as its own page, in the layout of the original app:
// a navy header, contact details, must-have tiles, answers and actions, and the call on the right.
const STATUS = { fit: 'Shortlisted', rematched: 'Shortlisted (other job)', review: 'Needs review', callback: 'Call back', calling: 'Calling', on_call: 'On the call', not_fit: 'Not fit' };

export default function CandidatePage() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const { id: jobId, cid, id: plainId } = useParams();
  const id = cid || plainId;
  const backTo = cid ? `/admin/jobs/${jobId}/candidates` : '/admin/today'; // All callers is hidden from the menu for now
  const status = useStatus();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [askReason, setAskReason] = useState(false);
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);
  const [replay, setReplay] = useState({ playing: false, index: -1, elapsed: 0 });
  const voiceRef = useRef(null);
  const stopRef = useRef(false);
  const bubbleRefs = useRef({});

  const load = () => api.get(`/admin/scorecards/${id}`).then(setC).catch((e) => setError(e.message));
  useEffect(() => {
    setC(null); load();
    return () => { stopRef.current = true; voiceRef.current?.cancel(); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (action, extra = {}) => {
    setBusy(true); setError('');
    try {
      if (action === 'joined') await api.post(`/admin/candidates/${id}/joined`);
      else await api.post(`/admin/candidates/${id}/decision`, { action, ...extra });
      setAskReason(false);
      await load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  if (error && !c) return <><Link to={backTo} className="back-pill"><ChevronLeft size={18} /> Back</Link><ErrorBox error={error} /></>;
  if (!c) return <Loading />;

  const sc = c.scorecard || {};
  const firstName = c.name.split(' ')[0];
  // A real phone call has its own transcript; otherwise the turns of the browser call.
  const turns = c.phoneCall?.transcript?.length
    ? c.phoneCall.transcript.map((t, i) => ({ id: i, speaker: t.role === 'worker' ? 'me' : 'bot', text: t.local || t.en, text_en: t.local ? t.en : '' }))
    : c.turns || [];
  const showGloss = c.lang !== 'en';
  const duration = c.duration || c.phoneCall?.duration || 0;
  const label = c.placed ? 'Joined' : STATUS[c.status] || c.status;
  const headPill = c.fit?.total ? `${label} · ${c.fit.met} of ${c.fit.total} must-haves` : label;
  const canBook = ['fit', 'rematched', 'review'].includes(c.status) && c.slot;
  const intentWhy = c.intent ? `${c.intent.met} of ${c.intent.total} signals: ${c.intent.signals.filter((s) => s.met).map((s) => s.why.charAt(0).toLowerCase() + s.why.slice(1)).join(', ')}.` : '';

  // "Play the call": the recording when the phone line kept one, otherwise a replay with a synthesised voice.
  const toggleReplay = async () => {
    if (replay.playing) {
      stopRef.current = true; voiceRef.current?.cancel();
      setReplay((r) => ({ ...r, playing: false }));
      return;
    }
    stopRef.current = false;
    const v = createVoice({ lang: c.lang, live: status.mode === 'live' });
    voiceRef.current = v;
    const from = replay.index >= 0 && replay.index < turns.length - 1 ? replay.index : 0;
    for (let i = from; i < turns.length; i++) {
      if (stopRef.current) return;
      const t = turns[i];
      setReplay({ playing: true, index: i, elapsed: t.offset || 0 });
      bubbleRefs.current[t.id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      await v.speak(t.text);
      await new Promise((r) => setTimeout(r, 250));
    }
    setReplay({ playing: false, index: -1, elapsed: 0 });
  };

  return (
    <>
      <Link to={backTo} className="back-pill" style={{ marginBottom: 16 }}><ChevronLeft size={18} /> {cid ? 'Back to job' : 'Today'}</Link>
      <div className="sc-wrap">
        <div>
          <header className="sc-head">
            <Avatar initials={c.initials} seed={seedOf(c.name)} />
            <div>
              <h1>{c.name}</h1>
              <div className="meta">{[c.job ? `${c.job.number} ${c.job.label}` : 'No job picked', c.language, c.area ? `lives in ${c.area}${c.km !== null && c.km !== undefined ? `, ${c.km} km` : ''}` : null, duration ? fmtDuration(duration) : null].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="right">
              <span className="pill">{headPill}</span>
              {c.slot && !c.placed && c.status !== 'not_fit' && <span className="when">Interview {c.slotLabel}</span>}
              {c.status === 'callback' && c.retryAt && <span className="when">Kaamyab retries at {c.retryAt}</span>}
            </div>
          </header>

          <section className="contact-card" aria-label="Contact details">
            <div><div className="k">Mobile</div><div className="v">{c.locked ? <span className="hint-line"><Lock size={14} /> After they say yes</span> : fmtPhone(c.phone)}</div></div>
            <div><div className="k">Called</div><div className="v">{c.calledAt || c.appliedAt ? new Date(c.calledAt || c.appliedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–'}</div></div>
            <div><div className="k">Came from</div><div className="v">{c.referrer ? `Referred by ${c.referrer}` : c.channel}</div></div>
            {!c.locked && c.phone && (
              <div className="contact-actions">
                <a className="btn btn-primary btn-sm" href={`tel:+91${c.phone}`}><Phone size={14} /> Call</a>
                <a className="btn btn-outline btn-sm" href={`https://wa.me/91${c.phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>
                <button className="btn btn-outline btn-sm" onClick={() => { navigator.clipboard?.writeText(c.phone); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                  <Copy size={14} /> {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </section>
          <div style={{ height: 16 }} />

          {c.slot && !c.placed && c.status !== 'not_fit' && (
            <div className="iv-line" style={{ marginTop: 0 }}>
              <b>Interview: {c.slotLabel}</b>
              <span>{c.decision === 'confirmed' ? 'Confirmed. After they join, mark them as joined.' : `${firstName} picked this time on the call. Confirm it, or call them to change it.`}</span>
            </div>
          )}
          {c.status === 'review' && sc.review?.length > 0 && (
            <div className="banner" role="note"><AlertTriangle size={18} style={{ flex: 'none', marginTop: 1 }} /><span>Needs a person: {sc.review.join(' · ')}.</span></div>
          )}
          {c.status === 'callback' && (
            <div className="banner blue" role="note"><PhoneCall size={18} style={{ flex: 'none', marginTop: 1 }} /><span>{c.note || 'Call dropped'}. Kaamyab will call again{c.retryAt ? ` at ${c.retryAt}` : ''}.</span></div>
          )}
          {c.status === 'rematched' && sc.rematch && (
            <div className="banner blue" role="note"><HelpCircle size={18} style={{ flex: 'none', marginTop: 1 }} /><span>Missed a must-have for this job, so Kaamyab offered the {sc.rematch.label} job on the same call, and {firstName} said yes.</span></div>
          )}

          <div className="score-pair" style={{ marginTop: 0 }}>
            <div className="score"><div className="k">Fit<span className="est">estimate</span></div><div className="v">{c.fit?.pct ?? '–'}{c.fit?.pct !== null && c.fit?.pct !== undefined ? '%' : ''}</div><div className="s">{c.fit ? `${c.fit.met} of ${c.fit.total} must-haves met` : c.job ? 'Not reached on the call' : 'No job picked'}</div></div>
            <div className="score"><div className="k">Intent<span className="est">estimate</span></div><div className="v">{c.intent?.pct ?? '–'}{c.intent ? '%' : ''}</div><div className="s">{intentWhy || 'Not reached on the call'}</div></div>
          </div>

          {c.must?.length > 0 && (
            <div className="tiles" style={{ marginTop: 0 }}>
              {c.must.map((m) => (
                <div key={m.key} className={`tile ${m.pass === false ? 'fail' : m.pass === null ? 'unknown' : ''}`}>
                  <div className="tile-label">
                    {m.pass === true ? <Check size={15} strokeWidth={3} /> : m.pass === false ? <X size={15} strokeWidth={3} /> : <HelpCircle size={15} />}
                    {m.label}
                  </div>
                  <div className="tile-value">{m.evidence}</div>
                </div>
              ))}
            </div>
          )}

          <div className="card">
            {(sc.answers || []).map((a) => (
              <div className="card-sec" key={a.label}>
                <h4>{a.label}{a.unclear && <span className="pill review" style={{ fontSize: 11, padding: '2px 8px', marginLeft: 8 }}>Unclear</span>}</h4>
                <p>{a.text_en || a.text}</p>
                {showGloss && a.text_en && <p className="orig" lang={c.lang}>{a.text}</p>}
              </div>
            ))}
            <div className="card-sec facts">
              <div><div className="k">Expected pay</div><div className="v">{sc.pay ? `${inr(sc.pay)} a month` : 'Not said'}</div></div>
              <div><div className="k">Can join</div><div className="v">{sc.join || 'Not said'}</div></div>
              <div><div className="k">Asked about</div><div className="v">{[...(sc.asked || []).filter((a) => a !== 'Other'), ...(sc.otherQuestions || []).map((q) => q.text_en || q.text || q)].join(', ') || 'Nothing'}</div></div>
            </div>
            <div className="card-sec facts">
              <div><div className="k">Read-back</div><div className="v">{c.terms ? (c.terms.ok ? `Confirmed at ${clock(c.terms.at)}` : 'Did not accept') : 'Not reached'}</div></div>
              <div><div className="k">Other jobs</div><div className="v">{c.pool ? (c.pool.consent ? 'Can be called' : 'Does not want calls') : 'Not asked'}</div></div>
              <div><div className="k">Summary</div><div className="v" style={{ fontWeight: 500 }}>{c.summary || '–'}</div></div>
            </div>
          </div>

          <ErrorBox error={error} />
          <div className="actions">
            {c.placed ? <span className="hint-line"><span className="dot ok" />Joined. Hidden from every other agency's candidate lists.</span> : (
              <>
                {canBook && c.decision !== 'confirmed' && <button className="btn btn-black btn-lg" disabled={busy} onClick={() => act('confirm')}>Confirm interview</button>}
                {c.decision === 'confirmed' && <button className="btn btn-black btn-lg" disabled={busy} onClick={() => act('joined')}><Check size={18} /> Mark as joined</button>}
                {c.decision !== 'calling_myself' && !c.locked && <button className="btn btn-outline btn-lg" disabled={busy} onClick={() => act('call')}>Call myself</button>}
                {c.decision !== 'not_fit' && c.status !== 'not_fit' && <button className="btn btn-outline btn-lg" disabled={busy} onClick={() => setAskReason((v) => !v)}>Mark not fit (reason needed)</button>}
              </>
            )}
          </div>
          {askReason && (
            <form className="reason-box" onSubmit={(e) => { e.preventDefault(); act('not_fit', { reason }); }}>
              <label htmlFor="reason" className="sr-only">Reason</label>
              <input id="reason" autoFocus placeholder="Reason, for example: wants day shift only" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="btn btn-black" disabled={reason.trim().length < 3 || busy}>Save</button>
            </form>
          )}
          {c.decision === 'not_fit' && (
            <div className="decision bad"><X size={16} /> Marked not fit: {c.decisionReason}
              <button className="btn btn-ghost btn-sm" onClick={() => act('undo')}>Undo</button>
            </div>
          )}
          {c.decision === 'calling_myself' && (
            <div className="decision"><PhoneCall size={16} /> You are calling {fmtPhone(c.phone)}
              <button className="btn btn-ghost btn-sm" onClick={() => act('undo')}>Undo</button>
            </div>
          )}
        </div>

        <aside className="rec" aria-label="Call recording and transcript">
          <div className="rec-head">
            <h3>{c.phoneCall?.hasRecording ? 'Call recording' : 'The call'}</h3>
            {!c.phoneCall?.hasRecording && (
              <button className="play-btn" onClick={toggleReplay} disabled={!turns.length} aria-label={replay.playing ? 'Pause replay' : 'Play replay'}>
                {replay.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" style={{ marginLeft: 3 }} />}
              </button>
            )}
          </div>
          {c.phoneCall?.hasRecording
            ? <audio controls preload="none" src={`/api/admin/candidates/${c.id}/recording`} style={{ width: '100%', margin: '12px 0 4px' }} />
            : (
              <div className="rec-wave">
                <Waveform active={replay.playing} bars={12} />
                <span>{fmtClock(replay.elapsed)} / {fmtClock(duration)}</span>
              </div>
            )}
          <div className="rec-label">TRANSCRIPT · {LANG_EN[c.lang]?.toUpperCase()}{showGloss ? ' WITH ENGLISH' : ''}</div>
          <div className="rec-scroll">
            {turns.length === 0 && <p style={{ color: 'var(--call-muted)', fontSize: 14 }}>No conversation yet.</p>}
            <div className="bubbles">
              {turns.map((t, i) => (
                <div key={t.id} ref={(el) => { bubbleRefs.current[t.id] = el; }}
                  className={`bubble ${t.speaker === 'bot' ? 'bot' : 'me'} ${replay.index === i ? 'speaking-now' : ''}`}
                  style={t.kind === 'readback' ? { border: '1.5px solid var(--accent)' } : undefined}>
                  <div lang={c.lang}>{t.text}</div>
                  {showGloss && t.text_en && <div className="gloss">{t.text_en}</div>}
                  {t.agent?.type === 'understood' && <div className="agent-note" title="The rules could not parse this reply; the AI read it, then the same rules decided."><Sparkles size={11} /> AI understood: {t.agent.value}</div>}
                  {t.agent?.type === 'answer' && <div className="agent-note"><Sparkles size={11} /> Answered from the job record</div>}
                </div>
              ))}
            </div>
          </div>
          <div className="rec-foot">{turns.length ? `Consent to record stated at the start of the call.${c.phoneCall?.hasRecording ? '' : ' Replay uses a synthesised voice.'}` : ''}</div>
        </aside>
      </div>
    </>
  );
}

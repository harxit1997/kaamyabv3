import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, CalendarClock, Check, ChevronDown, ChevronLeft, Copy, HelpCircle, Lock, MessageCircle, Minus, Pause, Phone, PhoneCall, Play, Sparkles, X } from 'lucide-react';
import { api } from '../../api.js';
import { Avatar, Waveform, fmtClock, fmtDuration, seedOf } from '../../components.jsx';
import { createVoice } from '../../voice.js';
import { useStatus } from '../../status.jsx';
import { LANG_EN } from '../../i18n.js';
import Shell, { ErrorBox, Loading, clock, inr } from './Shell.jsx';
import { fmtPhone } from './Candidates.jsx';
import { adminLocale, useT } from './lang.jsx';

// One caller's scorecard as its own page, in the layout of the original app:
// a navy header, contact details, must-have tiles, answers and actions, and the call on the right.
// A worker Kaamyab called for this job who has not said yes yet (name and number hidden).
const LEAD = { calling: 'Calling now', declined: 'Not interested in this job', no_answer: 'No answer', placed: 'Already working' };
const STATUS = { fit: 'Shortlisted', rematched: 'Shortlisted (other job)', review: 'Needs review', callback: 'Call back', calling: 'Calling', on_call: 'On the call', not_fit: 'Not fit' };

/** A caller who picked none of the open jobs: what they want and what they told us, in place of fit and intent. */
function GeneralProfile({ g }) {
  const t = useT();
  const said = (v) => v || t('Not said');
  const yesNo = (v) => (v === true ? t('Yes') : v === false ? t('No') : t('Not said'));
  const pay = g.pay ? (g.pay.unit === 'day' ? t('{pay} a day', { pay: inr(g.pay.value) }) : t('{pay} a month', { pay: inr(g.pay.value) })) : t('Not said');
  return (
    <section className="sc-sec">
      <h3 className="sc-h">{t('Wanted other work')}</h3>
      <p className="tab-help" style={{ margin: '0 0 12px' }}>{t('None of your open jobs fit. Post a job for this work to call them back.')}</p>
      <div className="sc-facts" style={{ padding: 0, border: 0 }}>
        <div><div className="k">{t('Wants')}</div><div className="v">{said(g.wanted)}</div></div>
        <div><div className="k">{t('Experience')}</div><div className="v">{said(g.experience)}</div></div>
        <div><div className="k">{t('Lives in')}</div><div className="v">{said(g.area)}</div></div>
        <div><div className="k">{t('Aadhaar')}</div><div className="v">{yesNo(g.aadhaar)}</div></div>
        <div><div className="k">{t('Age')}</div><div className="v">{g.age || t('Not said')}</div></div>
        <div><div className="k">{t('Expected pay')}</div><div className="v">{pay}</div></div>
        <div><div className="k">{t('Can join')}</div><div className="v">{said(g.join)}</div></div>
        <div><div className="k">{t('Other jobs')}</div><div className="v">{g.moreCalls === true ? t('Can be called') : g.moreCalls === false ? t('Does not want calls') : t('Not asked')}</div></div>
      </div>
    </section>
  );
}

export default function CandidatePage() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const { id: jobId, cid, id: plainId } = useParams();
  const id = cid || plainId;
  const backTo = cid ? `/admin/jobs/${jobId}/candidates` : '/admin/callers'; // a caller with no job: back to Callers
  const navigate = useNavigate();
  // Back to the list it was opened from (the job's candidates or its calls); opened directly, to backTo.
  const fromList = window.history.state?.idx > 0;
  const goBack = (e) => { if (fromList) { e.preventDefault(); navigate(-1); } };
  const status = useStatus();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [askReason, setAskReason] = useState(false);
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [replay, setReplay] = useState({ playing: false, index: -1, elapsed: 0 });
  // The clock moves every second while the replay plays, not only when a new line starts.
  useEffect(() => {
    if (!replay.playing) return undefined;
    const id = setInterval(() => setReplay((r) => (r.playing ? { ...r, elapsed: r.elapsed + 1 } : r)), 1000);
    return () => clearInterval(id);
  }, [replay.playing]);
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

  if (error && !c) return <><Link to={backTo} className="back-pill"><ChevronLeft size={18} /> {t('Back')}</Link><ErrorBox error={error} /></>;
  if (!c) return <Loading />;

  const sc = c.scorecard || {};
  const firstName = c.name.split(' ')[0];
  // A real phone call has its own transcript; otherwise the turns of the browser call.
  const turns = c.phoneCall?.transcript?.length
    ? c.phoneCall.transcript.map((x, i) => ({ id: i, speaker: x.role === 'worker' ? 'me' : 'bot', text: x.local || x.en, text_en: x.local ? x.en : '' }))
    : c.turns || [];
  const showGloss = c.lang !== 'en';
  const duration = c.duration || c.phoneCall?.duration || 0;
  // A caller who wanted none of the jobs finished their call: not "Not fit" for anything.
  const label = c.placed ? t('Joined') : c.general && c.status === 'not_fit' ? t('Wanted other work') : c.locked && LEAD[c.lead?.status] ? t(LEAD[c.lead.status]) : STATUS[c.status] ? t(STATUS[c.status]) : c.status;
  // Before this call gives a fit, the fit, intent and must-haves come from their last call.
  const pf = c.profile;
  const fit = pf ? pf.fit : c.fit;
  const must = pf ? pf.must : c.must || [];
  const headPill = !pf && c.fit?.total ? t('{status} · {met} of {total} must-haves', { status: label, met: c.fit.met, total: c.fit.total }) : label;
  const canBook = ['fit', 'rematched', 'review'].includes(c.status) && c.slot;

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
      const turn = turns[i];
      setReplay((r) => ({ playing: true, index: i, elapsed: Math.max(turn.offset || 0, i === from ? (turn.offset || 0) : r.elapsed) }));
      bubbleRefs.current[turn.id]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      await v.speak(turn.text);
      await new Promise((r) => setTimeout(r, 250));
    }
    setReplay({ playing: false, index: -1, elapsed: 0 });
  };

  return (
    <>
      <Link to={backTo} onClick={goBack} className="back-pill" style={{ marginBottom: 16 }}><ChevronLeft size={18} /> {fromList ? t('Back') : cid ? t('Back to job') : t('Today')}</Link>
      <div className="sc-wrap">
        <div>
          <article className="sc-card">
          <header className="sc-head">
            <Avatar initials={c.initials} seed={seedOf(c.name)} />
            <div>
              <h1>{c.name}</h1>
              <div className="meta">{[c.job ? `${c.job.number} ${c.job.label}` : t('No job picked'), c.language, c.area ? (c.km !== null && c.km !== undefined ? t('lives in {area}, {km} km', { area: c.area, km: c.km }) : t('lives in {area}', { area: c.area })) : null, duration ? fmtDuration(duration) : null].filter(Boolean).join(' · ')}</div>
            </div>
            <div className="right">
              <span className="pill">{headPill}</span>
              {c.status === 'callback' && c.retryAt && <span className="when">{t('Kaamyab retries at {time}', { time: c.retryAt })}</span>}
            </div>
          </header>

          <section className="sc-sec sc-contact" aria-label={t('Contact details')}>
            <button type="button" className="sc-toggle" aria-expanded={showContact} onClick={() => setShowContact((v) => !v)}>
              <span>{t('See contact info')}</span>
              <span className="sc-toggle-peek">{c.locked ? t('Number after they say yes') : fmtPhone(c.phone)}</span>
              <ChevronDown size={18} className={showContact ? 'flip' : ''} />
            </button>
            {showContact && (
              <div className="sc-contact-body">
                <div className="sc-facts">
                  <div><div className="k">{t('Mobile')}</div><div className="v">{c.locked ? <span className="hint-line"><Lock size={14} /> {t('After they say yes')}</span> : fmtPhone(c.phone) || '–'}</div></div>
                  <div><div className="k">{t('Called')}</div><div className="v">{c.calledAt || c.appliedAt ? new Date(c.calledAt || c.appliedAt).toLocaleString(adminLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '–'}</div></div>
                  {c.heardFrom && <div><div className="k">{t('Heard about the job')}</div><div className="v">{c.heardFrom}</div></div>}
                  {c.workerId && <div><div className="k">{t('History')}</div><div className="v"><Link className="link-accent" to={`/admin/workers/${c.workerId}`}>{t('See call history')}</Link></div></div>}
                </div>
                {!c.locked && c.phone && (
                  <div className="contact-actions">
                    <a className="btn btn-primary btn-sm" href={`tel:+91${c.phone}`}><Phone size={14} /> {t('Call')}</a>
                    <a className="btn btn-outline btn-sm" href={`https://wa.me/91${c.phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>
                    <button className="btn btn-outline btn-sm" onClick={() => { navigator.clipboard?.writeText(c.phone); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                      <Copy size={14} /> {copied ? t('Copied') : t('Copy')}
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {c.status === 'review' && sc.review?.length > 0 && (
            <div className="sc-note warn" role="note"><AlertTriangle size={18} /><span>{t('Needs a person: {reasons}.', { reasons: sc.review.join(' · ') })}</span></div>
          )}
          {c.status === 'callback' && (
            <div className="sc-note" role="note"><PhoneCall size={18} /><span>{c.note || t('Call dropped')}. {c.retryAt ? t('Kaamyab will call again at {time}.', { time: c.retryAt }) : t('Kaamyab will call again.')}</span></div>
          )}
          {c.status === 'rematched' && sc.rematch && (
            <div className="sc-note" role="note"><HelpCircle size={18} /><span>{t('Missed a must-have for this job, so Kaamyab offered the {job} job on the same call, and {name} said yes.', { job: sc.rematch.label, name: firstName })}</span></div>
          )}

          {c.slot && !c.placed && c.status !== 'not_fit' && (
            <section className={`sc-ivbar${c.decision === 'confirmed' ? ' done' : ''}`}>
              <CalendarClock size={20} />
              <div>
                <div className="k">{c.decision === 'confirmed' ? t('Interview confirmed') : t('Interview scheduled')}: <b>{c.slotLabel}</b></div>
                <div className="s">{c.decision === 'confirmed' ? t('After they join, mark them as joined.') : t('{name} picked this time on the call. Confirm it, or call them to change it.', { name: firstName })}</div>
              </div>
            </section>
          )}

          {c.general && <GeneralProfile g={c.general} />}

          {!c.general && <section className="sc-sec sc-scores">
            <div className="sc-score">
              <div className="k">{t('Fit')}<span className="est">{t('estimate')}</span></div>
              <div className="v">{fit?.pct ?? '–'}{fit?.pct !== null && fit?.pct !== undefined ? '%' : ''}</div>
              <div className="s">{fit ? t('{met} of {total} must-haves met', { met: fit.met, total: fit.total }) : c.job ? t('Not reached on the call') : t('No job picked')}</div>
            </div>
            <div className="sc-score">
              <div className="k">{t('Intent')}<span className="est">{t('estimate')}</span></div>
              <div className="v">{pf ? pf.intent ?? '–' : c.intent?.pct ?? '–'}{(pf ? pf.intent !== null : c.intent) ? '%' : ''}</div>
              {!pf && c.intent ? (
                <>
                  <div className="s">{t('{met} of {total} signals', { met: c.intent.met, total: c.intent.total })}</div>
                  <ul className="sc-signals">
                    {c.intent.signals.map((x) => (
                      <li key={x.key} className={x.met ? 'ok' : 'no'}>{x.met ? <Check size={14} strokeWidth={3} /> : <Minus size={14} strokeWidth={3} />}<span>{x.why}</span></li>
                    ))}
                  </ul>
                </>
              ) : <div className="s">{(pf && pf.intentWhy) || t('Not reached on the call')}</div>}
            </div>
          </section>}

          {pf && <p className="sc-sec tab-help" style={{ margin: 0 }}>{t("This call did not reach the job's must-haves, so fit, intent and must-haves below are from their last call to Kaamyab.")}</p>}
          {must.length > 0 && (
            <section className="sc-sec">
              <h3 className="sc-h">{t('Must-haves')}</h3>
              <div className="kv sc-must">
                {must.map((m) => (
                  <div key={m.key} className={m.pass === false ? 'fail' : m.pass === null ? 'unknown' : 'ok'}>
                    <span className="k"><span className="ic">{m.pass === true ? <Check size={14} strokeWidth={3} /> : m.pass === false ? <X size={14} strokeWidth={3} /> : <HelpCircle size={14} />}</span>{m.label}</span>
                    <span className="v"><b>{m.evidence}</b>{m.detail && <span className="det"> · {m.detail}</span>}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(sc.answers || []).length > 0 && (
            <section className="sc-sec">
              <h3 className="sc-h">{t('Their answers')}</h3>
              {(sc.answers || []).map((a) => (
                <div className="sc-answer" key={a.label}>
                  <div className="q">{a.label}{a.unclear && <span className="pill review" style={{ fontSize: 11, padding: '2px 8px', marginLeft: 8 }}>{t('Unclear')}</span>}</div>
                  <p>{a.text_en || a.text}</p>
                  {showGloss && a.text_en && <p className="orig" lang={c.lang}>{a.text}</p>}
                </div>
              ))}
            </section>
          )}

          {!c.general && <section className="sc-sec sc-facts">
            <div><div className="k">{t('Expected pay')}</div><div className="v">{sc.pay ? t('{pay} a month', { pay: inr(sc.pay) }) : t('Not said')}</div></div>
            <div><div className="k">{t('Can join')}</div><div className="v">{sc.join || t('Not said')}</div></div>
            <div><div className="k">{t('Asked about')}</div><div className="v">{[...(sc.asked || []).filter((a) => a !== 'Other'), ...(sc.otherQuestions || []).map((q) => q.text_en || q.text || q)].join(', ') || t('Nothing')}</div></div>
            <div><div className="k">{t('Read-back')}</div><div className="v">{c.terms ? (c.terms.ok ? t('Confirmed at {time}', { time: clock(c.terms.at) }) : t('Did not accept')) : t('Not reached')}</div></div>
            <div><div className="k">{t('Other jobs')}</div><div className="v">{c.pool ? (c.pool.consent ? t('Can be called') : t('Does not want calls')) : t('Not asked')}</div></div>
          </section>}
          </article>

          <ErrorBox error={error} />
          {!c.locked && <div className="actions">
            {c.placed ? <span className="hint-line"><span className="dot ok" />{t("Joined. Hidden from every other agency's candidate lists.")}</span> : (
              <>
                {canBook && c.decision !== 'confirmed' && <button className="btn btn-black btn-lg" disabled={busy} onClick={() => act('confirm')}>{t('Confirm interview')}</button>}
                {c.decision === 'confirmed' && <button className="btn btn-black btn-lg" disabled={busy} onClick={() => act('joined')}><Check size={18} /> {t('Mark as joined')}</button>}
                {!c.general && c.decision !== 'not_fit' && c.status !== 'not_fit' && <button className="btn btn-outline btn-lg" disabled={busy} onClick={() => setAskReason((v) => !v)}>{t('Mark not fit')}</button>}
              </>
            )}
          </div>}
          {askReason && (
            <form className="reason-box" onSubmit={(e) => { e.preventDefault(); act('not_fit', { reason }); }}>
              <label htmlFor="reason" className="sr-only">{t('Reason')}</label>
              <input id="reason" autoFocus placeholder={t('Reason, for example: wants day shift only')} value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="btn btn-black" disabled={reason.trim().length < 3 || busy}>{t('Save')}</button>
            </form>
          )}
          {c.decision === 'not_fit' && (
            <div className="decision bad"><X size={16} /> {t('Marked not fit: {reason}', { reason: c.decisionReason })}
              <button className="btn btn-ghost btn-sm" onClick={() => act('undo')}>{t('Undo')}</button>
            </div>
          )}
          {c.decision === 'calling_myself' && (
            <div className="decision"><PhoneCall size={16} /> {t('You are calling {phone}', { phone: fmtPhone(c.phone) })}
              <button className="btn btn-ghost btn-sm" onClick={() => act('undo')}>{t('Undo')}</button>
            </div>
          )}
        </div>

        <aside className="rec" aria-label={t('Call recording and transcript')}>
          <div className="rec-head">
            <h3>{c.phoneCall?.hasRecording ? t('Call recording') : t('The call')}</h3>
            {!c.phoneCall?.hasRecording && (
              <button className="play-btn" onClick={toggleReplay} disabled={!turns.length} aria-label={replay.playing ? t('Pause replay') : t('Play replay')}>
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
          <div className="rec-label">{(showGloss ? t('Transcript · {lang} with English', { lang: t(LANG_EN[c.lang] || '') }) : t('Transcript · {lang}', { lang: t(LANG_EN[c.lang] || '') })).toUpperCase()}</div>
          <div className="rec-scroll">
            {turns.length === 0 && <p style={{ color: 'var(--call-muted)', fontSize: 14 }}>{t('No conversation yet.')}</p>}
            <div className="bubbles">
              {turns.map((turn, i) => (
                <div key={turn.id} ref={(el) => { bubbleRefs.current[turn.id] = el; }}
                  className={`bubble ${turn.speaker === 'bot' ? 'bot' : 'me'} ${replay.index === i ? 'speaking-now' : ''}`}
                  style={turn.kind === 'readback' ? { border: '1.5px solid var(--accent)' } : undefined}>
                  <div lang={c.lang}>{turn.text}</div>
                  {showGloss && turn.text_en && <div className="gloss">{turn.text_en}</div>}
                  {turn.agent?.type === 'understood' && <div className="agent-note" title={t('The rules could not parse this reply; the AI read it, then the same rules decided.')}><Sparkles size={11} /> {t('AI understood: {value}', { value: turn.agent.value === 'true' || turn.agent.value === true ? t('Yes') : turn.agent.value === 'false' || turn.agent.value === false ? t('No') : turn.agent.value })}</div>}
                  {turn.agent?.type === 'answer' && <div className="agent-note"><Sparkles size={11} /> {t('Answered from the job record')}</div>}
                </div>
              ))}
            </div>
          </div>
          <div className="rec-foot">{turns.length ? (c.phoneCall?.hasRecording ? t('Consent to record stated at the start of the call.') : t('Consent to record stated at the start of the call. Replay uses a synthesised voice.')) : ''}</div>
        </aside>
      </div>
    </>
  );
}

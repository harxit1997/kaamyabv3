import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Keyboard, Lock, Mic, SendHorizontal, Sparkles } from 'lucide-react';
import { api } from '../api.js';
import { ModeBadge, Waveform } from '../components.jsx';
import { createVoice } from '../voice.js';
import { createRealtimeVoice } from '../realtime.js';
import { useStatus } from '../status.jsx';
import { LANG_LABEL, tr } from '../i18n.js';

/**
 * The live interview. The loop is: speak Kaamyab's prompt -> listen -> send the answer to the
 * engine -> speak the reply ... until the engine says the call is done.
 * Voice is the main input; quick yes/no buttons and typing are fallbacks.
 */
export default function Call() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  // A hiring-line call from a job link lives under /line (no login); the app's calls under /call.
  const base = location.pathname.startsWith('/line') ? '/line' : '/call';
  const status = useStatus();
  const [view, setView] = useState(null);
  const [phase, setPhase] = useState('connecting'); // connecting | speaking | listening | thinking | idle | ended
  const [interim, setInterim] = useState('');
  const [notice, setNotice] = useState('');
  const [showType, setShowType] = useState(false);
  const [typed, setTyped] = useState('');
  const [level, setLevel] = useState(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [realtime, setRealtime] = useState(false); // Sarvam realtime agent connected

  const voiceRef = useRef(null);
  const genRef = useRef(0); // bumps on every new speak/listen so stale callbacks are ignored
  const busyRef = useRef(false);
  const aliveRef = useRef(true);
  const bodyRef = useRef(null);
  const L = view?.lang || 'hi';
  // The async call loop outlives renders, so it reads the language from a ref.
  const langRef = useRef('hi');
  langRef.current = L;

  const goDone = useCallback(() => navigate(`${base}/${id}/done`, { replace: true }), [id, navigate, base]);

  const listenOnce = useCallback(async () => {
    const voice = voiceRef.current;
    const gen = ++genRef.current;
    if (!voice?.canListen) {
      setPhase('idle');
      setShowType(true);
      return;
    }
    setPhase('listening');
    setInterim('');
    const heard = await voice.listen({ onInterim: setInterim, onLevel: voice.live ? setLevel : undefined });
    if (gen !== genRef.current || !aliveRef.current || heard.cancelled) return;
    setLevel(null);
    if (heard.error) {
      setPhase('idle');
      setShowType(true);
      setNotice(heard.error === 'mic' ? tr('micBlocked', langRef.current) : heard.error === 'unsupported' ? tr('noRecognition', langRef.current) : tr('networkIssue', langRef.current));
      return;
    }
    setNotice('');
    // eslint-disable-next-line no-use-before-define
    await send(heard.silence ? { silence: true } : { text: heard.text, confidence: heard.confidence, text_en: heard.text_en || undefined });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const speakThenListen = useCallback(async (text, done) => {
    const voice = voiceRef.current;
    const gen = ++genRef.current;
    setPhase('speaking');
    const r = await voice.speak(text);
    if (gen !== genRef.current || !aliveRef.current) return;
    if (!r.spoken) setNotice(tr('voiceMissing', langRef.current));
    if (done) {
      setPhase('ended');
      setTimeout(goDone, 1400);
      return;
    }
    await listenOnce();
  }, [goDone, listenOnce]);

  const send = useCallback(async (input) => {
    if (busyRef.current) return;
    busyRef.current = true;
    ++genRef.current;
    voiceRef.current?.cancel();
    setPhase('thinking');
    setInterim('');
    // A slow reply (the AI is thinking): after 1.5 s say a short, pre-cached filler so the line
    // doesn't feel dead. The real reply cuts it off when it arrives.
    const filler = setTimeout(() => {
      if (aliveRef.current && busyRef.current) voiceRef.current?.speak(tr('filler', langRef.current));
    }, 1500);
    try {
      const v = await api.post(`/sessions/${id}/turn`, input);
      clearTimeout(filler);
      if (!aliveRef.current) return;
      setView(v);
      busyRef.current = false;
      const say = (v.newMessages || []).map((m) => m.text).join(' ');
      if (say) await speakThenListen(say, v.done);
      else if (v.done) goDone();
      else setPhase('idle');
    } catch (e) {
      clearTimeout(filler);
      busyRef.current = false;
      if (e.status === 409) return goDone();
      setNotice(e.message);
      setPhase('idle');
    }
  }, [id, goDone, speakThenListen]);

  // Load the call, then start with the greeting.
  useEffect(() => {
    aliveRef.current = true;
    if (status.loading) return undefined;
    (async () => {
      try {
        let v = await api.get(`/sessions/${id}`);
        if (v.status === 'calling') v = await api.post(`/sessions/${id}/answer`);
        if (v.done) return goDone();
        langRef.current = v.lang;
        setView(v);
        if (status.realtime && !v.demo) {
          // Sarvam realtime agent: streaming ears and voice, and the worker can interrupt.
          const rt = createRealtimeVoice({ sessionId: id, lang: v.lang });
          voiceRef.current = rt;
          setPhase('connecting');
          const ok = await rt.start();
          if (!aliveRef.current) return;
          setRealtime(ok);
        } else {
          // A Demo-mode call (usage limit reached, or no Sarvam) uses the browser's own speech.
          voiceRef.current = createVoice({ lang: v.lang, live: status.mode === 'live' && !v.demo });
        }
        if (v.lastBot) await speakThenListen(v.lastBot.text, false);
      } catch (e) {
        setError(e.message);
      }
    })();
    return () => {
      aliveRef.current = false;
      ++genRef.current;
      if (voiceRef.current?.dispose) voiceRef.current.dispose();
      else voiceRef.current?.cancel();
    };
  }, [id, status.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  // Call timer.
  useEffect(() => {
    if (!view?.startedAt) return undefined;
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - view.startedAt) / 1000)));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [view?.startedAt]);

  // Keep the newest bubble in view.
  useEffect(() => {
    const toBottom = () => bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight });
    toBottom();
    // Again after layout settles (web fonts change bubble heights).
    const t = setTimeout(toBottom, 120);
    document.fonts?.ready.then(toBottom);
    return () => clearTimeout(t);
  }, [view?.turns?.length, interim]);

  const submitTyped = (e) => {
    e.preventDefault();
    const text = typed.trim();
    if (!text) return;
    setTyped('');
    send({ text, confidence: 1 });
  };

  if (error) {
    return <div className="phone-page dark"><div className="phone dark"><div className="center-msg"><div className="error-box">{error}</div></div></div></div>;
  }

  const lastBot = view?.lastBot;
  const yesno = view?.expect === 'yesno' && phase !== 'ended';
  const isReadback = lastBot?.kind === 'readback';
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const ss = String(elapsed % 60).padStart(2, '0');

  return (
    <div className="phone-page dark">
      <div className="phone dark fixed" lang={L}>
        <header className="call-head">
          <div className="call-title">
            <div>
              {view?.flow === 'job' || !view ? (
                <>
                  <h1 lang="en">{view ? `${view.job.roleEn} interview` : 'Interview'}</h1>
                  <p>{view ? `${view.agency} · ${LANG_LABEL[L]}` : ''}</p>
                </>
              ) : (
                <>
                  <h1>{view.flow === 'invite' ? 'Kaamyab' : view.job ? `${view.agency} · ${view.job.role}` : tr('lineTitle', L, { agency: view.agency })}</h1>
                  <p>{view.flow === 'invite' ? tr('newJobCall', L) : tr('recording', L)}</p>
                </>
              )}
            </div>
            {view?.demo && <ModeBadge demo />}
            <span className="timer" aria-label="Call time">{mm}:{ss}</span>
          </div>
          <div className="progress" style={{ gridTemplateColumns: `repeat(${view?.progressSteps || 9}, 1fr)` }} role="progressbar" aria-valuemin={0} aria-valuemax={view?.progressSteps || 9} aria-valuenow={view?.progress || 0}>
            {Array.from({ length: view?.progressSteps || 9 }, (_, i) => <i key={i} className={i < (view?.progress || 0) ? 'on' : ''} />)}
          </div>
          {realtime && (
            <div className="agent-strip" lang="en">
              <span className="agent-dot" aria-hidden="true" />
              <span>Sarvam AI agent · live</span>
              <span className="agent-hint" lang={L}>{tr('canInterrupt', L)}</span>
            </div>
          )}
        </header>

        <div className="call-body" ref={bodyRef} aria-live="polite">
          <div className="bubbles">
            {view?.turns.map((t, i) => {
              const last = i === view.turns.length - 1;
              if (t.kind === 'readback') {
                return (
                  <div key={t.id} className={`bubble readback ${last && phase === 'speaking' ? 'speaking-now' : ''}`}>
                    <div className="rb-label">READ-BACK{L !== 'en' ? ` · ${tr('readback', L)}` : ''}</div>
                    <div>{t.text}</div>
                    {L !== 'en' && t.text_en && <div className="gloss">{t.text_en}</div>}
                  </div>
                );
              }
              return (
                <div key={t.id} className={`bubble ${t.speaker === 'bot' ? 'bot' : 'me'} ${last && t.speaker === 'bot' && phase === 'speaking' ? 'speaking-now' : ''}`}>
                  {t.speaker === 'bot' && t.agent?.type === 'answer' && <div className="ai-tag"><Sparkles size={11} /> {tr('aiAnswer', L)}</div>}
                  <div>{t.text}</div>
                  {L !== 'en' && t.text_en && <div className="gloss">{t.text_en}</div>}
                </div>
              );
            })}
            {phase === 'listening' && interim && <div className="bubble me interim">{interim}</div>}
          </div>
          {view?.flow !== 'job' && view?.step === 'language' && (
            <div className="trust"><Lock size={20} /><div><div>{tr('trust', L)}</div>{L !== 'en' && <div className="g" lang="en">{tr('trust', 'en')}</div>}</div></div>
          )}
          {view?.step === 'terms' && view.target && (
            <div className="slip" aria-label="Job terms">
              <div className="slip-head"><b>{tr('jobNo', L, { n: view.target.number || '' })}</b><span>{view.target.client ? `${view.target.client}, ` : ''}{view.target.area}</span></div>
              <div className="slip-row"><span className="k">{tr('pay', L)}</span><span>₹{Number(view.target.pay).toLocaleString('en-IN')} {tr('aMonth', L)}</span></div>
              <div className="slip-row"><span className="k">{tr('time', L)}</span><span>{view.target.shift}</span></div>
              <div className="slip-row"><span className="k">{tr('daysLabel', L)}</span><span>{view.target.days}</span></div>
              <div className="slip-row"><span className="k">{tr('fee', L)}</span><span>{tr('noFee', L)}</span></div>
            </div>
          )}
          {view?.flow === 'invite' && view?.step === 'consent' && view.target && (
            <div className="slip" aria-label="The new job">
              <div className="slip-head"><b>{view.target.role}</b><span>{view.agency}</span></div>
              <div className="slip-row"><span className="k">{tr('time', L)}</span><span>{view.target.shift}</span></div>
              <div className="slip-row"><span className="k">{tr('pay', L)}</span><span>₹{Number(view.target.pay).toLocaleString('en-IN')} {tr('aMonth', L)}</span></div>
              <div className="slip-row"><span className="k">{tr('where', L)}</span><span>{view.target.area}</span></div>
            </div>
          )}
        </div>

        <footer className="call-foot">
          {notice && <div className="notice" role="alert">{notice}</div>}
          <div className="status-line">
            {phase === 'speaking' && <><Waveform active /><span>{tr('speaking', L)}</span></>}
            {phase === 'listening' && <><Waveform active level={level} /><span>{tr('listening', L)}</span></>}
            {(phase === 'thinking' || phase === 'connecting') && <><div className="spinner" /><span>{tr('thinking', L)}</span></>}
            {phase === 'idle' && voiceRef.current?.canListen && (
              <>
                <button className="mic-btn" onClick={() => { setNotice(''); listenOnce(); }} aria-label={tr('tapToSpeak', L)}><Mic size={26} /></button>
                <span>{tr('tapToSpeak', L)}</span>
              </>
            )}
            {phase === 'ended' && <Waveform active={false} />}
          </div>

          {phase !== 'ended' && view?.step === 'language' && (
            <>
              <div className="choice-list" role="group" aria-label="Language">
                {[['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']].map(([k, l], i) => (
                  <button key={k} lang={k} className={`choice ${i === 0 ? 'first' : ''}`} style={{ justifyContent: 'center' }} disabled={phase === 'thinking'} onClick={() => send({ text: l, confidence: 1 })}>{l}</button>
                ))}
              </div>
              <p className="call-hint" lang={L}>{tr('keypadHint', L)}</p>
            </>
          )}
          {phase !== 'ended' && view?.step === 'pick' && view.picks?.length > 1 && (
            <>
              <div className="choice-list" role="group" aria-label="Jobs">
                {view.picks.map((j, i) => (
                  <button key={j.id} className={`choice ${i === 0 ? 'first' : ''}`} disabled={phase === 'thinking'} onClick={() => send({ text: String(i + 1), confidence: 1 })}>
                    <span className="n">{i + 1}</span>
                    <span>{j.role}<span className="sub">{j.area} · ₹{Number(j.pay).toLocaleString('en-IN')} · {j.shiftType === 'night' ? tr('night', L) : tr('day', L)}</span></span>
                  </button>
                ))}
              </div>
              <p className="call-hint">{tr('pickHint', L)}</p>
            </>
          )}
          {phase !== 'ended' && view?.flow === 'invite' && view?.step === 'consent' && <p className="call-hint">{tr('numberUnlock', L)}</p>}
          {phase !== 'ended' && (
            <div className={`call-actions ${yesno ? 'three' : ''}`}>
              <button className="btn-call-ghost" onClick={() => send({ action: 'human' })} disabled={!view}>{tr('human', L)}</button>
              {yesno ? (
                <>
                  <button className="btn-call-soft" onClick={() => send({ action: 'no' })}>{tr('no', L)}</button>
                  <button className="btn-call-white" onClick={() => send({ action: 'yes' })}>{isReadback ? tr('yesCorrect', L) : tr('yes', L)}</button>
                </>
              ) : (
                <button className="btn-call-soft" onClick={() => setShowType((v) => !v)} aria-expanded={showType}>
                  <Keyboard size={16} style={{ verticalAlign: -3, marginRight: 6 }} />{tr('typeInstead', L)}
                </button>
              )}
            </div>
          )}
          {phase !== 'ended' && showType && (
            <form className="type-row" onSubmit={submitTyped}>
              <label htmlFor="typed" className="sr-only">{tr('typePlaceholder', L)}</label>
              <input id="typed" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={tr('typePlaceholder', L)} autoComplete="off" autoFocus maxLength={300} />
              <button aria-label={tr('send', L)} disabled={!typed.trim()}><SendHorizontal size={18} /></button>
            </form>
          )}
          {phase !== 'ended' && yesno && !showType && (
            <div className="foot-row"><button className="link-btn" onClick={() => setShowType(true)}><Keyboard size={14} /> {tr('typeInstead', L)}</button></div>
          )}
        </footer>
      </div>
    </div>
  );
}

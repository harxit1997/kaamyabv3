import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useT } from './lang.jsx';

// A confirm call run in the browser (no phone line set up, or the number is not allowed for real
// calls). Kaamyab's lines show as they would be spoken on the phone; the recruiter answers for the
// worker. The same engine decides the outcome as on a real call.
// `lead`: the short availability call for a Kaamyab lead (engine/confirm.js, kind 'lead').
// `base`: '/admin', or '/shop' for a shop owner.
export default function ConfirmCall({ call, onClose, lead = false, base = '/admin' }) {
  const t = useT();
  const ref = useRef(null);
  const [lines, setLines] = useState([]);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(true);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState(null);
  const box = useRef(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [lines]);

  useEffect(() => {
    ref.current?.showModal();
    api.post(`${base}/confirm-calls/${call.id}/start`, {})
      .then((r) => { setLines([{ who: 'agent', text: r.say }]); setDone(r.done); })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false));
  }, [call.id]);

  const send = async (body, shown) => {
    setBusy(true);
    setError('');
    try {
      const r = await api.post(`${base}/confirm-calls/${call.id}/turn`, body);
      setLines((l) => [...l, ...(shown ? [{ who: 'worker', text: shown }] : []), ...(r.say ? [{ who: 'agent', text: r.say }] : [])]);
      if (r.done) { setDone(true); setOutcome(r.call.status); }
      setText('');
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  const close = () => { ref.current?.close(); onClose(done); };

  return (
    <dialog ref={ref} className="confirm-dlg cf-call" aria-labelledby="cf-call-title" onCancel={(e) => { e.preventDefault(); close(); }}>
      <h2 id="cf-call-title">{lead ? t('Availability call with {name}', { name: call.name }) : t('Confirm call with {name}', { name: call.name })}</h2>
      <p className="cf-call-help">{t('No phone call was placed. Answer as the worker would on the phone; Kaamyab decides the result the same way.')}</p>
      <div className="cf-lines" aria-live="polite" ref={box}>
        {lines.map((l, i) => (
          <div key={i} className={`cf-line ${l.who}`}>
            <span className="cf-who">{l.who === 'agent' ? 'Kaamyab' : t('Worker')}</span>
            <span>{l.text}</span>
          </div>
        ))}
      </div>
      {error && <p className="cf-err" role="alert">{error}</p>}
      {!done ? (
        <>
          <div className="cf-quick">
            <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => send({ text: 'yes' }, t('Yes'))}>{t('Yes')}</button>
            <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => send({ text: 'no' }, t('No'))}>{t('No')}</button>
            <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => send({ text: 'tomorrow' }, t('From tomorrow'))}>{t('From tomorrow')}</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => send({ silence: true }, t('(no reply)'))}>{t('No reply')}</button>
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => send({ action: 'human' }, t('I want to talk to a person'))}>{t('Wants a person')}</button>
          </div>
          <form className="cf-say" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ text: text.trim() }, text.trim()); }}>
            <label className="sr-only" htmlFor="cf-say-in">{t('What the worker says')}</label>
            <input id="cf-say-in" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Or type what the worker says')} disabled={busy} />
            <button className="btn btn-black btn-sm" disabled={busy || !text.trim()}>{t('Send')}</button>
          </form>
        </>
      ) : (
        <p className="cf-result"><b>{t('Result')}:</b> {t((lead ? LEAD_RESULT : RESULT)[outcome] || 'Call ended')}</p>
      )}
      <div className="confirm-dlg-actions">
        <button className={`btn ${done ? 'btn-black' : 'btn-outline'}`} onClick={close}>{done ? t('Done') : t('Stop for now')}</button>
      </div>
    </dialog>
  );
}

export const LEAD_RESULT = {
  confirmed: 'Wants this job: number unlocked',
  available: 'Available, but not for this job',
  not_available: 'Not looking for work now',
  human: 'Wants to talk to a person',
  unclear: 'No clear answer',
};

export const RESULT = {
  calling: 'Calling to confirm',
  confirmed: 'Confirmed: applied and free to start',
  not_available: 'Not available now',
  not_applied: 'Says they did not apply',
  human: 'Wants to talk to a person',
  unclear: 'No clear answer',
  no_answer: 'Did not pick up',
};

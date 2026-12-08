import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MapPin, Pause, Play } from 'lucide-react';
import { api } from '../api.js';
import { createVoice } from '../voice.js';
import { useStatus } from '../status.jsx';
import { useAuth } from '../auth.jsx';
import { getCallAuth } from '../callAuth.js';
import { tr } from '../i18n.js';

export default function Done() {
  const { id } = useParams();
  const status = useStatus();
  const { user, admin } = useAuth();
  const lineCaller = !user && !admin && getCallAuth()?.id === id;
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState(false);
  const voiceRef = useRef(null);

  useEffect(() => {
    api.get(`/sessions/${id}`).then(setV).catch((e) => setError(e.message));
    return () => voiceRef.current?.cancel();
  }, [id]);

  const pickSlot = async (index) => {
    setBusy(true);
    try { setV(await api.post(`/sessions/${id}/slot`, { index })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const accept = async (jobId) => {
    setBusy(true);
    try { setV(await api.post(`/sessions/${id}/accept`, { jobId })); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };

  // The WhatsApp "voice note": Kaamyab reads the pass details aloud.
  const playNote = async () => {
    if (playing) {
      voiceRef.current?.cancel();
      setPlaying(false);
      return;
    }
    const L = v.lang;
    const text = L === 'hi'
      ? `${v.firstName} जी, आपका इंटरव्यू ${v.slotLabel} को है। पता: ${v.target.address}। आधार कार्ड साथ लाइए।`
      : L === 'mr'
        ? `${v.firstName}, तुमची मुलाखत ${v.slotLabel} आहे. पत्ता: ${v.target.address}. आधार कार्ड सोबत आणा.`
        : `${v.firstName}, your interview is on ${v.slotLabel}. Address: ${v.target.address}. Please bring your Aadhaar card.`;
    voiceRef.current = createVoice({ lang: L, live: status.mode === 'live' });
    setPlaying(true);
    await voiceRef.current.speak(text);
    setPlaying(false);
  };

  const L = v?.lang || 'hi';
  const booked = v && v.slot && ['fit', 'rematched', 'review'].includes(v.status);

  return (
    <div className="phone-page">
      <div className="phone" lang={L}>
        {error && <div className="center-msg"><div className="error-box">{error}</div></div>}
        {!v && !error && <div className="center-msg"><div className="spinner" /></div>}
        {v && (
          <div className="done">
            <div className="kicker">{tr('callComplete', L)}</div>

            {(v.status === 'fit' || v.status === 'rematched') && (
              <>
                <h1>{tr('congrats', L, { name: v.firstName })}</h1>
                <p className="sub">{v.status === 'rematched' ? tr('rematchSub', L) : tr('fitSub', L)}</p>
              </>
            )}
            {v.status === 'review' && (
              <>
                <h1>{v.flow === 'job' ? tr('thanks', L, { name: v.firstName }) : tr('thanksName', L, { name: v.firstName })}</h1>
                <p className="sub">{tr('reviewSub', L, { agency: v.agency })}</p>
              </>
            )}
            {v.status === 'callback' && (
              <>
                <h1>{tr('callbackTitle', L)}</h1>
                <p className="sub">{v.retryAt ? tr('callbackSub', L, { time: v.retryAt }) : ''}</p>
              </>
            )}

            {booked && (
              <>
                <section className="pass" aria-label="Interview pass">
                  <div className="pass-top">
                    <div className="pass-row">
                      <span className="pass-label">Interview pass</span>
                      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        {v.status === 'review' && <span className="provisional">{tr('provisional', L)}</span>}
                        <span className="pass-brand">kaamyab</span>
                      </span>
                    </div>
                    <div className="pass-when">{v.slotLabel}</div>
                    <div className="pass-grid">
                      <div><div className="pass-label">Job</div><div className="v">{v.target.role}</div></div>
                      <div><div className="pass-label">Bring</div><div className="v">{tr('bring', L)}</div></div>
                    </div>
                  </div>
                  <div className="tear" aria-hidden="true" />
                  <div className="pass-bottom">
                    <div className="pass-label">Where</div>
                    <div className="v" style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }} lang="en">
                      <MapPin size={15} style={{ verticalAlign: -2, marginRight: 4 }} />{v.target.address}
                    </div>
                  </div>
                </section>

                {v.slots.length >= 2 && (
                  <div className="slot-switch" role="group" aria-label="Change interview time" style={{ gridTemplateColumns: `repeat(${v.slots.length}, 1fr)` }}>
                    {v.slots.map((s, i) => (
                      <button key={s.value} aria-pressed={v.slot === s.value} disabled={busy} onClick={() => v.slot !== s.value && pickSlot(i)}>{s.short}</button>
                    ))}
                  </div>
                )}

                <button className="wa" onClick={playNote} aria-label={`${tr('whatsapp', L)}: play voice note`}>
                  <span className="play">{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" style={{ marginLeft: 2 }} />}</span>
                  <span>
                    <b>{tr('whatsapp', L)}</b>
                    <span lang="en">{tr('voiceNote', L)}</span>
                  </span>
                </button>
              </>
            )}

            {v.status === 'not_fit' && (
              <>
                <h1>{tr('notFitTitle', L)}</h1>
                <div style={{ height: 14 }} />
                {v.failed && <div className="reason">{tr(`reason_${v.failed}`, L, { km: v.job?.maxKm || 10, range: v.job?.ageMax ? `${v.job.ageMin} – ${v.job.ageMax}` : `${v.job?.ageMin || 18}+` })}</div>}
                {v.offers.length > 0 ? (
                  <>
                    <div className="group-label" style={{ margin: '4px 2px 10px' }}>{tr('offersTitle', L)}</div>
                    {v.offers.map((o) => (
                      <div className="offer" key={o.id}>
                        <div>
                          <h3>{o.role} · {o.area}</h3>
                          <p>{o.km ? `${o.km} ${tr('away', L)} · ` : ''}{o.shift}</p>
                        </div>
                        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => accept(o.id)}>{tr('accept', L)}</button>
                      </div>
                    ))}
                  </>
                ) : (
                  <p className="sub">{tr('noOffers', L)}</p>
                )}
              </>
            )}

            {v.flow !== 'job' && v.pool && (
              <section className="pool-card" aria-label={tr('poolTitle', L)}>
                <div className="row"><b>{tr('poolTitle', L)}</b><span className={v.pool.consent ? 'on' : ''}>{v.pool.consent ? tr('poolOn', L) : tr('poolOff', L)}</span></div>
                <p>{v.pool.consent ? tr('poolOnSub', L) : tr('poolOffSub', L)}</p>
              </section>
            )}
            {v.flow !== 'job' && booked && v.referral?.code && v.referral.bonus > 0 && v.agencySlug && v.target?.number && (
              <section className="ref-card">
                <b>{tr('referTitle', L)}</b>
                <p>{tr('referSub', L, { agency: v.agency, bonus: v.referral.bonus.toLocaleString('en-IN') })}</p>
                <a className="btn btn-black btn-lg btn-block" target="_blank" rel="noreferrer"
                  href={`https://wa.me/?text=${encodeURIComponent(`${v.target.role}, ${v.target.area}. ₹${Number(v.target.pay).toLocaleString('en-IN')}. ${v.hiringNumber || ''} ${window.location.origin}/j/${v.agencySlug}/${v.target.number}?ref=${v.referral.code}&lang=${L}`)}`}>{tr('referSend', L)}</a>
              </section>
            )}

            {v.status === 'fit' && v.flow === 'job' && (
              <div className="explain" style={{ marginTop: 'auto' }}>
                <b>{tr('wrongTurn', L)}</b>
                <p>{tr('wrongTurnBody', L)}</p>
              </div>
            )}
            {lineCaller ? null : user ? (
              <div className="done-nav">
                <Link className="btn btn-outline btn-lg" to="/my">{tr('navMy', L)}</Link>
                <Link className="btn btn-soft btn-lg" to="/jobs">{tr('allJobs', L)}</Link>
              </div>
            ) : (
              <div className="done-nav"><Link className="btn btn-outline btn-lg" to="/admin/today">Back to the agency screens</Link></div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

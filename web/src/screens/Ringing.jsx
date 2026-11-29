import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Phone, Smartphone, X } from 'lucide-react';
import { api } from '../api.js';
import { startRingtone } from '../ringtone.js';
import { tr } from '../i18n.js';
import { useStatus } from '../status.jsx';

export default function Ringing() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState('');
  const [phoning, setPhoning] = useState(null); // null | 'placing' | 'placed'
  const status = useStatus();
  const stopRing = useRef(() => {});

  useEffect(() => {
    api.get(`/sessions/${id}`).then((view) => {
      if (view.status === 'on_call') return navigate(`/call/${id}`, { replace: true });
      if (view.done) return navigate(`/call/${id}/done`, { replace: true });
      setS(view);
    }).catch((e) => setError(e.message));
  }, [id, navigate]);

  useEffect(() => {
    if (!s || declined || phoning) return undefined;
    stopRing.current = startRingtone();
    if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
    return () => stopRing.current();
  }, [s, declined, phoning]);

  const answer = async () => {
    stopRing.current();
    try {
      await api.post(`/sessions/${id}/answer`);
      navigate(`/call/${id}`);
    } catch (e) {
      setError(e.message);
    }
  };

  // Real phone call through Sarvam Voice Agents instead of the in-app call.
  const callMyPhone = async () => {
    stopRing.current();
    setPhoning('placing');
    try {
      await api.post(`/sessions/${id}/phone`);
      setPhoning('placed');
    } catch (e) {
      setPhoning(null);
      setError(e.message);
    }
  };

  const decline = async () => {
    stopRing.current();
    setDeclined(true);
    api.post(`/sessions/${id}/decline`).catch(() => {});
  };

  const L = s?.lang || 'hi';
  return (
    <div className="phone-page dark">
      <div className="phone dark" lang={L}>
        {error && <div className="center-msg"><div className="error-box">{error}</div></div>}
        {!error && declined && (
          <div className="center-msg">
            <div className="orb" style={{ animation: 'none', background: 'var(--call-surface)' }}><Phone size={40} /></div>
            <p style={{ fontSize: 18, lineHeight: 1.5 }}>{tr('declined', L)}</p>
            <Link className="btn btn-dark-outline btn-lg" to="/my">{tr('navMy', L)}</Link>
          </div>
        )}
        {!error && phoning && (
          <div className="center-msg">
            <div className="orb" style={phoning === 'placing' ? undefined : { animation: 'none' }}><Smartphone size={40} /></div>
            <p style={{ fontSize: 18, lineHeight: 1.5 }}>{phoning === 'placing' ? tr('phoneCalling', L) : tr('phoneRinging', L)}</p>
            {phoning === 'placed' && <Link className="btn btn-dark-outline btn-lg" to="/my">{tr('navMy', L)}</Link>}
          </div>
        )}
        {!error && !declined && !phoning && (
          <div className="ring">
            <div className="ring-top">{tr('incoming', L)}</div>
            <div className="orb-wrap" aria-hidden="true">
              <span /><span /><span />
              <div className="orb"><Phone size={44} strokeWidth={2.2} color="#fff" /></div>
            </div>
            <h1>Kaamyab</h1>
            <div className="who" lang="en">{s ? `${s.agency} · ${s.job.roleEn} job, ${s.job.areaEn}` : ' '}</div>
            <div className="note">{tr('autoNote', L)}</div>
            <div className="ring-actions">
              <button className="round decline" onClick={decline} disabled={!s}>
                <span className="circle"><X size={28} /></span>{tr('later', L)}
              </button>
              <button className="round answer" onClick={answer} disabled={!s} autoFocus>
                <span className="circle"><Phone size={28} /></span>{tr('answer', L)}
              </button>
            </div>
            {status.phone && (
              <button className="phone-instead" onClick={callMyPhone} disabled={!s}>
                <Smartphone size={16} /> {tr('phoneInstead', L)}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

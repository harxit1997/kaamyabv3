import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Phone, X } from 'lucide-react';
import { api } from '../api.js';
import { startRingtone } from '../ringtone.js';
import { tr } from '../i18n.js';

export default function Ringing() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [s, setS] = useState(null);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState('');
  const stopRing = useRef(() => {});

  useEffect(() => {
    api.get(`/sessions/${id}`).then((view) => {
      if (view.status === 'on_call') return navigate(`/call/${id}`, { replace: true });
      if (view.done) return navigate(`/call/${id}/done`, { replace: true });
      setS(view);
    }).catch((e) => setError(e.message));
  }, [id, navigate]);

  useEffect(() => {
    if (!s || declined) return undefined;
    stopRing.current = startRingtone();
    if (navigator.vibrate) navigator.vibrate([400, 200, 400]);
    return () => stopRing.current();
  }, [s, declined]);

  const answer = async () => {
    stopRing.current();
    try {
      await api.post(`/sessions/${id}/answer`);
      navigate(`/call/${id}`);
    } catch (e) {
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
        {!error && !declined && (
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
          </div>
        )}
      </div>
    </div>
  );
}

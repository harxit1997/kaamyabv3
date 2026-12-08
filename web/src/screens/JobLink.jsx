import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Phone, Volume2 } from 'lucide-react';
import { api } from '../api.js';
import { setCallAuth } from '../callAuth.js';
import { createVoice } from '../voice.js';
import { useStatus } from '../status.jsx';

const T = {
  pay: { mr: 'पगार', hi: 'वेतन', en: 'Pay' },
  time: { mr: 'वेळ', hi: 'समय', en: 'Time' },
  days: { mr: 'दिवस', hi: 'दिन', en: 'Days' },
  fee: { mr: 'फी', hi: 'फीस', en: 'Fee' },
  noFee: { mr: 'कोणतीही फी नाही', hi: 'कोई फीस नहीं', en: 'No fee' },
  month: { mr: 'महिना', hi: 'महीना', en: 'a month' },
  listen: { mr: 'नोकरीची माहिती ऐका', hi: 'नौकरी की जानकारी सुनें', en: 'Listen to the job' },
  missed: { mr: 'मिस्ड कॉल द्या', hi: 'मिस्ड कॉल दें', en: 'Give a missed call' },
  missedNote: { mr: 'आम्ही 2 मिनिटांत परत कॉल करू. तुमचा खर्च नाही', hi: 'हम 2 मिनट में वापस कॉल करेंगे. आपका कोई खर्च नहीं', en: 'We call you back in 2 minutes. It costs you nothing' },
  or: { mr: 'किंवा', hi: 'या', en: 'or' },
  mobile: { mr: 'मोबाईल नंबर', hi: 'मोबाइल नंबर', en: 'Mobile number' },
  callMe: { mr: 'मला कॉल करा', hi: 'मुझे कॉल करें', en: 'Call me' },
  sent: { mr: '{name} यांनी तुम्हाला ही नोकरी पाठवली', hi: '{name} ने आपको यह नौकरी भेजी है', en: '{name} sent you this job' },
  calling: { mr: 'आम्ही आता तुम्हाला कॉल करत आहोत. फोन उचला', hi: 'हम अभी आपको कॉल कर रहे हैं. फोन उठाइए', en: 'We are calling you now. Please pick up' },
  badPhone: { mr: '10 अंकी मोबाईल नंबर टाका', hi: '10 अंकों का मोबाइल नंबर डालें', en: 'Enter a 10-digit mobile number' },
  closed: { mr: 'ही नोकरी आता बंद आहे', hi: 'यह नौकरी अब बंद है', en: 'This job is closed now' },
};
const tx = (k, l, v = {}) => (T[k][l] || T[k].en).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? '');

export default function JobLink() {
  const { slug, num } = useParams();
  const [params] = useSearchParams();
  const ref = params.get('ref');
  const navigate = useNavigate();
  const status = useStatus();
  const [lang, setLang] = useState(['mr', 'hi', 'en'].includes(params.get('lang')) ? params.get('lang') : 'mr');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const voiceRef = useRef(null);

  useEffect(() => {
    api.get(`/line/${slug}/jobs/${num}?lang=${lang}${ref ? `&ref=${encodeURIComponent(ref)}` : ''}`).then(setD).catch(() => setError(tx('closed', lang)));
  }, [slug, num, lang, ref]);
  useEffect(() => () => voiceRef.current?.cancel(), []);

  const pay = d ? `₹${Number(d.job.pay).toLocaleString('en-IN')} ${tx('month', lang)}` : '';
  const listen = async () => {
    voiceRef.current?.cancel();
    voiceRef.current = createVoice({ lang, live: false });
    await voiceRef.current.speak(`${d.job.role}, ${d.job.area}. ${tx('pay', lang)} ${pay}. ${d.job.shift}. ${d.job.days}. ${tx('noFee', lang)}.`);
  };
  const callMe = async () => {
    setMsg('');
    const p = phone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(p)) return setMsg(tx('badPhone', lang));
    setBusy(true);
    try {
      const r = await api.post(`/line/${slug}/jobs/${num}/call`, { phone: p, lang, ref, kind: 'call_me' });
      if (r.dialing) { setMsg(tx('calling', lang)); setBusy(false); return; }
      setCallAuth(r.id, r.token);
      navigate(`/line/${r.id}`);
    } catch (e) { setMsg(e.message); setBusy(false); }
  };

  return (
    <div className="jl" lang={lang}>
      <div className="jl-top">
        <b lang="en">{d?.agency || ''}</b>
        <div className="lang-seg" role="group" aria-label="Language">
          {[['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'EN']].map(([k, l]) => <button key={k} lang={k} aria-pressed={lang === k} onClick={() => setLang(k)}>{l}</button>)}
        </div>
      </div>
      {error && <div className="error-box">{error}</div>}
      {d && (
        <>
          {d.referrer && <div className="jl-ref">{tx('sent', lang, { name: d.referrer })}</div>}
          <section className="jl-card">
            <h1>{d.job.role}<span className="num-tag" style={{ fontSize: 18 }}>{d.job.number}</span></h1>
            <div className="area">{d.job.area}, {lang === 'en' ? 'Pune' : 'पुणे'}</div>
            <div className="jl-row"><span className="k">{tx('pay', lang)}</span><span className="v">{pay}</span></div>
            <div className="jl-row"><span className="k">{tx('time', lang)}</span><span className="v">{d.job.shift}</span></div>
            <div className="jl-row"><span className="k">{tx('days', lang)}</span><span className="v">{d.job.days}</span></div>
            <div className="jl-row fee" style={{ borderBottom: 0 }}><span className="k">{tx('fee', lang)}</span><span className="v">{tx('noFee', lang)}</span></div>
            <button className="jl-listen" onClick={listen}><Volume2 size={20} /> {tx('listen', lang)}</button>
          </section>
          <div className="jl-cta">
            <a className="jl-big" href={`tel:${d.hiringNumber.replace(/\s/g, '')}`}><Phone size={22} /> {tx('missed', lang)}</a>
            <p className="jl-note">{tx('missedNote', lang)}</p>
            <div className="jl-or">{tx('or', lang)}</div>
            <div className="jl-callme">
              <input inputMode="numeric" autoComplete="tel" maxLength={14} aria-label={tx('mobile', lang)} placeholder={tx('mobile', lang)} value={phone} onChange={(e) => setPhone(e.target.value)} />
              <button onClick={callMe} disabled={busy || status.loading}>{tx('callMe', lang)}</button>
            </div>
            {msg && <p className="jl-note" role="status" style={{ color: 'var(--ink)' }}>{msg}</p>}
          </div>
        </>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Lock, Phone } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';
import { fmtPhone } from './Candidates.jsx';
import { CALL } from './WorkerHistory.jsx';
import CallProgress from './CallProgress.jsx';
import { LeadCallButtons, useLeadCall } from './SoftLeads.jsx';
import { adminLocale, useT } from './lang.jsx';

// Shop or small business only: Call results, everyone Kaamyab called for the shop (moved here from
// Kaamyab leads once called), and one call in full: what was offered, the answers and the call itself.
// Server: shops.callResults / shops.callResult (/api/shop/call-results).

// The worker's start day from the call (engine/confirm.js join answer).
const JOIN = { today: 'Today', tomorrow: 'Tomorrow', dayafter: 'Day after tomorrow', immediately: 'Immediately', thisweek: 'This week', nextweek: 'Next week', monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday' };
const FILTERS = [['all', 'All'], ['accepted', 'Said yes'], ['calling', 'Calling now'], ['other', 'No or no answer']];
const when = (ms) => new Date(ms).toLocaleString(adminLocale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function Status({ l }) {
  const t = useT();
  const [label, tone] = CALL[l.status] || [l.status, ''];
  return <span className="call-tag"><span className={`dot ${tone}`} />{CALL[l.status] ? t(label) : label}</span>;
}

export function ShopCalls() {
  return <Shell shop><CallsInner /></Shell>;
}

function CallsInner() {
  const t = useT();
  const navigate = useNavigate();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [show, setShow] = useState('all');
  const load = () => api.get('/shop/call-results').then(setD).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    // Calls finishing on the phone show up without a refresh.
    const timer = setInterval(load, 6000);
    return () => clearInterval(timer);
  }, []);
  const calls = d?.calls || [];
  const n = (k) => calls.filter((c) => (k === 'all' ? true : k === 'other' ? !['accepted', 'calling'].includes(c.status) : c.status === k)).length;
  const rows = calls.filter((c) => (show === 'all' ? true : show === 'other' ? !['accepted', 'calling'].includes(c.status) : c.status === show));

  return (
    <>
      <div className="ag-head">
        <div>
          <h1>{t('Call results')}</h1>
          <p>{t('Everyone Kaamyab called for you, newest first. Click a row to see what was offered, what they answered and the call itself.')}</p>
        </div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis">
            <div className="kpi"><div className="k">{t('Called')}</div><div className="v">{calls.length}</div><div className="s">{t('1 contact each')}</div></div>
            <div className="kpi"><div className="k">{t('Said yes')}</div><div className="v">{n('accepted')}</div><div className="s">{t('Numbers unlocked for you')}</div></div>
            <div className="kpi"><div className="k">{t('Calling now')}</div><div className="v">{n('calling')}</div><div className="s">{t('Up to 3 tries')}</div></div>
            <div className="kpi"><div className="k">{t('No or no answer')}</div><div className="v">{n('other')}</div><div className="s">{t('Nothing to pay')}</div></div>
          </div>
          <div className="list-tools">
            <div className="seg" role="group" aria-label={t('Show')}>
              {FILTERS.map(([k, label]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{t(label)} ({n(k)})</button>)}
            </div>
          </div>
          <section className="card">
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>{t('Worker')}</th><th>{t('What Kaamyab offered')}</th><th>{t('What happened')}</th><th>{t('Phone number')}</th><th className="r">{t('Called')}</th><th aria-hidden="true" /></tr></thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} className="click" tabIndex={0} onClick={() => navigate(`/shop/calls/${l.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/shop/calls/${l.id}`)}>
                    <td><div>{l.name}</div><div className="sub">{[l.area, l.language].filter(Boolean).join(' · ')}</div></td>
                    <td><div>{l.offer?.role}</div><div className="sub">{[l.offer?.pay, l.offer?.shift].filter(Boolean).join(' · ')}</div></td>
                    <td><Status l={l} />{l.status === 'calling' && <div className="sub"><CallProgress dial={l.dial} tries={l.tries} phoneLine={d.phoneLine} /></div>}</td>
                    <td onClick={(e) => e.stopPropagation()}>{l.phone ? <a className="mono link-accent" href={`tel:+91${l.phone}`}>{fmtPhone(l.phone)}</a> : <span className="sub hint-line"><Lock size={13} /> {t('After they say yes')}</span>}</td>
                    <td className="r">{ago(l.at)}</td>
                    <td className="r"><ChevronRight size={16} /></td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={6} style={{ color: 'var(--muted)' }}>{calls.length ? t('Nobody here.') : <>{t('Kaamyab has not called anyone for you yet.')} <Link className="link-accent" to="/shop/leads">{t('Find workers on Kaamyab leads')}</Link></>}</td></tr>}
              </tbody>
            </table></div>
          </section>
        </>
      )}
    </>
  );
}

export function ShopCallPage() {
  return <Shell shop><CallInner /></Shell>;
}

function CallInner() {
  const t = useT();
  const { id } = useParams();
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const load = () => api.get(`/shop/call-results/${id}`).then(setC).catch((e) => setError(e.message));
  const lc = useLeadCall('/shop', () => load(), setError);
  useEffect(() => {
    load();
    const timer = setInterval(load, 6000);
    return () => clearInterval(timer);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const r = c?.call?.result || null;
  const yesNo = (v) => (v === true ? t('Yes') : v === false ? t('No') : t('Not asked'));
  const first = c?.name?.split(' ')[0] || '';
  // The worker row as the shared call buttons expect it (Call now / Call again, Play the call).
  const w = c ? { name: c.name, call: { status: c.status, leadRequestId: c.id, dial: c.dial } } : null;

  return (
    <>
      <Link to="/shop/calls" className="back-pill" style={{ marginBottom: 14 }}><ChevronLeft size={18} /> {t('Call results')}</Link>
      <ErrorBox error={error} />
      {lc.modal}
      {!c && !error && <Loading />}
      {c && (
        <>
          <div className="ag-head">
            <div>
              <div className="crumb"><Status l={c} /></div>
              <h1>{c.name}</h1>
              <p>{[c.worker?.roles.join(', '), c.worker?.experience ? t(c.worker.experience === 1 ? '1 year' : '{n} years', { n: c.worker.experience }) : null, c.area, c.language].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="actions">
              {c.phone && <a className="btn btn-black" href={`tel:+91${c.phone}`}><Phone size={16} /> {t('Phone {name}', { name: first })}</a>}
              <LeadCallButtons w={w} phoneLine={c.phoneLine} lc={lc} />
            </div>
          </div>
          {c.status === 'calling' && <p className="side-note" style={{ marginBottom: 20 }}><CallProgress dial={c.dial} tries={c.tries} phoneLine={c.phoneLine} /></p>}

          <div className="grid-2 call-result">
            <section className="card card-pad">
              <h2 style={{ fontSize: 18, margin: 0 }}>{t('What Kaamyab offered')}</h2>
              <div className="kv">
                <div><span className="k">{t('Work')}</span><span className="v">{c.offer?.role}</span></div>
                <div><span className="k">{t('Pay')}</span><span className="v">{c.offer?.pay}</span></div>
                <div><span className="k">{t('Timing')}</span><span className="v">{c.offer?.shift}</span></div>
                {c.offer?.needed && <div><span className="k">{t('Needed from')}</span><span className="v">{c.offer.needed}</span></div>}
                <div><span className="k">{t('Asked on')}</span><span className="v">{when(c.requestedAt)}</span></div>
              </div>
              <h2 style={{ fontSize: 18, margin: '24px 0 0' }}>{t('What they answered')}</h2>
              <div className="kv">
                <div><span className="k">{t('Outcome')}</span><span className="v"><Status l={c} /></span></div>
                <div><span className="k">{t('Still looking for work')}</span><span className="v">{yesNo(r?.looking)}</span></div>
                <div><span className="k">{t('Wants this work')}</span><span className="v">{yesNo(r?.interest)}</span></div>
                <div><span className="k">{t('Can start')}</span><span className="v">{r?.join ? t(JOIN[r.join] || r.join) : t('Not said')}</span></div>
                <div><span className="k">{t('Phone number')}</span>{c.phone ? <a className="v mono link-accent" href={`tel:+91${c.phone}`}>{fmtPhone(c.phone)}</a> : <span className="v hint-line" style={{ justifyContent: 'flex-end' }}><Lock size={14} /> {t('After they say yes')}</span>}</div>
                <div><span className="k">{t('Tries')}</span><span className="v">{t('{n} of 3', { n: Math.max(c.tries, c.call?.tries || 0) })}</span></div>
                {c.call?.duration > 0 && <div><span className="k">{t('Call length')}</span><span className="v">{t('{n} sec', { n: c.call.duration })}</span></div>}
                <div><span className="k">{t('Cost')}</span><span className="v">{c.status === 'accepted' ? t('1 contact, and {fee} for the yes', { fee: '₹499' }) : t('1 contact')}</span></div>
              </div>
            </section>
            <section className="card card-pad">
              <h2 style={{ fontSize: 18, margin: 0 }}>{t('The call')}</h2>
              <p className="card-sub" style={{ margin: '4px 0 14px' }}>{c.call?.at ? t('Last updated {when}', { when: when(c.call.at) }) : t('Not rung yet.')}{c.call?.note ? ` · ${c.call.note}` : ''}</p>
              {c.call?.transcript?.length ? (
                <div className="call-log">
                  {c.call.transcript.map((l, i) => (
                    <div key={i} className={`call-line ${l.who}`}>
                      <div className="who">{l.who === 'agent' ? 'Kaamyab' : first || t('Worker')}</div>
                      <div>{l.text}</div>
                      {l.en && l.en !== l.text && <div className="gloss">{l.en}</div>}
                    </div>
                  ))}
                </div>
              ) : <p className="card-sub">{t('Nothing said yet. What Kaamyab and the worker say shows here once the call happens.')}</p>}
            </section>
          </div>
        </>
      )}
    </>
  );
}

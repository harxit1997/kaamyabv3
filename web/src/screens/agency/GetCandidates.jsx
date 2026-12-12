import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Layers, MessageSquare } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading } from './Shell.jsx';
import { useT } from './lang.jsx';

export default function GetCandidates() {
  return <Shell><Inner /></Shell>;
}

// Inside Shell, so it re-renders in the language picked at the top.
function Inner() {
  const t = useT();
  const { id } = useParams();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [lang, setLang] = useState('mr');
  const [copied, setCopied] = useState('');
  useEffect(() => { api.get(`/admin/jobs/${id}/share`).then(setD).catch((e) => setError(e.message)); }, [id]);

  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 1800); } catch { setCopied(''); }
  };
  const max = d ? Math.max(1, ...d.sources.map((s) => s.calls)) : 1;

  return (
    <>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="ag-head">
            <div>
              <div className="crumb"><span className="num-tag">{d.job.number}</span>{d.job.label}{d.job.client ? ` · ${d.job.client}` : ''}</div>
              <h1>{t('Share job')}</h1>
            </div>
            <div className="actions"><Link className="btn btn-white" to={`/admin/jobs/${id}/candidates`}>{t('See applications ({n} shortlisted)', { n: d.shortlisted })}</Link></div>
          </div>

          <section className="card share-line">
            <div className="share-line-main">
              <div className="share-line-label">{t('Your hiring line')} <span className="share-live">{t('Answers 24x7')}</span></div>
              <div className="share-line-num mono">{d.hiringNumber}</div>
              <p>{t('One number for every job. Callers say where they live and the work they want; Kaamyab reads the matching jobs, newest first.')}</p>
            </div>
            <div className="share-line-actions">
              <button className="btn btn-white" onClick={() => copy(d.hiringNumber, 'number')}><Copy size={16} /> {copied === 'number' ? t('Copied') : t('Copy number')}</button>
              <button className="btn btn-white" onClick={() => copy(d.link, 'link')}><Copy size={16} /> {copied === 'link' ? t('Copied') : t('Copy job link')}</button>
            </div>
            <p className="share-line-tip">{t('Poster for this job only? Add "Say {n} when asked which job" and callers skip the list.', { n: d.job.number })}</p>
          </section>

          <div className="share-row">
            <section className="card card-pad">
              <div className="share-card-head">
                <h2><MessageSquare size={18} strokeWidth={1.6} /> {t('Post in WhatsApp groups')}</h2>
                <div className="seg seg-fit seg-sm" role="group" aria-label={t('Message language')}>
                  {[['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']].map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}
                </div>
              </div>
              <p className="share-msg" lang={lang}>{d.whatsapp[lang]}</p>
              <div className="share-msg-foot">
                <a className="btn btn-black" href={`https://wa.me/?text=${encodeURIComponent(d.whatsapp[lang])}`} target="_blank" rel="noreferrer">{t('Share on WhatsApp')}</a>
                <button className="btn btn-white" onClick={() => copy(d.whatsapp[lang], 'msg')}><Copy size={16} /> {copied === 'msg' ? t('Copied') : t('Copy message')}</button>
                <span className="card-sub">{t('The link opens this job; one tap starts the call.')}</span>
              </div>
            </section>
            <section className="card card-pad tint share-leads">
              <h2><Layers size={18} strokeWidth={1.6} /> {t('Hire from the Kaamyab network')}</h2>
              <p className="share-leads-lead">{t('More than 2 lakh workers across India have already called Kaamyab looking for work.')}</p>
              <p className="card-sub">{t('Pick the ones near your job. Kaamyab calls each of them, and you get their number only when they say yes.')}</p>
              <Link className="btn btn-primary btn-block" to={`/admin/jobs/network?job=${id}`}>{d.job.area ? t('Pick workers near {area}', { area: d.job.area }) : t('Pick workers in your area')}</Link>
            </section>
          </div>

          <section className="card">
            <div className="card-head"><h2>{t('Where callers heard about this job')}</h2><span className="meta">{t(d.totalCalls === 1 ? 'Job {n} · last 7 days · 1 call' : 'Job {n} · last 7 days · {calls} calls', { n: d.job.number, calls: d.totalCalls })}</span></div>
            <div className="tbl-wrap"><table className="tbl">
              <thead><tr><th>{t('Heard on')}</th><th style={{ width: '50%' }}>{t('Calls')}</th><th className="r">{t('Shortlisted')}</th><th className="r">{t('Joined')}</th></tr></thead>
              <tbody>
                {d.sources.map((s, i) => (
                  <tr key={s.key}>
                    <td>{s.label}</td>
                    <td><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><div style={{ height: 6, borderRadius: 3, width: `${(s.calls / max) * 80}%`, background: i === 0 ? 'var(--accent)' : 'var(--border-strong)' }} /><span className="mono" style={{ fontSize: 13 }}>{s.calls}</span></div></td>
                    <td className="r">{s.shortlisted}{s.calls > 0 && <span className="mono muted" style={{ marginLeft: 6, fontSize: 13 }}>{Math.round((s.shortlisted / s.calls) * 100)}%</span>}</td>
                    <td className="r">{s.joined}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </section>

          {d.byRole?.length > 0 && (
            <section className="card" style={{ marginTop: 16 }}>
              <div className="card-head"><h2>{t('Best places to share, by kind of work')}</h2><span className="meta">{t('Your callers, last 90 days')}</span></div>
              <p className="card-sub" style={{ margin: '0 20px 12px' }}>{t('Kaamyab asks every caller where they got the number, so you know where each kind of worker looks for jobs.')}</p>
              <div className="tbl-wrap"><table className="tbl">
                <thead><tr><th>{t('Work')}</th><th>{t('Most callers heard on')}</th><th>{t('Next')}</th><th className="r">{t('Calls')}</th></tr></thead>
                <tbody>
                  {d.byRole.map((r) => (
                    <tr key={r.role} className={r.role === d.role ? 'row-hl' : ''}>
                      <td><b>{r.label}</b>{r.role === d.role && <span className="pill" style={{ marginLeft: 8, fontSize: 11 }}>{t('This job')}</span>}</td>
                      <td><b>{r.sources[0].label}</b> <span className="mono muted">{r.sources[0].pct}%</span></td>
                      <td>{r.sources[1] ? <>{r.sources[1].label} <span className="mono muted">{r.sources[1].pct}%</span></> : '–'}</td>
                      <td className="r mono">{r.calls}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </section>
          )}
        </>
      )}
    </>
  );
}

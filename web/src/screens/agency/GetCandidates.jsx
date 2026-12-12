import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Globe, Layers, MessageSquare } from 'lucide-react';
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

          <section className="card card-pad" style={{ marginBottom: 20 }}>
            <div className="card-sub" style={{ marginTop: 0 }}>{t('Workers call')}</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 16, flexWrap: 'wrap', margin: '10px 0' }}>
              <span className="mono" style={{ fontSize: 52, letterSpacing: '0.01em' }}>{d.hiringNumber}</span>
              <span className="card-sub">{t('one number for all your jobs')}</span>
            </div>
            <p className="card-sub" style={{ lineHeight: 1.6 }}>{t('Kaamyab asks the caller where they live and what work they want, then reads your matching jobs, newest first. Nobody needs a job ID.')}</p>
            <p className="card-sub">{t('On a poster for this job only, add: "Say {n} when asked which job." Callers who say it skip the job list.', { n: d.job.number })}</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              <button className="btn btn-white" onClick={() => copy(d.hiringNumber, 'number')}><Copy size={16} /> {copied === 'number' ? t('Copied') : t('Copy number')}</button>
              <button className="btn btn-white" onClick={() => copy(d.link, 'link')}><Copy size={16} /> {copied === 'link' ? t('Copied') : t('Copy job link')}</button>
            </div>
          </section>

          <div className="grid-4" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <section className="card card-pad">
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 16 }}><MessageSquare size={18} strokeWidth={1.6} /> {t('WhatsApp groups')}</h2>
              <div className="seg seg-fit" style={{ marginTop: 12 }} role="group" aria-label={t('Message language')}>
                {[['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']].map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}
              </div>
              <p lang={lang} style={{ background: 'var(--fill)', borderRadius: 12, padding: 12, fontSize: 15, lineHeight: 1.6, margin: 0, wordBreak: 'break-word' }}>{d.whatsapp[lang]}</p>
              <a className="btn btn-black btn-block" style={{ marginTop: 12 }} href={`https://wa.me/?text=${encodeURIComponent(d.whatsapp[lang])}`} target="_blank" rel="noreferrer">{t('Share on WhatsApp')}</a>
              <p className="card-sub">{t('Includes a link that rings the worker back')}</p>
            </section>
            <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column' }}>
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 16 }}><Globe size={18} strokeWidth={1.6} /> {t('Job portals')}</h2>
              <p className="card-sub" style={{ lineHeight: 1.6 }}>{t('Put the hiring line as the HR number in your Apna and Job Hai listings. Portal callers land in the same interview.')}</p>
</section>
            <section className="card card-pad tint" style={{ display: 'flex', flexDirection: 'column' }}>
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 16 }}><Layers size={18} strokeWidth={1.6} /> {t('People who already called')}</h2>
              <p style={{ fontSize: 15, lineHeight: 1.6 }}>{t('{n} workers fit this job: {own} of your past callers, {network} who called other agencies. Kaamyab calls the ones you pick; you get the number of each one who says yes.', { n: d.softLeads.own + d.softLeads.network, own: d.softLeads.own, network: d.softLeads.network })}</p>
              <Link className="btn btn-white btn-block" style={{ marginTop: 'auto' }} to={`/admin/jobs/network?job=${id}`}>{t('Find more on Kaamyab')}</Link>
            </section>
          </div>

          <section className="card">
            <div className="card-head"><h2>{t('Where callers came from')}</h2><span className="meta">{t(d.totalCalls === 1 ? 'Job {n} · last 7 days · 1 call' : 'Job {n} · last 7 days · {calls} calls', { n: d.job.number, calls: d.totalCalls })}</span></div>
            <table className="tbl">
              <thead><tr><th>{t('Source')}</th><th style={{ width: '50%' }}>{t('Calls')}</th><th className="r">{t('Shortlisted')}</th><th className="r">{t('Joined')}</th></tr></thead>
              <tbody>
                {d.sources.map((s, i) => (
                  <tr key={s.key}>
                    <td>{s.label}</td>
                    <td><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><div style={{ height: 6, borderRadius: 3, width: `${(s.calls / max) * 80}%`, background: i === 0 ? 'var(--accent)' : 'var(--border-strong)' }} /><span className="mono" style={{ fontSize: 13 }}>{s.calls}</span></div></td>
                    <td className="r">{s.shortlisted}</td>
                    <td className="r">{s.joined}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {d.byRole?.length > 0 && (
            <section className="card" style={{ marginTop: 16 }}>
              <div className="card-head"><h2>{t('Best places to share, by kind of work')}</h2><span className="meta">{t('Your callers, last 90 days')}</span></div>
              <p className="card-sub" style={{ margin: '0 20px 12px' }}>{t('Kaamyab asks every caller where they got the number, so you know where each kind of worker looks for jobs.')}</p>
              <table className="tbl">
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
              </table>
            </section>
          )}
        </>
      )}
    </>
  );
}

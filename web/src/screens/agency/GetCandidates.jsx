import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Copy, Globe, Layers, MessageSquare } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading } from './Shell.jsx';

export default function GetCandidates() {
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
    <Shell>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="ag-head">
            <div>
              <div className="crumb"><span className="num-tag">{d.job.number}</span>{d.job.label}{d.job.client ? ` · ${d.job.client}` : ''}</div>
              <h1>Share job</h1>
            </div>
            <div className="actions"><Link className="btn btn-white" to={`/admin/jobs/${id}/candidates`}>See applications ({d.shortlisted} shortlisted)</Link></div>
          </div>

          <section className="card card-pad" style={{ marginBottom: 20 }}>
            <div className="card-sub" style={{ marginTop: 0 }}>Workers call or give a missed call to</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 16, flexWrap: 'wrap', margin: '10px 0' }}>
              <span className="mono" style={{ fontSize: 52, letterSpacing: '0.01em' }}>{d.hiringNumber}</span>
              <span className="card-sub">one number for all your jobs</span>
            </div>
            <p className="card-sub" style={{ lineHeight: 1.6 }}>Kaamyab asks the caller where they live and what work they want, then reads your matching jobs. Nobody needs a job ID. A missed call gets a call back.</p>
            <p className="card-sub">On a poster for this job only, add: "Say <span className="num-tag">{d.job.number}</span> when asked which job." Callers who say it skip the job list.</p>
            <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
              <button className="btn btn-white" onClick={() => copy(d.hiringNumber, 'number')}><Copy size={16} /> {copied === 'number' ? 'Copied' : 'Copy number'}</button>
              <button className="btn btn-white" onClick={() => copy(d.link, 'link')}><Copy size={16} /> {copied === 'link' ? 'Copied' : 'Copy job link'}</button>
            </div>
          </section>

          <div className="grid-4" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <section className="card card-pad">
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 16 }}><MessageSquare size={18} strokeWidth={1.6} /> WhatsApp groups</h2>
              <div className="seg seg-fit" style={{ marginTop: 12 }} role="group" aria-label="Message language">
                {[['mr', 'मराठी'], ['hi', 'हिंदी'], ['en', 'English']].map(([k, l]) => <button key={k} aria-pressed={lang === k} onClick={() => setLang(k)} lang={k}>{l}</button>)}
              </div>
              <p lang={lang} style={{ background: 'var(--fill)', borderRadius: 12, padding: 12, fontSize: 15, lineHeight: 1.6, margin: 0, wordBreak: 'break-word' }}>{d.whatsapp[lang]}</p>
              <a className="btn btn-black btn-block" style={{ marginTop: 12 }} href={`https://wa.me/?text=${encodeURIComponent(d.whatsapp[lang])}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
              <p className="card-sub">Includes a link that rings the worker back</p>
            </section>
            <section className="card card-pad" style={{ display: 'flex', flexDirection: 'column' }}>
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 16 }}><Globe size={18} strokeWidth={1.6} /> Job portals</h2>
              <p className="card-sub" style={{ lineHeight: 1.6 }}>Put the hiring line as the HR number in your Apna and Job Hai listings. Portal callers land in the same interview.</p>
</section>
            <section className="card card-pad tint" style={{ display: 'flex', flexDirection: 'column' }}>
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 16 }}><Layers size={18} strokeWidth={1.6} /> People who already called</h2>
              <p style={{ fontSize: 15, lineHeight: 1.6 }}><b>{d.softLeads.own + d.softLeads.network} workers</b> fit this job: {d.softLeads.own} of your past callers, {d.softLeads.network} who called other agencies. Kaamyab calls the ones you pick; you get the number of each one who says yes.</p>
              <Link className="btn btn-white btn-block" style={{ marginTop: 'auto' }} to={`/admin/leads?job=${id}`}>Find more on Kaamyab</Link>
            </section>
          </div>

          <section className="card">
            <div className="card-head"><h2>Where callers came from</h2><span className="meta">Job {d.job.number} · last 7 days · {d.totalCalls} call{d.totalCalls === 1 ? '' : 's'}</span></div>
            <table className="tbl">
              <thead><tr><th>Source</th><th style={{ width: '50%' }}>Calls</th><th className="r">Shortlisted</th><th className="r">Joined</th></tr></thead>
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
        </>
      )}
    </Shell>
  );
}

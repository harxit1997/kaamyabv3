import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Copy, Download, MessageCircle, Phone, Power, RotateCcw, Search, X } from 'lucide-react';
import { api } from '../api.js';
import { Avatar, RecruiterLayout, StatusPill, rupees, seedOf } from '../components.jsx';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'fit', label: 'Fit' },
  { key: 'review', label: 'Review' },
  { key: 'rematched', label: 'Rematched' },
  { key: 'callback', label: 'Call back' },
  { key: 'not_fit', label: 'Not fit' },
];

export const fmtPhone = (p = '') => (/^\d{10}$/.test(p) ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p);

/** One job's dashboard: numbers, filters, every candidate with contact details, CSV export. */
export default function JobDashboard() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const known = useRef(null);
  const [fresh, setFresh] = useState(new Set());

  // Poll so a worker finishing their call shows up without a refresh.
  useEffect(() => {
    let alive = true;
    known.current = null;
    const load = () =>
      api.get(`/admin/jobs/${id}/dashboard`).then((d) => {
        if (!alive) return;
        const ids = new Set(d.candidates.map((c) => c.id));
        if (known.current) setFresh(new Set([...ids].filter((x) => !known.current.has(x))));
        known.current = ids;
        setData(d);
        setError('');
      }).catch((e) => alive && setError(e.status === 404 ? 'This job does not exist.' : e.message));
    load();
    const t = setInterval(load, 4000);
    return () => { alive = false; clearInterval(t); };
  }, [id]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, '');
    return data.candidates
      .filter((c) => (filter === 'all' ? true : filter === 'callback' ? ['callback', 'calling', 'on_call'].includes(c.status) : c.status === filter))
      .filter((c) => !needle || c.name.toLowerCase().includes(needle) || (digits.length >= 3 && c.phone.includes(digits)));
  }, [data, filter, q]);

  const toggleJob = async () => {
    setBusy(true);
    try {
      const job = await api.post(`/admin/jobs/${id}/status`, { open: data.job.status !== 'open' });
      setData((d) => ({ ...d, job }));
    } finally {
      setBusy(false);
    }
  };
  const copyLink = () => {
    navigator.clipboard?.writeText(`${location.origin}/jobs/${id}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const csvHref = `/api/admin/jobs/${id}/candidates.csv${filter !== 'all' ? `?status=${filter}` : ''}`;

  const job = data?.job;
  const s = data?.stats;
  const counts = data?.counts;
  return (
    <RecruiterLayout>
      <Link to="/admin/jobs" className="back-pill" style={{ marginBottom: 14 }}><ChevronLeft size={18} /> Jobs</Link>
      {error && <div className="error-box" role="alert">{error}</div>}

      <div className="page-head">
        <div>
          <div className="kicker">{job ? (job.status === 'open' ? 'Open job' : 'Closed job') : ' '}</div>
          <h1 className="title">{job ? `${job.roleEn} · ${job.areaEn}` : '…'}</h1>
          <p className="subtitle">{job ? `${job.shiftEn} · ${rupees(job.pay)}/month${job.pf ? ' + PF' : ''} · ${job.address}` : ''}</p>
        </div>
        {job && (
          <div className="head-actions">
            <a className="btn btn-black" href={csvHref} download>
              <Download size={16} /> Export CSV{filter !== 'all' ? ` (${FILTERS.find((f) => f.key === filter).label})` : ''}
            </a>
            <button className="btn btn-outline" onClick={copyLink}><Copy size={15} /> {copied ? 'Copied' : 'Apply link'}</button>
            <button className="btn btn-outline" onClick={toggleJob} disabled={busy}>
              {job.status === 'open' ? <><Power size={15} /> Close job</> : <><RotateCcw size={15} /> Reopen job</>}
            </button>
          </div>
        )}
      </div>

      <section className="stats" aria-label="This job's numbers">
        <div className="stat"><div className="stat-label">Applied</div><div className="stat-value">{s ? s.applied : '–'}</div></div>
        <div className="stat">
          <div className="stat-label">Called back</div><div className="stat-value">{s ? s.calledBack : '–'}</div>
          <div className="stat-note">{s?.medianWaitMin ? `Median wait ${s.medianWaitMin} min` : ' '}</div>
        </div>
        <div className="stat solid"><div className="stat-label">Interviews booked</div><div className="stat-value">{s ? s.booked : '–'}</div></div>
        <div className="stat warn"><div className="stat-label">Needs your review</div><div className="stat-value">{s ? s.review : '–'}</div></div>
      </section>

      <div className="filter-bar">
        <div className="segmented" role="group" aria-label="Filter candidates" style={{ marginBottom: 0 }}>
          {FILTERS.map((f) => (
            <button key={f.key} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}<b>{counts ? counts[f.key] ?? 0 : ''}</b></button>
          ))}
        </div>
        <label className="search-box">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search candidates</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or mobile…" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear search"><X size={15} /></button>}
        </label>
      </div>

      <div className="table" role="list">
        <div className="crow chead" aria-hidden="true">
          <span>Candidate</span><span>Contact</span><span className="col-lang">Language</span><span>Status</span><span className="col-sum">Summary</span><span className="col-score">Score</span>
        </div>
        {!data && !error && [0, 1, 2].map((i) => <div key={i} className="crow"><div className="skeleton" style={{ height: 40, gridColumn: '1 / -1' }} /></div>)}
        {data && rows.length === 0 && <div className="empty">{data.candidates.length ? 'No candidates match.' : 'No one has applied yet. Share the apply link in WhatsApp groups.'}</div>}
        {rows.map((c) => (
          <div key={c.id} role="listitem" tabIndex={0} className={`crow clickable ${fresh.has(c.id) ? 'new' : ''}`}
            onClick={() => navigate(`/admin/candidates/${c.id}`, { state: { fromJob: id } })} onKeyDown={(e) => e.key === 'Enter' && navigate(`/admin/candidates/${c.id}`, { state: { fromJob: id } })}
            aria-label={`${c.name}, ${c.statusLabel}. Open scorecard`}>
            <div className="row-person">
              <Avatar initials={c.initials} seed={seedOf(c.name)} />
              <div style={{ minWidth: 0 }}>
                <div className="row-name">{c.name}</div>
                <div className="row-note">{c.note}</div>
              </div>
            </div>
            <div className="contact-cell" onClick={(e) => e.stopPropagation()}>
              <span className="phone-text">{fmtPhone(c.phone)}</span>
              <span className="contact-btns">
                <a href={`tel:+91${c.phone}`} aria-label={`Call ${c.name}`} title="Call"><Phone size={14} /></a>
                <a href={`https://wa.me/91${c.phone}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${c.name}`} title="WhatsApp"><MessageCircle size={14} /></a>
              </span>
            </div>
            <div className="row-cell col-lang">{c.language}</div>
            <div><StatusPill status={c.status} label={c.statusLabel} /></div>
            <div className="row-summary col-sum">{c.summary}</div>
            <div className={`row-score col-score ${c.total ? '' : 'none'}`}>{c.total ? <>{c.met}/{c.total}<ChevronRight size={16} /></> : '–'}</div>
          </div>
        ))}
      </div>
      <p className="footnote">Score = must-haves met on the call. Click a row for the full scorecard, answers and transcript. Export CSV downloads every detail captured for {filter === 'all' ? 'all candidates' : 'the candidates in this filter'}.</p>
    </RecruiterLayout>
  );
}

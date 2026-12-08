import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from '../../api.js';
import Shell, { ErrorBox, Loading, ago } from './Shell.jsx';

const isOffHours = (h) => h < 10 || h >= 19;
const HOUR_LABEL = ['12 am', '6 am', '12 pm', '6 pm', '11 pm'];

export default function Today() {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => { api.get('/admin/today').then(setD).catch((e) => setError(e.message)); }, []);

  const go = (n) => {
    if (n.kind === 'human' || n.kind === 'review') return navigate(n.jobId ? `/admin/jobs/${n.jobId}/candidates/${n.candidateId}` : `/admin/candidates/${n.candidateId}`);
    if (n.kind === 'leads') return navigate(`/admin/jobs/${n.jobId}/lead-requests`);
    return navigate('/admin/placements');
  };
  const max = d ? Math.max(1, ...d.hourly) : 1;
  const date = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <Shell>
      <div className="ag-head">
        <div>
          <div className="crumb">{date} <span className="demo-tag">Demo data</span></div>
          <h1>Today</h1>
        </div>
        <div className="actions">
          <Link className="btn btn-white" to="/admin/leads">Soft leads</Link>
          <Link className="btn btn-black" to="/admin/jobs/new"><Plus size={17} /> New job</Link>
        </div>
      </div>
      <ErrorBox error={error} />
      {!d && !error && <Loading />}
      {d && (
        <>
          <div className="kpis">
            <div className="kpi"><div className="k">Calls answered</div><div className="v">{d.stats.answered}</div><div className="s">{d.afterHours} outside office hours</div></div>
            <div className="kpi"><div className="k">Interviews finished</div><div className="v">{d.stats.finished}</div><div className="s">{d.stats.finishedPct}% of answered calls</div></div>
            <div className="kpi"><div className="k">Shortlisted</div><div className="v">{d.stats.shortlisted}</div><div className="s">Across {d.stats.openJobs} open jobs, last 7 days</div></div>
            <div className="kpi"><div className="k">Joined this week</div><div className="v">{d.stats.joinedWeek}</div><div className="s">{d.stats.joinedFromLeads} of them from soft leads</div></div>
          </div>

          <div className="grid-2">
            <section className="card" aria-labelledby="cbh">
              <div className="card-head" style={{ display: 'block' }}>
                <h2 id="cbh">Calls by hour</h2>
                <div className="card-sub">{d.afterHours} of {d.stats.answered} calls came outside office hours, when nobody was at the desk</div>
              </div>
              <div className="legend"><span className="off">Before 10 am or after 7 pm</span><span>Office hours</span></div>
              <div className="bars" role="img" aria-label={`Calls per hour today, peak ${max}`}>
                {d.hourly.map((n, h) => <i key={h} className={isOffHours(h) ? 'off' : ''} style={{ height: `${Math.max(1, (n / max) * 100)}%` }} title={`${h}:00 · ${n} calls`} />)}
              </div>
              <div className="bars-x">{HOUR_LABEL.map((l) => <span key={l}>{l}</span>)}</div>
            </section>

            <section className="card" aria-labelledby="ny">
              <div className="card-head"><h2 id="ny">Needs you</h2></div>
              {d.needs.length === 0 && <p className="card-sub" style={{ padding: '0 24px 20px' }}>Nothing waiting. Calls are being handled.</p>}
              <ul className="needs">
                {d.needs.map((n, i) => (
                  <li key={i}>
                    <div>
                      <div className="t">{n.title}</div>
                      <div className="s">{n.number && <span className="num-tag">{n.number}</span>}{n.sub}{n.at ? ` · ${ago(n.at)}` : ''}</div>
                    </div>
                    <button className="btn btn-white btn-sm" onClick={() => go(n)}>{n.action}</button>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="card" aria-labelledby="oj">
            <div className="card-head"><h2 id="oj">Open jobs</h2><span className="meta">This week</span></div>
            <table className="tbl">
              <thead><tr><th>Job</th><th>Client</th><th className="r">Calls</th><th className="r">Shortlisted</th><th className="r">Filled</th><th>Top source</th><th /></tr></thead>
              <tbody>
                {d.jobs.map((j) => (
                  <tr key={j.id} className="click" onClick={() => navigate(`/admin/jobs/${j.id}/candidates`)}>
                    <td><span className="num-tag" style={{ marginRight: 12 }}>{j.number}</span>{j.label}</td>
                    <td>{j.client}</td>
                    <td className="r">{j.calls}</td>
                    <td className="r">{j.shortlisted}</td>
                    <td className="r">{j.filled} of {j.openings}</td>
                    <td>{j.topSource}</td>
                    <td className="r"><button className="link-accent" onClick={(e) => { e.stopPropagation(); navigate(`/admin/jobs/${j.id}/share`); }}>Get more</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="banner">
            <div><b>{d.softLeads.own + d.softLeads.network} soft leads</b> match your open jobs: {d.softLeads.own} from your own callers, {d.softLeads.network} from the Kaamyab network. Workers who are in a job are never shown.</div>
            <Link className="btn btn-white" to="/admin/leads">See soft leads</Link>
          </div>
        </>
      )}
    </Shell>
  );
}

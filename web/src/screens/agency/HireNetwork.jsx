import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import Shell from './Shell.jsx';
import { ForJob } from './SoftLeads.jsx';
import { useT } from './lang.jsx';

// Hire from the Kaamyab network: past callers and workers who called other agencies, best fit first,
// for one job (?job=; else the open job with the most workers to call). Opened from the Jobs screen.
export default function HireNetwork() {
  return <Shell><Inner /></Shell>;
}

function Inner() {
  const t = useT();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  // Back to the screen they came from; opened in a new tab, back to Jobs.
  const back = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/admin/jobs'));
  return (
    <>
      <button type="button" className="back-pill" style={{ marginBottom: 16 }} onClick={back}><ChevronLeft size={18} /> {t('Back')}</button>
      <div className="ag-head">
        <div>
          <h1>{t('Hire from the Kaamyab network')}</h1>
          <p>{t('Workers who already called Kaamyab and said they want work. Kaamyab calls the ones you pick; you get their number when they say yes.')}</p>
        </div>
      </div>
      {/* Switching job replaces this page in the history, so Back still returns to where they came from. */}
      <ForJob jobId={params.get('job')} onPick={(j) => navigate(`/admin/jobs/network?job=${j}`, { replace: true })} />
    </>
  );
}

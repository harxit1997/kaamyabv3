import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import './styles.css';
import './v3.css';
import { StatusProvider } from './status.jsx';
import { AuthProvider, GuestOnly, RequireAdmin, RequireAnyLogin } from './auth.jsx';
// Agency (admin, laptop)
import AdminLogin from './screens/AdminLogin.jsx';
import { AdminLogout, WorkerLogout } from './screens/Logout.jsx';
import Today from './screens/agency/Today.jsx';
import AgJobs from './screens/agency/AgJobs.jsx';
import NewJobV3 from './screens/agency/NewJobV3.jsx';
import GetCandidates from './screens/agency/GetCandidates.jsx';
import Candidates from './screens/agency/Candidates.jsx';
import SoftLeads from './screens/agency/SoftLeads.jsx';
import LeadRequests from './screens/agency/LeadRequests.jsx';
import Plan from './screens/agency/Plan.jsx';
import AllCallers from './screens/agency/AllCallers.jsx';
import Scorecard from './screens/Scorecard.jsx';
// Worker
import Welcome from './screens/Welcome.jsx';
import Ringing from './screens/Ringing.jsx';
import Call from './screens/Call.jsx';
import Done from './screens/Done.jsx';
import JobLink from './screens/JobLink.jsx';

function JobRedirect() {
  const { id } = useParams();
  return <Navigate to={`/admin/jobs/${id}/candidates`} replace />;
}

const admin = (el) => <RequireAdmin>{el}</RequireAdmin>;
const caller = (el) => <RequireAnyLogin>{el}</RequireAnyLogin>;

// No React.StrictMode: the call screen drives real audio and speech, and double-invoked
// effects would start two recognisers at once.
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <StatusProvider>
      <AuthProvider>
        <Routes>
          {/* Front door. Workers need no app: they call the hiring line or open a job link. */}
          <Route path="/" element={<Welcome />} />
          <Route path="/logout" element={<WorkerLogout />} />
          {['/login', '/account', '/jobs', '/jobs/:id', '/my', '/apply/:jobId'].map((p) => <Route key={p} path={p} element={<Navigate to="/" replace />} />)}
          <Route path="/call/:id/ringing" element={caller(<Ringing />)} />
          <Route path="/call/:id" element={caller(<Call />)} />
          <Route path="/call/:id/done" element={caller(<Done />)} />

          {/* Hiring line: the job link page and its call (no login; the call carries a token) */}
          <Route path="/j/:slug/:num" element={<JobLink />} />
          <Route path="/line/:id" element={<Call />} />
          <Route path="/line/:id/done" element={<Done />} />

          {/* Agency (laptop) */}
          <Route path="/admin/login" element={<GuestOnly kind="admin" to="/admin/today"><AdminLogin /></GuestOnly>} />
          <Route path="/admin/logout" element={<AdminLogout />} />
          <Route path="/admin" element={<Navigate to="/admin/today" replace />} />
          <Route path="/admin/reviews" element={<Navigate to="/admin/today" replace />} />
          <Route path="/admin/today" element={admin(<Today />)} />
          <Route path="/admin/jobs" element={admin(<AgJobs />)} />
          <Route path="/admin/jobs/new" element={admin(<NewJobV3 />)} />
          <Route path="/admin/jobs/:id" element={admin(<JobRedirect />)} />
          <Route path="/admin/jobs/:id/share" element={admin(<GetCandidates />)} />
          <Route path="/admin/jobs/:id/candidates" element={admin(<Candidates />)} />
          <Route path="/admin/jobs/:id/candidates/:cid" element={admin(<Candidates />)} />
          <Route path="/admin/jobs/:id/lead-requests" element={admin(<LeadRequests />)} />
          <Route path="/admin/jobs/:id/dashboard" element={<JobRedirect />} />
          <Route path="/admin/callers" element={admin(<AllCallers />)} />
          <Route path="/admin/candidates" element={<Navigate to="/admin/callers" replace />} />
          <Route path="/admin/plan" element={admin(<Plan />)} />
          <Route path="/admin/candidates/:id" element={admin(<Scorecard />)} />
          <Route path="/admin/leads" element={admin(<SoftLeads />)} />
          <Route path="/admin/placements" element={<Navigate to="/admin/today" replace />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </StatusProvider>
  </BrowserRouter>,
);

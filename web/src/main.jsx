import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import './styles.css';
import './v3.css';
import { StatusProvider } from './status.jsx';
import { AuthProvider, GuestOnly, RequireAdmin, RequireAnyLogin, RequireShop, RequireUser } from './auth.jsx';
// Agency (admin, laptop)
import AdminLogin from './screens/AdminLogin.jsx';
import { AdminLogout, WorkerLogout } from './screens/Logout.jsx';
import Today from './screens/agency/Today.jsx';
import AgJobs from './screens/agency/AgJobs.jsx';
import NewJobV3 from './screens/agency/NewJobV3.jsx';
import GetCandidates from './screens/agency/GetCandidates.jsx';
import Candidates from './screens/agency/Candidates.jsx';
import SoftLeads, { ShopLeads } from './screens/agency/SoftLeads.jsx';
import LiveEngine from './screens/agency/LiveEngine.jsx';
import ShopLogin, { ShopLogout } from './screens/ShopLogin.jsx';
import LeadRequests from './screens/agency/LeadRequests.jsx';
import HireNetwork from './screens/agency/HireNetwork.jsx';
import WorkerHistory from './screens/agency/WorkerHistory.jsx';
import Plan, { ShopPlan } from './screens/agency/Plan.jsx';
import { ShopCallPage, ShopCalls } from './screens/agency/ShopCalls.jsx';
import AllCallers from './screens/agency/AllCallers.jsx';
import CandidatePage from './screens/agency/CandidatePage.jsx';
// Worker
import Welcome from './screens/Welcome.jsx';
import Ringing from './screens/Ringing.jsx';
import Call from './screens/Call.jsx';
import Done from './screens/Done.jsx';
import WorkerLogin from './screens/WorkerLogin.jsx';
import JobList from './screens/JobList.jsx';
import JobDetail from './screens/JobDetail.jsx';
import MyJobs from './screens/MyJobs.jsx';
import Account from './screens/Account.jsx';
import JobLinkRedirect from './screens/JobLinkRedirect.jsx';

// Old share links (/apply/:jobId) open the job in the worker app.
function ApplyRedirect() {
  const { jobId } = useParams();
  return <Navigate to={`/jobs/${jobId}`} replace />;
}

function JobRedirect() {
  const { id } = useParams();
  return <Navigate to={`/admin/jobs/${id}/candidates`} replace />;
}

const admin = (el) => <RequireAdmin>{el}</RequireAdmin>;
const caller = (el) => <RequireAnyLogin>{el}</RequireAnyLogin>;
const worker = (el) => <RequireUser>{el}</RequireUser>;

// No React.StrictMode: the call screen drives real audio and speech, and double-invoked
// effects would start two recognisers at once.
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <StatusProvider>
      <AuthProvider>
        <Routes>
          {/* Worker app (phone): language -> mobile number + code -> jobs -> the call -> My jobs.
              Workers without a smartphone use the hiring line instead (server/voice-line.js). */}
          <Route path="/" element={<Welcome />} />
          <Route path="/logout" element={<WorkerLogout />} />
          <Route path="/login" element={<GuestOnly kind="user" to="/jobs"><WorkerLogin /></GuestOnly>} />
          <Route path="/account" element={worker(<Account />)} />
          <Route path="/jobs" element={worker(<JobList />)} />
          <Route path="/jobs/:id" element={worker(<JobDetail />)} />
          <Route path="/my" element={worker(<MyJobs />)} />
          <Route path="/apply/:jobId" element={<ApplyRedirect />} />
          <Route path="/call/:id/ringing" element={caller(<Ringing />)} />
          <Route path="/call/:id" element={caller(<Call />)} />
          <Route path="/call/:id/done" element={caller(<Done />)} />

          {/* Shared job links open that job in the worker app. Hiring-line calls (no login; the
              call carries a token) still run at /line/:id. */}
          <Route path="/j/:slug/:num" element={<JobLinkRedirect />} />
          <Route path="/line/:id" element={<Call />} />
          <Route path="/line/:id/done" element={<Done />} />

          {/* Agency (laptop) */}
          <Route path="/admin/login" element={<GuestOnly kind="admin" to="/admin/today"><AdminLogin /></GuestOnly>} />
          <Route path="/admin/logout" element={<AdminLogout />} />
          {/* Shops and small businesses: two screens, Kaamyab leads and Plans. */}
          <Route path="/shop/login" element={<GuestOnly kind="shop" to="/shop/leads"><ShopLogin /></GuestOnly>} />
          <Route path="/shop/logout" element={<ShopLogout />} />
          <Route path="/shop" element={<Navigate to="/shop/leads" replace />} />
          <Route path="/shop/leads" element={<RequireShop><ShopLeads /></RequireShop>} />
          <Route path="/shop/plan" element={<RequireShop><ShopPlan /></RequireShop>} />
          <Route path="/shop/calls" element={<RequireShop><ShopCalls /></RequireShop>} />
          <Route path="/shop/calls/:id" element={<RequireShop><ShopCallPage /></RequireShop>} />
          <Route path="/admin" element={<Navigate to="/admin/today" replace />} />
          <Route path="/admin/reviews" element={<Navigate to="/admin/today" replace />} />
          <Route path="/admin/today" element={admin(<Today />)} />
          <Route path="/admin/jobs" element={admin(<AgJobs />)} />
          <Route path="/admin/jobs/new" element={admin(<NewJobV3 />)} />
          <Route path="/admin/jobs/:id" element={admin(<JobRedirect />)} />
          <Route path="/admin/jobs/:id/share" element={admin(<GetCandidates />)} />
          <Route path="/admin/jobs/:id/candidates" element={admin(<Candidates />)} />
          <Route path="/admin/jobs/:id/candidates/:cid" element={admin(<CandidatePage />)} />
          <Route path="/admin/jobs/:id/lead-requests" element={admin(<LeadRequests />)} />
          <Route path="/admin/jobs/network" element={admin(<HireNetwork />)} />
          <Route path="/admin/workers/:id" element={admin(<WorkerHistory />)} />
          <Route path="/admin/jobs/:id/dashboard" element={<JobRedirect />} />
          <Route path="/admin/callers" element={admin(<AllCallers />)} />
          <Route path="/admin/candidates" element={<Navigate to="/admin/callers" replace />} />
          <Route path="/admin/plan" element={admin(<Plan />)} />
          <Route path="/admin/candidates/:id" element={admin(<CandidatePage />)} />
          <Route path="/admin/leads" element={admin(<SoftLeads />)} />
          <Route path="/admin/live" element={admin(<LiveEngine />)} />
          <Route path="/admin/placements" element={<Navigate to="/admin/today" replace />} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </StatusProvider>
  </BrowserRouter>,
);

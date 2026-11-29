import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import './styles.css';
import { StatusProvider } from './status.jsx';
import { AuthProvider, GuestOnly, RequireAdmin, RequireAnyLogin, RequireUser } from './auth.jsx';
// Admin (recruiter)
import AdminLogin from './screens/AdminLogin.jsx';
import { AdminLogout, WorkerLogout } from './screens/Logout.jsx';
import Welcome from './screens/Welcome.jsx';
import Account from './screens/Account.jsx';
import JobDashboard from './screens/JobDashboard.jsx';
import Jobs from './screens/Jobs.jsx';
import NewJob from './screens/NewJob.jsx';
import Scorecard from './screens/Scorecard.jsx';
// Worker (end user)
import WorkerLogin from './screens/WorkerLogin.jsx';
import JobList from './screens/JobList.jsx';
import JobDetail from './screens/JobDetail.jsx';
import MyJobs from './screens/MyJobs.jsx';
import Ringing from './screens/Ringing.jsx';
import Call from './screens/Call.jsx';
import Done from './screens/Done.jsx';

// Old share links (/apply/:jobId) open the job in the worker app.
function ApplyRedirect() {
  const { jobId } = useParams();
  return <Navigate to={`/jobs/${jobId}`} replace />;
}

const admin = (el) => <RequireAdmin>{el}</RequireAdmin>;
const worker = (el) => <RequireUser>{el}</RequireUser>;
const caller = (el) => <RequireAnyLogin>{el}</RequireAnyLogin>;

// No React.StrictMode: the call screen drives real audio and speech, and double-invoked
// effects would start two recognisers at once.
createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <StatusProvider>
      <AuthProvider>
        <Routes>
          {/* Worker app (phone) */}
          <Route path="/" element={<Welcome />} />
          <Route path="/login" element={<GuestOnly kind="user" to="/jobs"><WorkerLogin /></GuestOnly>} />
          <Route path="/logout" element={<WorkerLogout />} />
          <Route path="/account" element={worker(<Account />)} />
          <Route path="/jobs" element={worker(<JobList />)} />
          <Route path="/jobs/:id" element={worker(<JobDetail />)} />
          <Route path="/my" element={worker(<MyJobs />)} />
          <Route path="/apply/:jobId" element={<ApplyRedirect />} />
          <Route path="/call/:id/ringing" element={caller(<Ringing />)} />
          <Route path="/call/:id" element={caller(<Call />)} />
          <Route path="/call/:id/done" element={caller(<Done />)} />

          {/* Admin (recruiter, laptop) */}
          <Route path="/admin/login" element={<GuestOnly kind="admin" to="/admin"><AdminLogin /></GuestOnly>} />
          <Route path="/admin/logout" element={<AdminLogout />} />
          <Route path="/admin" element={<Navigate to="/admin/jobs" replace />} />
          <Route path="/admin/reviews" element={<Navigate to="/admin/jobs" replace />} />
          <Route path="/admin/jobs" element={admin(<Jobs />)} />
          <Route path="/admin/jobs/new" element={admin(<NewJob />)} />
          <Route path="/admin/jobs/:id" element={admin(<JobDashboard />)} />
          <Route path="/admin/candidates/:id" element={admin(<Scorecard />)} />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </StatusProvider>
  </BrowserRouter>,
);

import { useEffect, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { api } from '../api.js';

/**
 * A shared job link (/j/:agency/:num, e.g. from WhatsApp) opens that job in the worker app.
 * A worker who isn't logged in is sent to the login first and comes back to the job after.
 * An unknown or closed job falls back to the jobs list.
 */
export default function JobLinkRedirect() {
  const { slug, num } = useParams();
  const [to, setTo] = useState(null);

  useEffect(() => {
    let live = true;
    api.get(`/line/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(num)}`)
      .then((d) => live && setTo(d?.job?.id ? `/jobs/${encodeURIComponent(d.job.id)}` : '/jobs'))
      .catch(() => live && setTo('/jobs'));
    return () => { live = false; };
  }, [slug, num]);

  return to ? <Navigate to={to} replace /> : null;
}

import { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

// Which services are configured (Demo mode vs Live voice). Fetched once.
const StatusContext = createContext({ mode: 'demo', services: {} });

export function StatusProvider({ children }) {
  const [status, setStatus] = useState({ mode: 'demo', services: {}, loading: true });
  useEffect(() => {
    api.get('/status').then(setStatus).catch(() => setStatus({ mode: 'demo', services: {} }));
  }, []);
  return <StatusContext.Provider value={status}>{children}</StatusContext.Provider>;
}

export const useStatus = () => useContext(StatusContext);

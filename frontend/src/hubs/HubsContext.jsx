import { createContext, useCallback, useContext } from 'react';
import { listHubs } from '../api/hubs';
import { useApi } from '../hooks/useApi';

// Hub list fetched once after sign-in and shared by every form (E-01, ARCHITECTURE.md §7.2).
const HubsContext = createContext(null);

export function HubsProvider({ children }) {
  const fetchHubs = useCallback(() => listHubs(), []);
  const { data, loading, error, reload } = useApi(fetchHubs);
  const value = { hubs: data?.data ?? [], loading, error, reload };
  return <HubsContext.Provider value={value}>{children}</HubsContext.Provider>;
}

/** @returns {{ hubs: { id, name, lat, lng }[], loading: boolean, error: Error|null, reload: () => void }} */
export function useHubs() {
  const hubs = useContext(HubsContext);
  if (!hubs) {
    throw new Error('useHubs must be used inside <HubsProvider>');
  }
  return hubs;
}

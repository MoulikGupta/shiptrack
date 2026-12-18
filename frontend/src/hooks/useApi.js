import { useCallback, useEffect, useMemo, useState } from 'react';

/**
 * Runs an API function and tracks its state (ARCHITECTURE.md §7.2).
 * While a new request runs, the previous data stays available (no layout jump).
 * @param {() => Promise<any>} fetcher must be stable (wrap in useCallback) or it refetches every render
 * @returns {{ data: any, loading: boolean, error: Error|null, reload: () => void }}
 */
export function useApi(fetcher) {
  const [attempt, setAttempt] = useState(0);
  // A new object whenever a new request should run; results are tagged with it.
  const currentRequest = useMemo(() => ({ fetcher, attempt }), [fetcher, attempt]);
  const [result, setResult] = useState({ request: null, data: null, error: null });

  useEffect(() => {
    let ignore = false; // drop the result if the component unmounted or a newer request started
    currentRequest
      .fetcher()
      .then((data) => !ignore && setResult({ request: currentRequest, data, error: null }))
      .catch((error) => !ignore && setResult((previous) => ({ request: currentRequest, data: previous.data, error })));
    return () => {
      ignore = true;
    };
  }, [currentRequest]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const loading = result.request !== currentRequest;

  return { data: result.data, loading, error: loading ? null : result.error, reload };
}

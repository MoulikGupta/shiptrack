import { useCallback, useState } from 'react';

// crypto.randomUUID needs a secure page (HTTPS or localhost). Without it no key is sent, and the
// server simply treats the request as before (the header is optional).
function newKey() {
  return globalThis.crypto?.randomUUID?.();
}

/**
 * One Idempotency-Key per form (A-04): created when the form opens and reused for every retry,
 * so a double click or a retry after a lost answer creates one record, not two.
 * A form that has saved is closed or remounted, which gives the next save a new key.
 * @returns {[string|undefined, () => void]} the key, and a function that replaces it
 */
export function useIdempotencyKey() {
  const [key, setKey] = useState(newKey);
  const renew = useCallback(() => setKey(newKey()), []);
  return [key, renew];
}

// The server answers 422 IDEMPOTENCY_KEY_REUSED when a key already saved one request and now comes
// with different details: the earlier try did succeed, but its answer never reached the browser.
export const KEY_REUSED_CODE = 'IDEMPOTENCY_KEY_REUSED';

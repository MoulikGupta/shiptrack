import { useEffect } from 'react';

// Each route sets the browser tab title (IMPLEMENTATION.md §7.8).
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · ShipTrack` : 'ShipTrack';
  }, [title]);
}

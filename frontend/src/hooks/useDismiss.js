import { useEffect } from 'react';

/**
 * Closes a top-bar dropdown (bell, user menu) on a click outside it or on Escape.
 * Escape also puts focus back on the button that opened it, so keyboard users are not lost.
 * @param {boolean} open
 * @param {import('react').RefObject<HTMLElement>} containerRef wraps the button and the dropdown
 * @param {import('react').RefObject<HTMLElement>} buttonRef the button that opens it
 * @param {() => void} close
 */
export function useDismiss(open, containerRef, buttonRef, close) {
  useEffect(() => {
    if (!open) return undefined;
    function handlePointerDown(event) {
      if (!containerRef.current.contains(event.target)) close();
    }
    function handleKeyDown(event) {
      if (event.key !== 'Escape') return;
      // Stop here so Escape does not also close the shipment detail panel underneath.
      event.stopPropagation();
      close();
      buttonRef.current.focus();
    }
    document.addEventListener('mousedown', handlePointerDown);
    // Capture phase: runs before the page-wide Escape listener of the detail panel.
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, containerRef, buttonRef, close]);
}

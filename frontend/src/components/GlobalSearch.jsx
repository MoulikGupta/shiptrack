import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { hasModifier, isTypingTarget } from '../utils/keyboard';

// Same limit as the Shipments filter bar and the API's `q` validation.
const MAX_QUERY_LENGTH = 100;

/**
 * Top-bar search (IMPLEMENTATION.md §7.1, E-10). Enter opens the Shipments list filtered
 * by the text, so the list page stays the one place that runs searches.
 * Pressing "/" anywhere (outside a field) moves focus here.
 */
export default function GlobalSearch() {
  const [text, setText] = useState('');
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== '/' || hasModifier(event) || isTypingTarget(event.target)) return;
      // Stop the browser's own "/" action (Firefox quick find) and keep "/" out of the box.
      event.preventDefault();
      inputRef.current?.focus();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  function handleSubmit(event) {
    event.preventDefault();
    const query = text.trim();
    navigate(query ? `/shipments?${new URLSearchParams({ q: query })}` : '/shipments');
    setText('');
    inputRef.current?.blur();
  }

  function handleKeyDown(event) {
    // Escape leaves the box, so the next "/" or Escape works page-wide again.
    if (event.key === 'Escape') inputRef.current?.blur();
  }

  return (
    <form className="global-search" role="search" onSubmit={handleSubmit}>
      <label className="global-search__label">
        <span className="visually-hidden">Search shipments</span>
        <input
          ref={inputRef}
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          maxLength={MAX_QUERY_LENGTH}
          placeholder="Search shipments"
          aria-keyshortcuts="/"
        />
      </label>
      <kbd className="global-search__hint" aria-hidden="true">
        /
      </kbd>
    </form>
  );
}

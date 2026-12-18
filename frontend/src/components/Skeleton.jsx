// Grey placeholder shaped like the content that is loading (IMPLEMENTATION.md §7.5).
// Hidden from screen readers: the loading container announces "Loading…" instead.
export default function Skeleton({ width = '100%', height = 14 }) {
  return <span className="skeleton" style={{ width, height }} aria-hidden="true" />;
}

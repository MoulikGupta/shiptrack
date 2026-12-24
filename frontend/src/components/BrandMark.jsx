// The ShipTrack logo: an amber tile with a rising line (drawn after the mockup's mark). Decorative.
export default function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="16" height="16">
        <polyline
          points="4,16 10,10 14,14 20,7"
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

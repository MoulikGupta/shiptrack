import { useToast } from '../../toast/ToastContext';

/** The public page address for a shipment, on this site: https://…/t/<code> (A-05). */
export function trackingUrl(trackingCode) {
  return `${window.location.origin}/t/${trackingCode}`;
}

/**
 * Copies the public tracking link (A-05), for operators and admins to send to a customer.
 * The clipboard only works on HTTPS or localhost; otherwise the toast shows the link to copy by hand.
 */
export default function CopyTrackingLinkButton({ shipment }) {
  const showToast = useToast();
  const url = trackingUrl(shipment.trackingCode);

  async function handleClick() {
    try {
      await navigator.clipboard.writeText(url);
      showToast('Tracking link copied');
    } catch {
      showToast(`Copy this link: ${url}`);
    }
  }

  return (
    <button type="button" className="button" onClick={handleClick}>
      Copy tracking link
    </button>
  );
}

// Clicks a temporary link, the one way to start a download from code.
function clickLink(href, fileName) {
  const link = document.createElement('a');
  link.href = href;
  if (fileName) link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
}

/**
 * Saves a file the page already holds in memory (e.g. the CSV export).
 * Needed because the export needs the Authorization header, so a plain <a href> cannot fetch it.
 */
export function saveFile(blob, fileName) {
  const url = URL.createObjectURL(blob);
  clickLink(url, fileName);
  // Free the memory once the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Starts the download of a signed link (a shipment document, E-04). The link carries its own
 * permission, so the browser fetches it directly; the server answers "attachment", so the page stays.
 */
export function openDownloadLink(url) {
  clickLink(url);
}

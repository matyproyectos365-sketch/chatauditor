/**
 * Triggers a synchronous, DOM-attached Blob download that preserves user gesture
 * activation (avoiding jsPDF's internal setTimeout detach bug) and delays object URL
 * revocation so browsers and embedded iframes can finish reading the Blob.
 */
export function downloadBlob(
  blob: Blob,
  filename: string,
  options?: { keepUrlAlive?: boolean }
): string {
  const safeName = filename || 'archivo';

  // Legacy Edge / IE fallback
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : null;
  if (nav && typeof nav.msSaveOrOpenBlob === 'function') {
    nav.msSaveOrOpenBlob(blob, safeName);
    return '';
  }

  const url = URL.createObjectURL(blob);

  if (typeof document !== 'undefined' && document.body) {
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.rel = 'noopener noreferrer';
    link.style.position = 'fixed';
    link.style.left = '-9999px';
    link.style.top = '-9999px';
    link.style.opacity = '0';

    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  if (!options?.keepUrlAlive) {
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore revocation errors
      }
    }, 60_000);
  }

  return url;
}

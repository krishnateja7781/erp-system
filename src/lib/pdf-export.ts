/**
 * Loads the PDF libraries only when the user actually exports something.
 * jsPDF + html2canvas are ~400 KB; importing them at the top of a page made every
 * visit download and parse them even though most visits never press "Download".
 */
export async function loadPdfTools() {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  return { jsPDF, html2canvas };
}

/**
 * Render scale for html2canvas that stays inside mobile canvas limits.
 * iOS Safari refuses canvases over ~16.7 million pixels (and older Android
 * devices are similar), so a long resume or hall ticket at 2x on a phone came
 * out blank. Uses 2x when it fits, otherwise the largest scale that does.
 */
export function safeCanvasScale(el: HTMLElement, preferred = 2): number {
  const MAX_PIXELS = 16_000_000;
  const w = Math.max(1, el.scrollWidth);
  const h = Math.max(1, el.scrollHeight);
  const fits = Math.sqrt(MAX_PIXELS / (w * h));
  return Math.max(0.5, Math.min(preferred, fits));
}

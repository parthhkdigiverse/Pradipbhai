import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';

const A4_WIDTH_MM = 210;
const A4_HEIGHT_MM = 297;
const MARGIN_MM = 8;
const CONTENT_WIDTH_MM = A4_WIDTH_MM - MARGIN_MM * 2;
const CONTENT_HEIGHT_MM = A4_HEIGHT_MM - MARGIN_MM * 2;
const RENDER_WIDTH_PX = 794;
const RENDER_HEIGHT_PX = 1040;
const CANVAS_SCALE = 2;

function sanitizeFilename(name: string): string {
  const cleaned = String(name || 'document.pdf')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

/**
 * Compute row-safe page slice ranges (in canvas pixel coordinates) so multi-page
 * tables don't split through the middle of a `<tr>` row.
 */
function computePageSlices(canvas: HTMLCanvasElement, rowBottomsCssPx: number[]): Array<{ y: number; h: number }> {
  const maxSlicePx = Math.floor(canvas.width * (CONTENT_HEIGHT_MM / CONTENT_WIDTH_MM));
  const totalH = canvas.height;
  if (totalH <= maxSlicePx + 12) {
    return [{ y: 0, h: totalH }];
  }

  const rowBottomsCanvasPx = rowBottomsCssPx
    .map((b) => Math.round(b * CANVAS_SCALE))
    .filter((b) => b > 0 && b < totalH)
    .sort((a, b) => a - b);

  const slices: Array<{ y: number; h: number }> = [];
  let startY = 0;

  while (startY < totalH - 6) {
    const rawEnd = startY + maxSlicePx;
    if (rawEnd >= totalH - 6) {
      slices.push({ y: startY, h: totalH - startY });
      break;
    }

    // Prefer snapping cut point just after the last full <tr> row that fits
    let cutY = rawEnd;
    for (let i = rowBottomsCanvasPx.length - 1; i >= 0; i--) {
      const candidate = rowBottomsCanvasPx[i];
      if (candidate > startY + maxSlicePx * 0.45 && candidate <= rawEnd) {
        cutY = candidate;
        break;
      }
    }

    const sliceH = Math.max(1, cutY - startY);
    slices.push({ y: startY, h: sliceH });
    startY = cutY;
  }

  return slices;
}

/**
 * Render one or more standalone HTML documents directly to a downloaded `.pdf` file
 * without opening a print dialog box. Each entry in `htmlDocs` starts on a fresh page.
 */
export async function downloadHtmlPagesAsPdf(htmlDocs: string[], filename: string): Promise<void> {
  if (!Array.isArray(htmlDocs) || htmlDocs.length === 0) return;
  if (typeof document === 'undefined' || !document.body) return;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-10000px';
  iframe.style.top = '0';
  iframe.style.width = `${RENDER_WIDTH_PX}px`;
  iframe.style.height = `${RENDER_HEIGHT_PX}px`;
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  try {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    let isFirstPdfPage = true;

    for (const html of htmlDocs) {
      const doc = iframe.contentWindow?.document || iframe.contentDocument;
      if (!doc) continue;

      doc.open();
      doc.write(html);
      doc.close();

      if (doc.fonts?.ready) {
        await doc.fonts.ready.catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 50));

      const targetEl = doc.body;
      const bodyRect = targetEl.getBoundingClientRect();
      const rowBottomsCssPx = Array.from(doc.querySelectorAll('tr, .net-box, .sign-row, .sign-block'))
        .map((el) => el.getBoundingClientRect().bottom - bodyRect.top)
        .filter((v) => Number.isFinite(v) && v > 0);

      const canvas = await html2canvas(targetEl, {
        scale: CANVAS_SCALE,
        useCORS: true,
        backgroundColor: '#ffffff',
        width: RENDER_WIDTH_PX,
        windowWidth: RENDER_WIDTH_PX,
        logging: false,
      });

      const slices = computePageSlices(canvas, rowBottomsCssPx);
      for (const slice of slices) {
        if (!isFirstPdfPage) {
          pdf.addPage();
        }
        isFirstPdfPage = false;

        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = slice.h;
        const ctx = sliceCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          ctx.drawImage(canvas, 0, slice.y, canvas.width, slice.h, 0, 0, canvas.width, slice.h);
        }

        const imgData = sliceCanvas.toDataURL('image/jpeg', 0.94);
        const imgHeightMm = (slice.h * CONTENT_WIDTH_MM) / canvas.width;
        pdf.addImage(imgData, 'JPEG', MARGIN_MM, MARGIN_MM, CONTENT_WIDTH_MM, imgHeightMm, undefined, 'FAST');
      }
    }

    pdf.save(sanitizeFilename(filename));
  } finally {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}

export async function downloadHtmlAsPdf(html: string, filename: string): Promise<void> {
  await downloadHtmlPagesAsPdf([html], filename);
}

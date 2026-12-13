import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';

export interface VisitPdfExportResult {
  filename: string;
  pageCount: number;
}

/**
 * Generates an A4 portrait PDF from the rendered Visit Chittorgarh DOM invoice sheet
 * and overlays clickable PDF hyperlink annotations on any `[data-pdf-link="true"]` anchors.
 */
export async function exportVisitInvoiceWithLinksToPdf(
  element: HTMLElement,
  filename: string
): Promise<VisitPdfExportResult> {
  // Ensure embedded fonts (including Devanagari script) and footer/header logos finish loading before rasterization
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }
  const images = Array.from(element.querySelectorAll<HTMLImageElement>('img'));
  await Promise.all(
    images.map(
      (img) =>
        img.complete ||
        new Promise<void>((resolve) => {
          img.addEventListener('load', () => resolve(), { once: true });
          img.addEventListener('error', () => resolve(), { once: true });
        })
    )
  );

  const rootRect = element.getBoundingClientRect();
  const linkAnchors = Array.from(
    element.querySelectorAll<HTMLAnchorElement>('a[data-pdf-link="true"]')
  );

  const canvas = await html2canvas(element, {
    scale: 2.2,
    useCORS: true,
    allowTaint: false,
    backgroundColor: '#FFFFFF',
    logging: false,
    windowWidth: element.scrollWidth,
  });

  const imgData = canvas.toDataURL('image/png');
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = pdf.internal.pageSize.getWidth(); // 210mm
  const pageHeight = pdf.internal.pageSize.getHeight(); // 297mm

  const imgWidth = pageWidth;
  const imgHeight = (canvas.height * imgWidth) / canvas.width;
  const pxToMm = rootRect.width > 0 ? imgWidth / rootRect.width : pageWidth / 794;

  let pageCount = 1;

  if (imgHeight <= pageHeight + 2) {
    pdf.addImage(
      imgData,
      'PNG',
      0,
      0,
      imgWidth,
      Math.min(imgHeight, pageHeight),
      undefined,
      'FAST'
    );
  } else {
    let heightLeft = imgHeight;
    let position = 0;

    pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight, undefined, 'FAST');
    heightLeft -= pageHeight;

    while (heightLeft > 1) {
      position -= pageHeight;
      pdf.addPage();
      pageCount += 1;
      pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight, undefined, 'FAST');
      heightLeft -= pageHeight;
    }
  }

  // Add clickable hyperlink annotations mapped to each page
  if (rootRect.width > 0) {
    for (const anchor of linkAnchors) {
      const href = anchor.getAttribute('href');
      if (!href) continue;
      const r = anchor.getBoundingClientRect();
      const xMm = (r.left - rootRect.left) * pxToMm;
      const yTotalMm = (r.top - rootRect.top) * pxToMm;
      const wMm = r.width * pxToMm;
      const hMm = r.height * pxToMm;

      const targetPage = Math.floor(yTotalMm / pageHeight) + 1;
      const yOnPageMm = yTotalMm - (targetPage - 1) * pageHeight;
      if (targetPage >= 1 && targetPage <= pageCount && wMm > 0 && hMm > 0) {
        pdf.setPage(targetPage);
        pdf.link(xMm, yOnPageMm, wMm, hMm, { url: href });
      }
    }
  }

  const safeBase = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const finalName = safeBase.endsWith('.pdf') ? safeBase : `${safeBase}.pdf`;
  pdf.save(finalName);

  return { filename: finalName, pageCount };
}


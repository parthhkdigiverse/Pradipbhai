/**
 * Print an HTML document cleanly without falling back to printing the raw CRM page.
 * In Electron or popup-blocked browsers, prints from an isolated hidden iframe.
 */
export function printHtmlDocument(html: string, windowFeatures = 'width=960,height=920'): void {
  const isElectron =
    typeof window !== 'undefined' &&
    (Boolean((window as any).electronAPI?.isElectron) ||
      (typeof navigator !== 'undefined' && /Electron/i.test(navigator.userAgent)));

  if (!isElectron && typeof window !== 'undefined') {
    const printWin = window.open('', '_blank', windowFeatures);
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => {
        printWin.print();
      }, 250);
      return;
    }
  }

  if (typeof document === 'undefined' || !document.body) return;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 1000);
  };

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!doc || !iframe.contentWindow) {
    cleanup();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const win = iframe.contentWindow;
  win.addEventListener('afterprint', cleanup, { once: true });
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(cleanup, 60000);
    }
  }, 250);
}

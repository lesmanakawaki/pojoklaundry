declare global {
  interface Window {
    desktopPrint?: () => Promise<{ ok: boolean; reason?: string }>;
    AndroidPrint?: {
      printPage?: () => void;
      saveFileBase64?: (base64Data: string, fileName: string, mimeType: string) => void;
    };
  }
}

export function triggerPrintWithBodyClass(
  bodyClass: 'printing-invoice' | 'printing-report',
  onPrintFallback?: () => void
): void {
  document.body.classList.add(bodyClass);
  void document.body.offsetHeight;

  let cleaned = false;
  let afterPrintFired = false;
  let fallbackTimer: number | undefined;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.removeEventListener('afterprint', onAfterPrint);
    if (fallbackTimer !== undefined) {
      window.clearTimeout(fallbackTimer);
    }
    document.body.classList.remove(bodyClass);
  };

  const onAfterPrint = () => {
    afterPrintFired = true;
    cleanup();
  };

  window.addEventListener('afterprint', onAfterPrint);

  // 1. Electron Windows (.exe) native print bridge
  if (typeof window.desktopPrint === 'function') {
    fallbackTimer = window.setTimeout(cleanup, 30000);
    void window
      .desktopPrint()
      .then((res) => {
        if (res && !res.ok && res.reason && res.reason !== 'cancelled') {
          onPrintFallback?.();
        }
      })
      .catch(() => {
        onPrintFallback?.();
      })
      .finally(() => {
        window.setTimeout(cleanup, 400);
      });
    return;
  }

  // 2. Android APK (Capacitor WebView) native PrintManager bridge
  if (typeof window.AndroidPrint?.printPage === 'function') {
    const openedAt = Date.now();
    const onReturnFromDialog = () => {
      if (document.hidden) return;
      if (Date.now() - openedAt < 600) return;
      window.removeEventListener('focus', onReturnFromDialog);
      document.removeEventListener('visibilitychange', onReturnFromDialog);
      cleanup();
    };
    window.addEventListener('focus', onReturnFromDialog);
    document.addEventListener('visibilitychange', onReturnFromDialog);
    fallbackTimer = window.setTimeout(() => {
      window.removeEventListener('focus', onReturnFromDialog);
      document.removeEventListener('visibilitychange', onReturnFromDialog);
      cleanup();
    }, 20000);
    try {
      window.AndroidPrint.printPage();
    } catch {
      window.removeEventListener('focus', onReturnFromDialog);
      document.removeEventListener('visibilitychange', onReturnFromDialog);
      cleanup();
      onPrintFallback?.();
    }
    return;
  }

  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  const startedAt = performance.now();
  // Must invoke window.print() synchronously inside the user click gesture
  window.print();
  const elapsedMs = performance.now() - startedAt;

  // If embedded inside a sandboxed preview iframe without allow-modals,
  // Chromium ignores window.print() immediately (<40ms) and never fires afterprint.
  if (inIframe && !afterPrintFired && elapsedMs < 40) {
    window.setTimeout(() => {
      if (!afterPrintFired) {
        cleanup();
        onPrintFallback?.();
      }
    }, 250);
    return;
  }

  fallbackTimer = window.setTimeout(cleanup, 5000);
}

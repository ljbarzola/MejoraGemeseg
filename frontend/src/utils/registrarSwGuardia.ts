/**
 * Registra el service worker de la app del guardia (`/guardia`) para que abra aunque no haya señal.
 * Solo en la versión publicada (`import.meta.env.PROD`) y solo desde `GuardiaPage`, con alcance `/guardia`: ninguna
 * otra pantalla de la app queda bajo su control. Mejor esfuerzo: si falla, la app sigue funcionando con señal.
 */
export function registrarSwGuardia(): void {
  if (!import.meta.env.PROD) return;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  const registrar = async () => {
    try {
      await navigator.serviceWorker.register('/sw-guardia.js', { scope: '/guardia' });
      const listo = await navigator.serviceWorker.ready;
      const urls = performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .filter((n) => {
          try {
            const u = new URL(n);
            return u.origin === window.location.origin && u.pathname.startsWith('/assets/');
          } catch {
            return false;
          }
        });
      listo.active?.postMessage({ tipo: 'CACHEAR', urls });
    } catch {
      /* sin service worker la app sigue funcionando con señal */
    }
  };

  if (document.readyState === 'complete') void registrar();
  else window.addEventListener('load', () => { void registrar(); }, { once: true });
}

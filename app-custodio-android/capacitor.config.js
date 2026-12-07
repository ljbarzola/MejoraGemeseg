/**
 * Configuración de Capacitor de «Gemeseg Custodio».
 *
 * La app es un envoltorio nativo: su WebView carga la pantalla /campo ya publicada (server.url), así las mejoras de
 * la web llegan al celular sin reinstalar el APK. Lo que cambia entre versiones se decide al hacer
 * `npx cap sync` con la variable CAMPO_URL (lo hacen `npm run sync:prod` y `npm run sync:dev`):
 *
 *  - Producción (por defecto): https://app.gemeseg.com/campo — solo HTTPS, sin tráfico en claro.
 *  - Desarrollo: CAMPO_URL=http://<IP-de-tu-PC>:5475/campo — aquí (y solo aquí) se permite HTTP.
 */
const URL_PRODUCCION = 'https://app.gemeseg.com/campo';
const url = (process.env.CAMPO_URL || URL_PRODUCCION).trim();

let destino;
try {
  destino = new URL(url);
} catch {
  throw new Error(`CAMPO_URL no es una dirección válida: ${url}`);
}
if (destino.protocol !== 'https:' && destino.protocol !== 'http:') {
  throw new Error('CAMPO_URL debe empezar por https:// (producción) o http:// (desarrollo)');
}
// HTTP en claro solo si la dirección es de desarrollo (http://…). La de producción siempre es https.
const esDesarrollo = destino.protocol === 'http:';

/** @type {import('@capacitor/cli').CapacitorConfig} */
const config = {
  appId: 'com.gemeseg.custodio',
  appName: 'Gemeseg Custodio',
  webDir: 'www',
  android: {
    // Prohíbe contenido mixto (http dentro de https) salvo en la variante de desarrollo.
    allowMixedContent: esDesarrollo,
    backgroundColor: '#ffffff',
    // Imprescindible para el recorrido: con el puente nuevo de Capacitor, los puntos de ubicación dejan de llegar a la
    // página unos 5 minutos después de apagar la pantalla (ver README del plugin background-geolocation).
    useLegacyBridge: true,
    // El inspector de Chrome (chrome://inspect) solo en la variante de desarrollo.
    webContentsDebuggingEnabled: esDesarrollo,
    // Sin registro del puente: con 'debug' Capacitor escribe en la consola CADA resultado de un plugin, y el recorrido
    // entrega un punto de ubicación por segundo (llena el log y gasta batería). Los errores siguen saliendo en logcat.
    loggingBehavior: 'none',
  },
  server: {
    url,
    cleartext: esDesarrollo,
    // La app solo navega dentro de este sitio. Cualquier otro enlace (wa.me, tel:, mapas) se abre FUERA de la app.
    allowNavigation: [destino.hostname],
    // Pantalla local que se muestra si el servidor no responde (sin señal en la primera apertura).
    errorPath: 'error.html',
  },
  plugins: {
    // La página no se pinta debajo de la barra de estado: la pantalla /campo no declara `viewport-fit=cover`.
    SystemBars: { insetsHandling: 'native' },
    // Opcional (CAMPO_HTTP_NATIVO=1 al hacer sync): manda los fetch/XHR de la página por el motor nativo de Android.
    // Android frena la red del WebView tras ~5 min con la pantalla apagada; el motor nativo no. Apagado por defecto
    // porque cambia cómo viajan TODAS las peticiones (fotos incluidas): activarlo solo tras probarlo en un celular.
    CapacitorHttp: { enabled: process.env.CAMPO_HTTP_NATIVO === '1' },
    LocalNotifications: {
      smallIcon: 'ic_stat_marcacion',
      iconColor: '#ef3e1e',
    },
  },
};

module.exports = config;

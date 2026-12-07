# Gemeseg Custodio (app de Android)

App para el celular del custodio. Es la pantalla `/campo` de app.gemeseg.com metida en una app de Android, para tres
cosas que el navegador no puede hacer de forma confiable:

| Con el celular bloqueado | Navegador | App |
|---|---|---|
| Suena la alarma «Toca marcar» a la hora exacta | No | Sí |
| Se toma la ubicación del recorrido | No | Sí (aviso fijo «registrando el recorrido») |
| Dictar por voz sin internet | No | Sí, si el celular tiene el español descargado |

Además comparte texto y foto juntos por WhatsApp y mantiene la pantalla encendida mientras se viaja.

**Las mejoras de la pantalla de campo llegan solas**: la app abre `https://app.gemeseg.com/campo` (el mismo código de la
web). Solo hay que reinstalar el APK cuando cambia algo nativo (permisos, plugins, icono, versión de Android).

## Qué instalar una sola vez en la PC que compila

1. **JDK 21** (por ejemplo Temurin 21). Comprueba con `java -version`.
2. **Android SDK**. Lo más fácil es instalar **Android Studio** y abrirlo una vez (descarga el SDK 36 y las
   «Build-Tools»). Alternativa: solo las «command-line tools» y `sdkmanager "platforms;android-36" "build-tools;36.0.0"`.
3. Dile a Gradle dónde está el SDK, con una de estas dos cosas:
   - la variable de entorno `ANDROID_HOME` (carpeta del SDK; en Windows suele ser `C:\Users\TU_USUARIO\AppData\Local\Android\Sdk`), o
   - un archivo `android/local.properties` con `sdk.dir=C:\\Users\\TU_USUARIO\\AppData\\Local\\Android\\Sdk`.
4. **Node 22 o más** (ya lo tienes por el resto del proyecto).

La primera compilación descarga Gradle y las librerías de Android (varios cientos de MB, 5-10 min). Las siguientes son rápidas.

## Compilar

Desde la carpeta `app-custodio-android/`:

```bash
npm install                 # solo la primera vez
npm run sync:prod           # apunta la app a https://app.gemeseg.com/campo
npm run apk:debug           # APK de prueba  → salida/gemeseg-custodio-<versión>-debug.apk
npm run apk:release         # APK de producción (firmado, ver abajo) → salida/gemeseg-custodio-<versión>-release.apk
```

### Probar contra tu PC (variante de desarrollo)

Con el servidor de la web corriendo en tu PC (puerto 5475) y el celular en la misma red wifi:

```bash
npm run sync:dev            # busca la IP de tu PC y apunta la app a http://<IP>:5475/campo
npm run apk:debug
```

Si tu IP no se detecta, define la dirección a mano: `$env:CAMPO_URL="http://192.168.1.20:5475/campo"` (PowerShell) y
vuelve a ejecutar `npm run sync:dev`. El `http://` solo funciona en el APK **debug**; el de producción solo habla https.
**Después de probar, vuelve a ejecutar `npm run sync:prod` antes de compilar el APK de producción.**

## Firmar el APK de producción (una sola vez)

Android solo instala un APK firmado y solo deja actualizarlo si lo firma **la misma llave**. Guarda la llave y sus
claves en un lugar seguro (si se pierde, hay que desinstalar la app de cada celular para poner otra).

```bash
keytool -genkeypair -v -keystore gemeseg-custodio.jks -alias gemeseg-custodio -keyalg RSA -keysize 2048 -validity 10000
```

Luego copia `android/keystore.properties.example` como `android/keystore.properties` y pon tus claves. Ni el `.jks` ni
`keystore.properties` se suben al repositorio (ya están en `.gitignore`).

## Instalar el APK en un celular

1. Pasa el archivo `.apk` al celular (cable, Drive o WhatsApp a ti mismo).
2. Ábrelo desde «Archivos». Android pedirá **permitir instalar apps de esta fuente** (orígenes desconocidos): acéptalo
   solo para esa app (Archivos / Chrome / WhatsApp).
3. Abre «Gemeseg Custodio» y entra con tu código como siempre. Al preparar la salida la app explica y pide los permisos:
   ubicación, avisos y alarmas, micrófono.
4. Recomendado en cada celular: Ajustes → Aplicaciones → Gemeseg Custodio → Batería → **Sin restricciones**
   (algunos fabricantes, como Xiaomi, Huawei u Oppo, cierran las apps en segundo plano si no).
5. Para dictar sin internet: Ajustes → Idioma y entrada → Voz (Google) → descargar el español.

## Actualizar la app

- **Cambió la pantalla de campo** (lo normal): no hay que hacer nada, la app ya muestra la versión nueva al abrirla.
- **Cambió algo nativo**: sube `versionCode` (y `versionName`) en `android/app/build.gradle`, compila otro APK de
  producción con **la misma llave** e instálalo encima del anterior (no hace falta desinstalar; conserva los datos).

## Qué hay dentro

- `capacitor.config.js`: la dirección que abre la app (`CAMPO_URL`), solo https en producción, y que cualquier enlace
  fuera de app.gemeseg.com (WhatsApp, teléfono, mapas) se abre fuera de la app.
- `android/`: el proyecto de Android (permisos en `app/src/main/AndroidManifest.xml`, firma en `app/build.gradle`).
- `scripts/`: `sync.mjs` (prod/dev), `apk.mjs` (compila y copia el APK a `salida/`), `crear-iconos.mjs` (icono, pantalla
  de arranque y sonido de la alarma a partir del logo del repositorio).
- El lado de la web está en `frontend/src/utils/nativoCampo.ts` (único archivo que distingue app de navegador).

Plugins: `@capacitor/local-notifications` (alarma), `@capacitor-community/background-geolocation` (recorrido),
`@capacitor-community/speech-recognition` (dictado), `@capacitor-community/keep-awake`, `@capacitor/share` +
`@capacitor/filesystem` (compartir con foto) y `@capacitor/app` (volver a primer plano).

## Límites conocidos

- La alarma usa el canal de **notificaciones**: respeta el volumen de notificaciones y se silencia con el modo «No molestar».
- No hay pantalla completa sobre el bloqueo (el plugin de avisos no lo permite): el aviso sale arriba, con sonido y vibración.
- Android puede retrasar los avisos algunos segundos si el celular está en reposo profundo y no se dio el permiso de alarmas exactas.
- El servicio de ubicación pide un punto por segundo al GPS (el plugin no deja cambiarlo): gasta más batería que un
  punto cada 5 minutos. La app solo guarda un punto cada `ubicacionAutoMin`.
- Con la pantalla apagada Android frena la red del navegador interno tras ~5 min: los puntos se guardan y suben apenas
  se vuelve a abrir la app o llega señal. Si hace falta, `CAMPO_HTTP_NATIVO=1 npm run sync:prod` activa la red nativa
  (probarlo antes en un celular real: cambia cómo viajan todas las peticiones, fotos incluidas).

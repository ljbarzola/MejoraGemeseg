// Compila el APK con Gradle y lo copia a app-custodio-android/salida/.
//   node scripts/apk.mjs debug     → app-debug.apk (firmado con la llave de depuración; para probar)
//   node scripts/apk.mjs release   → APK de producción (firmado si existe android/keystore.properties)
// Requiere JDK 21 y el SDK de Android (ver README.md). Este script solo revisa que estén antes de lanzar Gradle.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const android = join(raiz, 'android');
const tipo = process.argv[2];
if (tipo !== 'debug' && tipo !== 'release') {
  console.error('Uso: node scripts/apk.mjs debug|release');
  process.exit(1);
}

const falta = [];
const java = spawnSync('java', ['-version'], { encoding: 'utf8', shell: true });
if (java.status !== 0) falta.push('Java (JDK 21): no se encontró `java`. Instálalo y reabre la terminal.');
else if (!/version "21\./.test(`${java.stderr}${java.stdout}`)) console.warn('Aviso: Capacitor 8 compila con JDK 21; tienes otra versión:\n' + (java.stderr || java.stdout).split('\n')[0]);
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
if (!sdk && !existsSync(join(android, 'local.properties'))) {
  falta.push('SDK de Android: define ANDROID_HOME (carpeta del SDK) o crea android/local.properties con  sdk.dir=C:\\Users\\TU_USUARIO\\AppData\\Local\\Android\\Sdk');
}
if (tipo === 'release' && !existsSync(join(android, 'keystore.properties'))) {
  console.warn('Aviso: no hay android/keystore.properties; el APK de producción saldrá SIN FIRMAR y Android no lo instalará. Mira el README (llave de firma).');
}
if (!existsSync(join(android, 'app', 'src', 'main', 'assets', 'capacitor.config.json'))) {
  falta.push('Falta preparar el proyecto: ejecuta primero `npm run sync:prod` (o `npm run sync:dev` para probar contra tu PC).');
}
if (falta.length) {
  console.error('Falta instalar antes de compilar:\n - ' + falta.join('\n - '));
  process.exit(1);
}

const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
const tarea = tipo === 'debug' ? 'assembleDebug' : 'assembleRelease';
// Ruta completa: algunas consolas de Windows no buscan programas en la carpeta actual.
const r = spawnSync(`"${join(android, gradlew)}"`, [tarea], { cwd: android, stdio: 'inherit', shell: true });
if (r.status !== 0) process.exit(r.status ?? 1);

const carpeta = join(android, 'app', 'build', 'outputs', 'apk', tipo);
const nombre = tipo === 'debug' ? 'app-debug.apk' : existsSync(join(carpeta, 'app-release.apk')) ? 'app-release.apk' : 'app-release-unsigned.apk';
const origen = join(carpeta, nombre);
if (!existsSync(origen)) { console.error(`Gradle terminó pero no encuentro ${origen}`); process.exit(1); }
const version = JSON.parse(readFileSync(join(raiz, 'package.json'), 'utf8')).version;
const salida = join(raiz, 'salida');
mkdirSync(salida, { recursive: true });
const destino = join(salida, `gemeseg-custodio-${version}-${tipo}${nombre.includes('unsigned') ? '-SIN-FIRMAR' : ''}.apk`);
copyFileSync(origen, destino);
console.log(`\nAPK listo: ${destino}`);

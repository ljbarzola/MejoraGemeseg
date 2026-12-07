// Genera el icono, la pantalla de arranque y el sonido de la alarma de la app, a partir del logo del repo.
// Uso: npm run iconos   (solo hace falta repetirlo si cambia el logo; los resultados ya están en android/)
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const logo = join(raiz, '..', 'frontend', 'public', 'resources', 'favicon.png'); // la «M» roja de Gemeseg
const assets = join(raiz, 'assets');
mkdirSync(assets, { recursive: true });

// 1) Deja solo la «M» roja (el archivo trae dos rayitas grises en los bordes) y recorta lo vacío.
const { data, info } = await sharp(logo).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
for (let i = 0; i < data.length; i += 4) {
  const rojo = data[i] > 190 && data[i + 1] < 130 && data[i + 2] < 110;
  if (!rojo) data[i + 3] = 0;
}
const marca = await sharp(data, { raw: info }).trim().png().toBuffer();

/** La «M» centrada y ocupando `fraccion` del lado del lienzo cuadrado `lado`, sobre `fondo` (o transparente). */
async function lienzo(lado, fraccion, fondo) {
  const m = await sharp(marca).resize({ width: Math.round(lado * fraccion), height: Math.round(lado * fraccion), fit: 'inside' }).toBuffer();
  const base = sharp({ create: { width: lado, height: lado, channels: 4, background: fondo ?? { r: 0, g: 0, b: 0, alpha: 0 } } });
  return base.composite([{ input: m, gravity: 'center' }]).png().toBuffer();
}

const BLANCO = { r: 255, g: 255, b: 255, alpha: 1 };
writeFileSync(join(assets, 'icon-only.png'), await lienzo(1024, 0.62, BLANCO));
writeFileSync(join(assets, 'icon-foreground.png'), await lienzo(1024, 0.5)); // el icono adaptable recorta los bordes: margen de seguridad
writeFileSync(join(assets, 'icon-background.png'), await sharp({ create: { width: 1024, height: 1024, channels: 4, background: BLANCO } }).png().toBuffer());
writeFileSync(join(assets, 'splash.png'), await lienzo(2732, 0.22, BLANCO));
writeFileSync(join(assets, 'splash-dark.png'), await lienzo(2732, 0.22, BLANCO));

// 2) Reparte los tamaños en android/ (mipmap, splash).
const r = spawnSync('npx', ['capacitor-assets', 'generate', '--android', '--assetPath', 'assets'], { cwd: raiz, stdio: 'inherit', shell: true });
if (r.status !== 0) { console.error('No se pudieron generar los iconos.'); process.exit(r.status ?? 1); }

// 3) Icono de la barra de avisos (blanco sobre transparente, como exige Android) y color de fondo del icono adaptable.
const dibujos = join(raiz, 'android', 'app', 'src', 'main', 'res', 'drawable');
mkdirSync(dibujos, { recursive: true });
writeFileSync(join(dibujos, 'ic_stat_marcacion.xml'), `<?xml version="1.0" encoding="utf-8"?>
<!-- Icono pequeño de los avisos (campana): Android lo pinta de un solo color. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M12,22c1.1,0 2,-0.9 2,-2h-4c0,1.1 0.9,2 2,2zM18,16v-5c0,-3.07 -1.63,-5.64 -4.5,-6.32V4c0,-0.83 -0.67,-1.5 -1.5,-1.5s-1.5,0.67 -1.5,1.5v0.68C7.64,5.36 6,7.92 6,11v5l-2,2v1h16v-1l-2,-2z" />
</vector>
`);
console.log('Iconos listos.');

// 4) Sonido de la alarma de marcación (res/raw/alarma_marcacion.wav): pitidos agudo-grave, ~4 s, sin dependencias.
const FS = 22050;
const SEG = 4;
const muestras = new Int16Array(FS * SEG);
for (let i = 0; i < muestras.length; i += 1) {
  const t = i / FS;
  const paso = Math.floor(t / 0.25); // cada 0,25 s alterna 988 Hz y 740 Hz, como la alarma de la pantalla
  const f = paso % 2 === 0 ? 988 : 740;
  const enTono = (t % 0.25) < 0.21; // pausa breve entre pitidos
  const cuadrada = Math.sin(2 * Math.PI * f * t) >= 0 ? 1 : -1;
  const ataque = Math.min(1, (t % 0.25) / 0.01);
  muestras[i] = enTono ? Math.round(cuadrada * ataque * 0.55 * 32767) : 0;
}
const datos = Buffer.from(muestras.buffer);
const cab = Buffer.alloc(44);
cab.write('RIFF', 0); cab.writeUInt32LE(36 + datos.length, 4); cab.write('WAVE', 8); cab.write('fmt ', 12);
cab.writeUInt32LE(16, 16); cab.writeUInt16LE(1, 20); cab.writeUInt16LE(1, 22); cab.writeUInt32LE(FS, 24);
cab.writeUInt32LE(FS * 2, 28); cab.writeUInt16LE(2, 32); cab.writeUInt16LE(16, 34); cab.write('data', 36); cab.writeUInt32LE(datos.length, 40);
const raw = join(raiz, 'android', 'app', 'src', 'main', 'res', 'raw');
mkdirSync(raw, { recursive: true });
writeFileSync(join(raw, 'alarma_marcacion.wav'), Buffer.concat([cab, datos]));
console.log('Sonido listo.');

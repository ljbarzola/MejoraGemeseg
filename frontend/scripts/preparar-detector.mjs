// Deja en public/mediapipe/ los archivos del detector local de «Probar cámara» (no van al repo: pesan 21 MB).
// Uso, una sola vez por copia del proyecto: npm install && node scripts/preparar-detector.mjs
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'public', 'mediapipe');
const MODELO = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/latest/efficientdet_lite0.tflite';

mkdirSync(join(destino, 'wasm'), { recursive: true });
for (const archivo of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(join(raiz, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm', archivo), join(destino, 'wasm', archivo));
}
const modelo = join(destino, 'efficientdet_lite0.tflite');
if (!existsSync(modelo)) {
  const r = await fetch(MODELO);
  if (!r.ok) throw new Error(`No se pudo bajar el detector (${r.status}) de ${MODELO}`);
  writeFileSync(modelo, Buffer.from(await r.arrayBuffer()));
}
console.log(`Detector listo en ${destino}`);

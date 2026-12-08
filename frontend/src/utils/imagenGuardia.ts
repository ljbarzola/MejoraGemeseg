/**
 * Fotos de la app del guardia: se comprimen en el celular a JPEG con el lado mayor de 1280 px y ≤ 300 KB, para que
 * suban rápido por datos móviles y quepan en la cola sin señal. Canvas nativo, sin librerías.
 */

const LADO = 1280;
const TOPE = 300 * 1024;

export class FotoGuardiaRechazada extends Error {}

interface Fuente { ancho: number; alto: number; dibujar: (c: CanvasRenderingContext2D, w: number, h: number) => void; liberar: () => void }

async function abrir(archivo: Blob): Promise<Fuente> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(archivo, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { ancho: bmp.width, alto: bmp.height, dibujar: (c, w, h) => c.drawImage(bmp, 0, 0, w, h), liberar: () => bmp.close() };
    } catch { /* se cae a <img> */ }
  }
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((ok, mal) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => mal(new FotoGuardiaRechazada('No se pudo leer la foto. Toma otra.'));
      i.src = url;
    });
    return { ancho: img.naturalWidth, alto: img.naturalHeight, dibujar: (c, w, h) => c.drawImage(img, 0, 0, w, h), liberar: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function aBlob(canvas: HTMLCanvasElement, calidad: number): Promise<Blob> {
  return new Promise((ok, mal) => {
    canvas.toBlob((b) => (b ? ok(b) : mal(new FotoGuardiaRechazada('No se pudo preparar la foto. Toma otra.'))), 'image/jpeg', calidad);
  });
}

export async function prepararFotoGuardia(archivo: File): Promise<Blob> {
  if (!archivo.type.startsWith('image/')) throw new FotoGuardiaRechazada('Ese archivo no es una foto.');
  const f = await abrir(archivo);
  try {
    let lado = LADO;
    let ultimo: Blob | null = null;
    for (let ronda = 0; ronda < 3; ronda++) {
      const escala = Math.min(1, lado / Math.max(f.ancho, f.alto));
      const w = Math.max(1, Math.round(f.ancho * escala));
      const h = Math.max(1, Math.round(f.alto * escala));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new FotoGuardiaRechazada('Este celular no puede preparar la foto.');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      f.dibujar(ctx, w, h);
      for (let q = 0.8; q >= 0.45 - 1e-9; q -= 0.1) {
        ultimo = await aBlob(canvas, q);
        if (ultimo.size <= TOPE) return ultimo;
      }
      lado = Math.round(lado * 0.8);
    }
    if (!ultimo) throw new FotoGuardiaRechazada('No se pudo preparar la foto. Toma otra.');
    return ultimo;
  } finally {
    f.liberar();
  }
}

export const mensajeFotoGuardia = (e: unknown): string =>
  e instanceof FotoGuardiaRechazada ? e.message : 'No se pudo preparar la foto. Toma otra.';

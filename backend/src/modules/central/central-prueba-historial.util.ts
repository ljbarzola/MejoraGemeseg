import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'fs';
import { join } from 'path';

/**
 * Historial local de «Probar cámara»: una línea por consulta en `historial.jsonl` y una página `historial.html`
 * que se rehace con cada una, para ver cómo van cambiando los tiempos y las respuestas. Solo texto: no se
 * guardan fotos. Opcional en la misma carpeta: `esperado.json` ({"archivo.jpg": "alarma"}) para contar aciertos
 * e `hitos.txt` (una línea por cambio hecho).
 */
export interface FilaHistorial {
  fecha: string;
  origen: string;
  modo: string;
  version: string;
  fotos: number;
  pregunta?: string;
  nivel: string;
  accion: string;
  respuesta?: string;
  ms: number;
  costoUsd: number;
  /** Desde que se mide el consumo del modelo local; las consultas anteriores no lo tienen. */
  tokensEntrada?: number;
  tokensSalida?: number;
  energiaWh?: number;
}

export const carpetaHistorial = () =>
  process.env.PRUEBA_CAMARA_HISTORIAL ||
  join(process.cwd(), 'historial-prueba-camara');

const escapar = (v: string | number | undefined) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

export function paginaHistorial(
  filas: FilaHistorial[],
  esperado: Record<string, string> = {},
  hitos: string[] = [],
): string {
  // Resumen por versión y modo: es lo que muestra el progreso.
  const grupos = new Map<
    string,
    {
      version: string;
      modo: string;
      n: number;
      ms: number;
      errores: number;
      con: number;
      bien: number;
      costo: number;
    }
  >();
  for (const f of filas) {
    const clave = `${f.version}|${f.modo}`;
    const g = grupos.get(clave) ?? {
      version: f.version,
      modo: f.modo,
      n: 0,
      ms: 0,
      errores: 0,
      con: 0,
      bien: 0,
      costo: 0,
    };
    g.n++;
    g.ms += f.ms;
    g.costo += f.costoUsd;
    if (f.nivel === 'error') g.errores++;
    else if (esperado[f.origen]) {
      g.con++;
      if (esperado[f.origen].split('|').includes(f.nivel)) g.bien++;
    }
    grupos.set(clave, g);
  }
  const resumen = [...grupos.values()]
    .map(
      (g) =>
        `<tr><td>${escapar(g.version)}</td><td>${escapar(g.modo)}</td><td>${g.n}</td><td>${(g.ms / g.n / 1000).toFixed(1)} s</td><td>${g.errores}</td><td>${g.con ? `${g.bien} de ${g.con}` : '—'}</td><td>US$ ${g.costo.toFixed(4)}</td></tr>`,
    )
    .join('');
  const detalle = [...filas]
    .reverse()
    .map((f) => {
      const ok =
        esperado[f.origen] && f.nivel !== 'error'
          ? esperado[f.origen].split('|').includes(f.nivel)
            ? '✓'
            : '✗'
          : '';
      return `<tr><td>${escapar(new Date(f.fecha).toLocaleString('es-EC', { timeZone: 'America/Guayaquil' }))}</td><td>${escapar(f.origen)}</td><td>${escapar(f.modo)}</td><td class="n n-${escapar(f.nivel)}">${escapar(f.nivel)} ${ok}</td><td>${escapar(f.accion)}${f.pregunta ? `<br><i>${escapar(f.pregunta)}</i> ${escapar(f.respuesta)}` : ''}</td><td>${(f.ms / 1000).toFixed(1)} s</td><td>${f.tokensEntrada ? `${f.tokensEntrada} + ${f.tokensSalida}` : '—'}</td><td>${f.energiaWh ? `${f.energiaWh} Wh` : '—'}</td><td>${escapar(f.version)}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html lang="es"><meta charset="utf-8"><title>Historial · Probar cámara</title>
<style>body{font:14px system-ui,sans-serif;margin:24px;color:#1a202c}h1{margin:0 0 4px}h2{margin:24px 0 8px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #e2e8f0;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f7fafc}
.n{font-weight:700;white-space:nowrap}.n-normal{color:#276749}.n-revisar{color:#975a16}.n-alarma{color:#c53030}.n-error{color:#718096}</style>
<h1>Historial de «Probar cámara»</h1><p>${filas.length} consultas. «Aciertos» compara el nivel con el esperado, solo en los archivos que lo tienen.</p>
${hitos.length ? `<h2>Cambios hechos</h2><ul>${hitos.map((h) => `<li>${escapar(h)}</li>`).join('')}</ul>` : ''}
<h2>Resumen</h2><table><tr><th>Versión</th><th>Modo</th><th>Consultas</th><th>Tiempo medio</th><th>Fallos</th><th>Aciertos</th><th>Costo</th></tr>${resumen}</table>
<h2>Detalle (lo último arriba)</h2><table><tr><th>Fecha</th><th>Archivo</th><th>Modo</th><th>Nivel</th><th>Qué dijo</th><th>Tardó</th><th>Tokens (entrada + salida)</th><th>Energía (tarjeta)</th><th>Versión</th></tr>${detalle}</table></html>`;
}

function leer(ruta: string) {
  return existsSync(ruta) ? readFileSync(ruta, 'utf8') : '';
}

export function anotarPrueba(fila: FilaHistorial): void {
  const carpeta = carpetaHistorial();
  mkdirSync(carpeta, { recursive: true });
  const datos = join(carpeta, 'historial.jsonl');
  appendFileSync(datos, `${JSON.stringify(fila)}\n`);
  const filas = leer(datos)
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as FilaHistorial);
  const esperado = JSON.parse(
    leer(join(carpeta, 'esperado.json')) || '{}',
  ) as Record<string, string>;
  const hitos = leer(join(carpeta, 'hitos.txt')).split(/\r?\n/).filter(Boolean);
  writeFileSync(
    join(carpeta, 'historial.html'),
    paginaHistorial(filas, esperado, hitos),
  );
}

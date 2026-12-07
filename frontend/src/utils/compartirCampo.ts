/**
 * «Compartir al guardar» de la pantalla de campo (`/campo`), como en Trace: después de guardar una foto, una
 * novedad, una marcación o una parada, el custodio puede mandarla por WhatsApp (al grupo del cliente o de la
 * operación) con la hoja de compartir del celular. Aquí solo hay lógica pura: componer el mensaje y llamar a la
 * Web Share API. La casilla y el estado están en `components/campo/Compartir.tsx`.
 *
 * Reglas: compartir NUNCA bloquea ni deshace el guardado (todo error o cancelación se ignora en silencio) y
 * `navigator.share` solo funciona dentro del toque del usuario, así que `compartirPorWhatsApp` es SÍNCRONA hasta
 * llamar a la API: se invoca en el mismo manejador del clic que guarda, antes de cualquier `await`.
 */

import { horaEC, urlMapa } from './formatoCampo';
import { compartirNativo, compartirNativoDisponible } from './nativoCampo';

const K_PREFERENCIA = 'campo:compartir';

export function leerPreferenciaCompartir(): boolean {
  try { return localStorage.getItem(K_PREFERENCIA) === '1'; } catch { return false; }
}

export function guardarPreferenciaCompartir(quiere: boolean): void {
  try { localStorage.setItem(K_PREFERENCIA, quiere ? '1' : '0'); } catch { /* sin almacenamiento */ }
}

export interface DatosMensaje {
  /** «GEM-0009 · Cliente»: lo que identifica el viaje en el grupo. */
  encabezado: string;
  /** «Marcación», «Novedad», «Parada», «Foto». */
  titulo: string;
  /** Instante en que se guarda (ISO); se muestra como hora de Ecuador. */
  hora: string;
  /** Lo principal, a continuación de la hora («Carga y sellos intactos: Sí»). */
  resumen?: string;
  /** Las demás líneas «Etiqueta: valor»; las que no tienen valor se omiten. */
  detalles?: { etiqueta: string; valor?: string | null }[];
  /** Algo que merece ojo del grupo (por ejemplo, una carga alterada): lleva una señal de aviso delante. */
  alerta?: boolean;
  ubicacion?: { lat: number; lng: number } | null;
}

/** El texto que se manda. El enlace al mapa solo va si se conoce la ubicación. */
export function componerMensaje(d: DatosMensaje): string {
  const lineas: string[] = [`\u{1F6E1}\u{FE0F} ${d.encabezado}`];
  lineas.push(`${d.alerta ? '\u{26A0}\u{FE0F} ' : ''}${d.titulo} ${horaEC(d.hora)}${d.resumen ? ` — ${d.resumen}` : ''}`);
  for (const x of d.detalles ?? []) {
    const valor = (x.valor ?? '').trim();
    if (valor) lineas.push(`${x.etiqueta}: ${valor}`);
  }
  if (d.ubicacion && Number.isFinite(d.ubicacion.lat) && Number.isFinite(d.ubicacion.lng)) {
    lineas.push(`\u{1F4CD} ${urlMapa(Number(d.ubicacion.lat.toFixed(6)), Number(d.ubicacion.lng.toFixed(6)))}`);
  }
  return lineas.join('\n');
}

/** ¿Hay una hoja de compartir del sistema (la de la app de Android o la Web Share API del navegador)? */
export const hayHojaCompartir = (): boolean => compartirNativoDisponible() || (typeof navigator !== 'undefined' && typeof navigator.share === 'function');

export type ViaCompartir = 'hoja' | 'enlace';

export interface ResultadoCompartir {
  /** `hoja`: la hoja de compartir del celular. `enlace`: se abrió WhatsApp con solo el texto. */
  via: ViaCompartir;
  /** Había foto pero no pudo ir con el mensaje: el custodio tiene que adjuntarla a mano. */
  fotoPendiente: boolean;
}

const nombreArchivo = (base: string) => `${base.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'foto'}.jpg`;

/**
 * Abre la hoja de compartir del celular con el texto (y la foto, si el navegador deja compartir archivos). Sin Web
 * Share cae a un enlace `wa.me` con solo el texto. Devuelve cómo se hizo, o null si no se pudo abrir nada.
 * DEBE llamarse dentro del toque del usuario (sin `await` antes).
 */
export function compartirPorWhatsApp(texto: string, foto: Blob | null | undefined, nombreFoto: string): ResultadoCompartir | null {
  // En la app de Android la hoja nativa comparte texto y foto juntos; no hace falta pedir que la adjunten a mano.
  if (compartirNativoDisponible() && compartirNativo(texto, foto, nombreArchivo(nombreFoto))) return { via: 'hoja', fotoPendiente: false };
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      const datos: ShareData = { text: texto };
      let fotoPendiente = !!foto;
      if (foto && typeof navigator.canShare === 'function') {
        const archivo = new File([foto], nombreArchivo(nombreFoto), { type: foto.type || 'image/jpeg' });
        if (navigator.canShare({ files: [archivo], text: texto })) { datos.files = [archivo]; fotoPendiente = false; }
      }
      // Cancelar la hoja o un error del navegador no son un problema: el registro ya está guardado.
      navigator.share(datos).catch(() => undefined);
      return { via: 'hoja', fotoPendiente };
    }
  } catch { /* se cae al enlace */ }
  try {
    window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener,noreferrer');
    return { via: 'enlace', fotoPendiente: !!foto };
  } catch {
    return null;
  }
}

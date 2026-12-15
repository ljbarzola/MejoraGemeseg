import type { AlertaSeguimiento } from '../../../types/custodiaSeguimiento';

/**
 * Varias alertas del servidor que cuentan la MISMA historia para la oficina: mientras un viaje sigue atrasado, el
 * servidor crea un aviso nuevo cada intervalo para la misma marcación perdida (clave `<hora>:1`, `<hora>:2`…).
 */
export interface GrupoAlerta {
  /** Identifica al grupo (no cambia con los reavisos): sirve para saber si la oficina ya lo vio. */
  clave: string;
  /** La alerta más reciente del grupo: de ella salen el texto y la severidad. */
  principal: AlertaSeguimiento;
  /** Todas las alertas abiertas del grupo, la más reciente primero. */
  alertas: AlertaSeguimiento[];
  cantidad: number;
}

/**
 * Agrupa por viaje + tipo + marcación perdida. La API no entrega la `clave` de la alerta; para las marcaciones
 * atrasadas su prefijo (antes de «:») es la hora esperada, que sí llega como `venceEn`: es lo mismo. Las demás
 * alertas (carga alterada, paradas) tienen clave propia sin «:» y forman un grupo cada una.
 * Los grupos salen del más reciente al más antiguo.
 */
export function agruparAlertas(alertas: AlertaSeguimiento[]): GrupoAlerta[] {
  const grupos = new Map<string, AlertaSeguimiento[]>();
  for (const a of alertas) {
    // «Custodia sin iniciar» se repite cada N minutos para la misma hora programada: se agrupa igual que las marcaciones.
    const vence = (a.tipo === 'MARCACION_ATRASADA' || a.tipo === 'CUSTODIA_SIN_INICIAR') && a.venceEn ? Date.parse(a.venceEn) : NaN;
    const clave = Number.isNaN(vence) ? `alerta:${a.id}` : `${a.custodiaId}:${a.tipo}:${vence}`;
    const lista = grupos.get(clave);
    if (lista) lista.push(a);
    else grupos.set(clave, [a]);
  }
  const porReciente = (a: AlertaSeguimiento, b: AlertaSeguimiento) => Date.parse(b.creadaEn) - Date.parse(a.creadaEn);
  return [...grupos.entries()]
    .map(([clave, lista]) => {
      const ordenadas = [...lista].sort(porReciente);
      return { clave, principal: ordenadas[0], alertas: ordenadas, cantidad: ordenadas.length };
    })
    .sort((a, b) => porReciente(a.principal, b.principal));
}

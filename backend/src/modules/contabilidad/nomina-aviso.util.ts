// Aviso de «viajes sin tarifa» para los documentos de pago (M5 de la auditoría 2026-12-07).
// Un rol de pago o una matriz con viajes sin tarifa sale con $0.00 en esas líneas y los totales quedan incompletos:
// el documento que se entrega a la persona no debe parecer definitivo, así que lleva este aviso bien visible.

const TIPOS: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };

/** Texto del aviso, o null si no hay viajes sin tarifa. `deUnaPersona` cambia «de esta persona» por «del período». */
export function textoAvisoSinTarifa(viajes: number, tipos: string[], deUnaPersona: boolean): string | null {
  if (!(viajes > 0)) return null;
  const t = tipos.map((x) => TIPOS[x] ?? x).join(', ');
  const donde = deUnaPersona ? 'de esta persona' : 'del período';
  return (
    `ATENCIÓN: ${viajes} ${viajes === 1 ? 'pago' : 'pagos'} ${donde} ${viajes === 1 ? 'no tiene' : 'no tienen'} tarifa definida${t ? ` (${t})` : ''} y salen con $0.00. ` +
    'Este documento está INCOMPLETO: define la tarifa en Contabilidad > Configuración > Tarifas y vuelve a descargarlo.'
  );
}

/** Aviso para una persona (cuenta sus líneas sin tarifa) a partir de su detalle de viajes. */
export function avisoDePersona(emp: any): string | null {
  const sin = (emp?.detalle ?? []).filter((v: any) => v.sin_tarifa);
  return textoAvisoSinTarifa(sin.length, [...new Set<string>(sin.map((v: any) => v.tipo_custodia))], true);
}

/** Aviso para todo el período (resumen, detalle, matriz). */
export function avisoDelPeriodo(nomina: any): string | null {
  const todos: any[] = (nomina?.empleados_detalle ?? []).flatMap((e: any) => e.detalle ?? []).filter((v: any) => v.sin_tarifa);
  return textoAvisoSinTarifa(todos.length, [...new Set<string>(todos.map((v: any) => v.tipo_custodia))], false);
}

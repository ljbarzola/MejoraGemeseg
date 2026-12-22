import { avisoCedula } from './validacionDatos';

/**
 * Lo que el servidor bloquea de una identificación (largo y forma), para avisar al salir del campo. Lo usan el formulario de
 * Proveedor y el de Factura (mismo criterio que `problemaIdentificacionProveedor` del servidor). Devuelve el problema en español
 * o null si está bien o está vacía (lo vacío lo avisa «Falta: …»).
 */
export function problemaIdentificacion(tipo: string, id: string): string | null {
  const v = id.trim().replace(/[\s.-]/g, '');
  if (!v) return null;
  if (tipo === 'RUC') {
    if (!/^\d{13}$/.test(v)) return 'El RUC debe tener 13 números, sin letras.';
    const provincia = Number(v.slice(0, 2));
    if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return 'Los dos primeros números (la provincia) van del 01 al 24 o son 30.';
    if (v.slice(10) === '000') return 'El RUC termina en 001 (o en otro establecimiento), nunca en 000.';
    const tercero = Number(v[2]);
    if (tercero === 7 || tercero === 8) return 'El tercer número del RUC no puede ser 7 ni 8.';
    if (tercero < 6 && avisoCedula(v.slice(0, 10))) return 'Es un RUC de persona natural: sus 10 primeros números deben ser una cédula válida.';
  }
  if (tipo === 'CEDULA') {
    if (!/^\d{10}$/.test(v)) return 'La cédula debe tener 10 números. Si es un RUC, elige «RUC».';
    const aviso = avisoCedula(v);
    if (aviso) return aviso;
  }
  if ((tipo === 'PASAPORTE' || tipo === 'EXTERIOR') && !/^[A-Za-z0-9-]{3,20}$/.test(v)) return 'De 3 a 20 letras o números, sin espacios.';
  return null;
}

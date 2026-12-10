import { aFecha } from './conciliacion.util';

/** Estado de cuenta leído por la IA (PDF, imagen o foto): se muestra al usuario para que lo revise; nada se guarda hasta que confirme. */
export interface MovimientoIA {
  fecha: string; // YYYY-MM-DD
  descripcion: string;
  referencia: string;
  monto: number; // + crédito (entró), − débito (salió)
}

export interface LecturaExtracto {
  banco: string;
  cuenta: string;
  desde: string | null;
  hasta: string | null;
  movimientos: MovimientoIA[];
  /** Filas que la IA devolvió pero no se pudieron usar (sin fecha o sin monto válido). */
  descartadas: number;
}

export const MAX_BYTES_EXTRACTO_IA = 10 * 1024 * 1024;
export const MAX_MOVIMIENTOS_IA = 1000;
export const TIPOS_EXTRACTO_IA = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const;

const texto = (v: unknown, max: number): string => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Convierte un monto que puede venir como número o como texto con formato de dinero («1.234,50», «1,234.50», «$ 20.00»). */
export function montoDeTexto(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  let s = v.replace(/[^\d.,\-()]/g, '');
  if (!s) return null;
  const negativo = s.includes('-') || (s.startsWith('(') && s.endsWith(')'));
  s = s.replace(/[-()]/g, '');
  const ultimaComa = s.lastIndexOf(',');
  const ultimoPunto = s.lastIndexOf('.');
  if (ultimaComa > -1 && ultimoPunto > -1) {
    // El separador que aparece último es el decimal.
    s = ultimaComa > ultimoPunto ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (ultimaComa > -1) {
    s = /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '');
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negativo ? -n : n;
}

/** Fecha a YYYY-MM-DD o null; acepta ISO, dd/mm/aaaa y similares. */
export function fechaDeTexto(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const d = new Date(`${t}T00:00:00Z`);
    return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t ? null : t;
  }
  return aFecha(t);
}

/**
 * Limpia lo que devolvió la IA: nunca se confía en el formato. Cada fila debe traer fecha válida y un monto distinto de cero
 * (el signo manda: crédito positivo, débito negativo; si la IA mandó «tipo» se usa para corregir el signo).
 */
export function normalizarLecturaExtracto(crudo: unknown): LecturaExtracto {
  const o = (crudo && typeof crudo === 'object' ? crudo : {}) as Record<string, unknown>;
  const lista = Array.isArray(o.movimientos) ? o.movimientos : [];
  const movimientos: MovimientoIA[] = [];
  let descartadas = 0;
  for (const item of lista.slice(0, MAX_MOVIMIENTOS_IA)) {
    const f = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const fecha = fechaDeTexto(f.fecha);
    let monto = montoDeTexto(f.monto);
    if (!fecha || monto === null || Math.abs(monto) < 0.005) { descartadas++; continue; }
    const tipo = texto(f.tipo, 12).toUpperCase();
    if (/^(D|DEB|DEBITO|DÉBITO|SALIDA|EGRESO)/.test(tipo)) monto = -Math.abs(monto);
    else if (/^(C|CRE|CREDITO|CRÉDITO|ENTRADA|INGRESO)/.test(tipo)) monto = Math.abs(monto);
    movimientos.push({ fecha, descripcion: texto(f.descripcion, 300), referencia: texto(f.referencia, 80), monto: Math.round((monto + Number.EPSILON) * 100) / 100 });
  }
  if (lista.length > MAX_MOVIMIENTOS_IA) descartadas += lista.length - MAX_MOVIMIENTOS_IA;
  const fechas = movimientos.map((m) => m.fecha).sort();
  return {
    banco: texto(o.banco, 100),
    cuenta: texto(o.cuenta, 60),
    desde: fechaDeTexto(o.desde) ?? fechas[0] ?? null,
    hasta: fechaDeTexto(o.hasta) ?? fechas[fechas.length - 1] ?? null,
    movimientos,
    descartadas,
  };
}

export function promptExtracto(hoy: string): string {
  return `Eres un asistente de contabilidad en Ecuador. El archivo es un ESTADO DE CUENTA o movimiento bancario (PDF, captura o foto). Transcribe sus movimientos tal como aparecen; no inventes nada.

Responde SOLO con un JSON con esta forma:
{"banco": "nombre del banco o vacío", "cuenta": "últimos dígitos o número de cuenta o vacío", "desde": "YYYY-MM-DD o vacío", "hasta": "YYYY-MM-DD o vacío",
 "movimientos": [{"fecha": "YYYY-MM-DD", "descripcion": "texto del movimiento", "referencia": "número de documento/comprobante o vacío", "monto": 123.45, "tipo": "CREDITO" o "DEBITO"}]}

Reglas:
- Una fila por movimiento, en el orden del documento. No incluyas saldos, totales, subtotales ni encabezados.
- «monto» es SIEMPRE positivo, solo el valor del movimiento (no el saldo acumulado). «tipo»: CREDITO si el dinero entró a la cuenta (depósito, transferencia recibida, acreditación), DEBITO si salió (pago, retiro, comisión, impuesto, transferencia enviada).
- Las fechas del documento suelen venir como día/mes/año (formato de Ecuador); conviértelas a YYYY-MM-DD. Si falta el año, usa el del periodo del estado de cuenta; hoy es ${hoy}.
- Los números pueden venir con coma decimal o punto decimal; entrégalos como número normal (por ejemplo 1234.5).
- Si una línea es ilegible, omítela. Si el archivo no es un estado de cuenta, devuelve {"movimientos": []}.`;
}

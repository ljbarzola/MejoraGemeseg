// Tabla dinámica del Dashboard de Contratación Pública (2026-12-09). Reutiliza el motor de la de Ventas
// (`ventas/ventas-pivot.util.ts`: armarPivot, opcionesDeFiltro, parsearConsulta) y solo cambia QUÉ se cuenta:
//   - Cada fila de origen es un CONTRATO. «Ventas» del motor = número de contratos, «Clientes» = entidades
//     distintas, «Monto» = valor del contrato (sin valor: cuenta como contrato pero no suma dólares).
//   - Dimensiones: entidad, tipo (pública/privada), sector, provincia, estado del contrato, mes de inicio y
//     proceso (el «tipo de compra» que se escribe a mano en el contrato; sin dato = «Sin dato») y tipo de turno de
//     los puestos (8, 12 o 24 horas). Datos extra: «Puestos» y «Guardias requeridos» (solo tienen sentido por turno).
// Lógica pura, sin base de datos.
import { cajaDeContrato, esPorCompletar, etiquetaTurno, ETIQUETAS_ESTADO, type ContratoFila, type EntidadFila } from './cp-dashboard.util';
import type { Parte } from '../../ventas/ventas-pivot.util';

export const DIMENSIONES_CP = ['entidad', 'tipo', 'sector', 'provincia', 'estado', 'mes', 'proceso', 'turno'] as const;
export type DimensionCP = (typeof DIMENSIONES_CP)[number];

export const ETIQUETA_DIMENSION_CP: Record<DimensionCP, string> = {
  entidad: 'Entidad',
  tipo: 'Pública o privada',
  sector: 'Sector',
  provincia: 'Provincia',
  estado: 'Estado del contrato',
  mes: 'Mes de inicio',
  proceso: 'Tipo de proceso',
  turno: 'Tipo de turno',
};

export interface ContratoPivotFila extends ContratoFila {
  tipoCompra: string | null;
}

export function partesDeContratos(
  entidades: EntidadFila[],
  contratos: ContratoPivotFila[],
  hoy: string,
): Parte[] {
  const entidadDe = new Map(entidades.map((e) => [e.id, e]));
  const partes: Parte[] = [];
  for (const c of contratos) {
    const e = entidadDe.get(c.entidadId);
    if (!e) continue;
    // Un contrato con puestos de varios turnos aparece una vez por turno: su monto se reparte en partes iguales (en
    // centavos exactos, como en Ventas con los servicios) y cuenta como UN contrato en los totales.
    const porTurno = new Map<string, { puestos: number; guardias: number }>();
    for (const p of c.puestosDetalle ?? []) {
      const t = etiquetaTurno(p.tipoTurno);
      const x = porTurno.get(t) ?? { puestos: 0, guardias: 0 };
      x.puestos++;
      x.guardias += p.guardias;
      porTurno.set(t, x);
    }
    const turnos = porTurno.size ? [...porTurno.entries()] : [['Sin puestos', { puestos: 0, guardias: 0 }] as const];
    const total = c.valorTotal ? Math.round(c.valorTotal * 100) : 0;
    const base = Math.floor(total / turnos.length);
    turnos.forEach(([turno, x], i) => partes.push({
      ventaId: c.id,
      clienteId: e.id,
      centavos: base + (i === 0 ? total - base * turnos.length : 0),
      sinMonto: !c.valorTotal,
      puestos: x.puestos,
      guardias: x.guardias,
      valores: {
        entidad: e.nombre.trim() || 'Sin nombre',
        tipo: e.tipo === 'PRIVADA' ? 'Privada' : 'Pública',
        sector: e.sector?.trim() || 'Sin sector',
        provincia: e.provincia?.trim() || 'Sin provincia',
        estado: ETIQUETAS_ESTADO[cajaDeContrato(c, hoy)],
        // Los «por completar» tienen fechas provisionales: no se reparten por mes de inicio.
        mes: esPorCompletar(c) ? 'Por completar' : c.fechaInicio.slice(0, 7),
        proceso: c.tipoCompra?.trim() || 'Sin dato',
        turno,
      },
    }));
  }
  return partes;
}

import type { DashboardRrhh } from '../../../services/padron.service';
import { num1, plural } from './util';

// «Lo importante del mes» (2026-12-10): tres frases cortas —una alerta, un avance y la decisión— armadas SOLO con los
// datos del Dashboard. Se juntan las señales del mes, se ordenan por peso y se toma la más fuerte. Si no hay señal, se
// dice que no la hay (no se inventa una).

export interface LoImportante {
  alerta: string;
  avance: string;
  decision: string;
}

interface Señal { peso: number; alerta: string; decision: string }

export function armarLoImportante({
  data, anterior, mes, mesAnt, vencidas,
}: {
  data: DashboardRrhh;
  anterior: DashboardRrhh['resumen'] | null;
  /** Nombre del mes («diciembre») y del anterior («noviembre»). */
  mes: string;
  mesAnt: string;
  /** Personas con entrenamiento vencido (null = no hay dato). */
  vencidas: number | null;
}): LoImportante {
  const r = data.resumen;
  const doc = data.documentacion;
  const motivo = [...data.salidasPorMotivo].filter((m) => m.cuentaRotacion).sort((a, b) => b.cantidad - a.cantidad)[0];
  const señales: Señal[] = [];

  if (r.rotacionNeta !== null && anterior?.rotacionNeta !== null && anterior && r.rotacionNeta > anterior.rotacionNeta && r.salidasQueCuentan > 0) {
    señales.push({
      peso: 80 + r.rotacionNeta,
      alerta: `La rotación neta subió a ${num1(r.rotacionNeta)}% (${num1(anterior.rotacionNeta)}% en ${mesAnt})${motivo ? `; pesa «${motivo.nombre}» (${motivo.cantidad})` : ''}.`,
      decision: `revisar las causas de ${motivo ? `«${motivo.nombre}»` : 'las salidas'} con los supervisores`,
    });
  }
  if (r.balance < 0) {
    señales.push({
      peso: 60 + Math.abs(r.balance),
      alerta: `El personal bajó en ${Math.abs(r.balance)}: ${plural(r.salidas, 'salida', 'salidas')} y ${plural(r.ingresos, 'ingreso', 'ingresos')}.`,
      decision: `reponer ${plural(Math.abs(r.balance), 'puesto', 'puestos')}`,
    });
  }
  if (vencidas !== null && vencidas > 0) {
    señales.push({
      peso: 70 + vencidas,
      alerta: `${plural(vencidas, 'persona tiene', 'personas tienen')} el entrenamiento vencido.`,
      decision: 'regularizar los entrenamientos vencidos',
    });
  }
  if (doc.leida && doc.porcentajeConCarpeta !== null && doc.porcentajeConCarpeta < 50) {
    señales.push({
      peso: 50,
      alerta: `Solo el ${num1(doc.porcentajeConCarpeta)}% del personal tiene carpeta en Drive.`,
      decision: 'completar la documentación digital',
    });
  }
  señales.sort((a, b) => b.peso - a.peso);
  const [primera, segunda] = señales;

  const avances: string[] = [];
  if (anterior && r.rotacionNeta !== null && anterior.rotacionNeta !== null && r.rotacionNeta < anterior.rotacionNeta) {
    avances.push(`La rotación neta bajó de ${num1(anterior.rotacionNeta)}% a ${num1(r.rotacionNeta)}% frente a ${mesAnt}.`);
  }
  if (r.balance > 0) avances.push(`El personal creció en ${r.balance} (${plural(r.ingresos, 'ingreso', 'ingresos')}, ${plural(r.salidas, 'salida', 'salidas')}).`);
  if (r.salidas === 0) avances.push(`Ninguna salida en ${mes}.`);
  if (anterior && r.ingresos > anterior.ingresos) avances.push(`${plural(r.ingresos, 'ingreso', 'ingresos')}, ${r.ingresos - anterior.ingresos} más que en ${mesAnt}.`);
  if (vencidas === 0) avances.push('Nadie tiene el entrenamiento vencido.');
  if (doc.leida && doc.conCarpeta > 0) avances.push(`${plural(doc.conCarpeta, 'persona ya tiene', 'personas ya tienen')} su carpeta en Drive.`);

  const decision = primera ? `${primera.decision}${segunda ? ` y ${segunda.decision}` : ''}.` : 'mantener el seguimiento mensual.';
  return {
    alerta: primera?.alerta ?? `Sin alertas en ${mes}.`,
    avance: avances[0] ?? 'Todavía no hay un avance que destacar.',
    decision: decision.charAt(0).toUpperCase() + decision.slice(1),
  };
}

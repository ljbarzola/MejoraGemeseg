import { useState, useEffect, useMemo, useRef, Fragment } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Send, CheckCircle2, XCircle, RotateCcw, Repeat, Wand2, Upload, ClipboardCheck, Trash2, UserPlus } from 'lucide-react';
import {
  getHorario,
  getPuestosByContrato,
  getCodigosTurno,
  upsertCeldaHorario,
  reemplazarCeldasPuestoHorario,
  intercambiarTurnoHorario,
  cambiarEstadoHorario,
  getHorarioPdfBlob,
  getHorarioExcelBlob,
  deleteHorario,
} from '../../../services/contratacion-publica.service';
import type {
  CPHorarioMensual,
  CPPuestoServicio,
  CPCodigoTurno,
} from '../../../types/contratacion-publica';
import SelectorPropio from '../../../components/common/SelectorPropio';
import { ESTADO_HORARIO_LABEL } from '../../../types/contratacion-publica';
import type { TurnoPuesto } from '../../../types/contratacion-publica';
import { horasEnPuesto, turnosConDiaYNoche } from '../../../utils/horasTurno';
import { choquesDeMatriz, lineaChoque } from '../../../utils/choquesHorario';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import { horasDeTurno } from '../puestos/turnosPuesto';
import CeldaTurnoSelect, { chipStyle } from '../../../components/operaciones/CeldaTurnoSelect';
import GeneradorPatronModal from './GeneradorPatronModal';
import ImportarExcelModal from './ImportarExcelModal';
import ExportarHorarioModal from './ExportarHorarioModal';
import { mensajeEliminarHorario } from '../../../utils/horarioEliminar';
import EjecutadoModal from './EjecutadoModal';
import { cedulaMostrable } from '../../../utils/postulacionValidacion';
import { usePerm } from '../../../contexts/PermissionsContext';
import { textoAprobadoPor, textoEnviadoPor } from '../../../components/operaciones/horarioAprobacion';

// Inicial del día de la semana en español, lunes primero (fila de encabezado).
const DIA_INICIAL = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];

const ESTADO_COLOR: Record<string, { bg: string; fg: string }> = {
  BORRADOR: { bg: '#fefcbf', fg: '#975a16' },
  ENVIADO: { bg: '#bee3f8', fg: '#2b6cb0' },
  APROBADO: { bg: '#c6f6d5', fg: '#276749' },
  RECHAZADO: { bg: '#fed7d7', fg: '#c53030' },
};

const TRANSICIONES: Record<string, string[]> = {
  BORRADOR: ['ENVIADO'],
  ENVIADO: ['APROBADO', 'RECHAZADO'],
  RECHAZADO: ['BORRADOR'],
  APROBADO: ['BORRADOR'], // se reabre con un motivo (botón «Reabrir»)
};

function formatFechaCorta(fecha: string): string {
  const [, mes, dia] = fecha.slice(0, 10).split('-');
  return `${dia}/${mes}`;
}

function diaSemanaInicial(fecha: string) {
  const [anio, mes, dia] = fecha.slice(0, 10).split('-').map((n) => parseInt(n, 10));
  const dow = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay(); // 0=domingo
  return DIA_INICIAL[(dow + 6) % 7];
}

/** Lista de fechas 'YYYY-MM-DD' entre fechaInicio y fechaFin del horario (rango real, no mes calendario). */
function listaFechas(fechaInicio: string, fechaFin: string): string[] {
  const [ai, mi, di] = fechaInicio.slice(0, 10).split('-').map((n) => parseInt(n, 10));
  const [af, mf, df] = fechaFin.slice(0, 10).split('-').map((n) => parseInt(n, 10));
  const inicio = Date.UTC(ai, mi - 1, di);
  const fin = Date.UTC(af, mf - 1, df);
  const out: string[] = [];
  for (let ts = inicio; ts <= fin; ts += 86400000) {
    const d = new Date(ts);
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`);
  }
  return out;
}

interface FilaGuardia {
  puestoId: number;
  puestoNombre: string;
  cedula: string;
  nombreGuardia: string;
  /** Ya no está en el puesto (se la quitó desde su ficha) pero conserva turnos de hoy en adelante «por reasignar». */
  yaNoEstaEnElPuesto?: boolean;
}

/** Fondo de los turnos «por reasignar» (de quien salió del puesto): Operaciones decide quién los cubre. */
const FONDO_POR_REASIGNAR = '#fde68a';

/** Ancho de cada columna de día en la grilla: cabe un código corto (D, N, L, D/8); el nombre completo sale al pasar el mouse. */
const ANCHO_DIA = 44;

/** «Día 08:00–20:00 · Noche 20:00–08:00»: las horas de este puesto (un turno «24 horas» se lee como Día y Noche). Vacío si no tiene turnos con hora. */
function textoDiaNoche(turnos: TurnoPuesto[] | null | undefined): string {
  const lista = turnosConDiaYNoche(turnos ?? []).filter((t) => t.horaInicio && t.horaFin);
  return lista.map((t) => `${t.nombre} ${t.horaInicio}–${t.horaFin}`).join(' · ');
}

export default function HorarioMensualEditor() {
  const navigate = useNavigate();
  const location = useLocation();
  // «Volver» regresa a donde se vino: la pantalla que abrió el horario lo deja en `state.volverA`
  // (el contrato, o la lista de Horarios con su filtro). Sin eso (enlace directo), a Horarios.
  const volverA = (location.state as { volverA?: string } | null)?.volverA ?? '/operaciones/horarios';
  const volverAlContrato = volverA.startsWith('/operaciones/contratos');
  const { id } = useParams();
  // Los horarios son de Operaciones: sin «escribir» ahí se ve todo, pero no se edita, envía, aprueba ni elimina
  // (el servidor responde 403 a todo eso).
  const puedeEscribir = usePerm().canWrite('OPERACIONES');
  const horarioId = Number(id);

  const [horario, setHorario] = useState<CPHorarioMensual | null>(null);
  const [puestos, setPuestos] = useState<CPPuestoServicio[]>([]);
  const [codigos, setCodigos] = useState<CPCodigoTurno[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  // matriz[`${puestoId}|${cedula}|${fecha}`] = código de turno
  const [matriz, setMatriz] = useState<Record<string, string>>({});
  // Claves `${puestoId}|${cedula}|${fecha}` de los turnos marcados «por reasignar».
  const [reasignar, setReasignar] = useState<Set<string>>(new Set());
  // Quienes tienen turnos por reasignar y ya no están en el puesto: se muestran como filas para no perderlos de vista.
  const [filasHuerfanas, setFilasHuerfanas] = useState<FilaGuardia[]>([]);
  const [cambiandoEstado, setCambiandoEstado] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [showRechazarForm, setShowRechazarForm] = useState(false);
  const [motivoReabrir, setMotivoReabrir] = useState('');
  const [showReabrirForm, setShowReabrirForm] = useState(false);
  const [errorReabrir, setErrorReabrir] = useState('');
  // Guardias que aparecen en dos puestos el mismo día (solo aviso: puede ser un doble turno real).
  const [confirmandoEstado, setConfirmandoEstado] = useState<string | null>(null);

  const [showIntercambio, setShowIntercambio] = useState(false);
  const [intercambioPuestoId, setIntercambioPuestoId] = useState('');
  const [intercambioFecha, setIntercambioFecha] = useState('');
  const [intercambioA, setIntercambioA] = useState('');
  const [intercambioB, setIntercambioB] = useState('');
  const [intercambiando, setIntercambiando] = useState(false);

  const [patronPuestoId, setPatronPuestoId] = useState<number | null>(null);
  const [importando, setImportando] = useState(false);
  const [exportandoHorario, setExportandoHorario] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<React.ReactNode | null>(null);
  const [verEjecutado, setVerEjecutado] = useState(false);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const load = () => {
    setLoading(true);
    setError('');
    getHorario(horarioId)
      .then(async (h) => {
        setHorario(h);
        const [p, c] = await Promise.all([getPuestosByContrato(h.contratoId), getCodigosTurno()]);
        setPuestos(p);
        setCodigos(c);
        const mat: Record<string, string> = {};
        const marcadas = new Set<string>();
        const huerfanas = new Map<string, FilaGuardia>();
        (h.celdas || []).forEach((celda) => {
          const fecha = celda.fecha.slice(0, 10);
          mat[`${celda.puestoId}|${celda.cedula}|${fecha}`] = celda.codigoTurno;
          if (celda.porReasignar) {
            marcadas.add(`${celda.puestoId}|${celda.cedula}|${fecha}`);
            const puesto = p.find((x) => x.id === celda.puestoId);
            if (puesto && !(puesto.guardias || []).some((g) => g.cedula === celda.cedula)) {
              huerfanas.set(`${celda.puestoId}|${celda.cedula}`, { puestoId: puesto.id, puestoNombre: puesto.nombre, cedula: celda.cedula, nombreGuardia: celda.nombreGuardia, yaNoEstaEnElPuesto: true });
            }
          }
        });
        setMatriz(mat);
        setReasignar(marcadas);
        setFilasHuerfanas([...huerfanas.values()]);
      })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar el horario.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, [horarioId]);

  const editable = horario?.estado === 'BORRADOR' && puedeEscribir;
  const fechas = useMemo(
    () => (horario ? listaFechas(horario.fechaInicio, horario.fechaFin) : []),
    [horario],
  );
  const codigosActivos = codigos.filter((c) => c.activo);
  // La leyenda dice «según el puesto» cuando algún puesto tiene su propia hora de entrada.
  const hayPuestosConOtraHora = puestos.some((p) => turnosConDiaYNoche(p.turnos ?? []).some((t) => t.horaInicio && t.horaInicio !== '07:00' && t.horaInicio !== '19:00'));
  const codigoPorCodigo = useMemo(() => {
    const map = new Map<string, CPCodigoTurno>();
    codigos.forEach((c) => map.set(c.codigo, c));
    return map;
  }, [codigos]);

  const filas: FilaGuardia[] = useMemo(() => {
    const out: FilaGuardia[] = [];
    puestos.forEach((p) => {
      (p.guardias || []).forEach((g) => {
        out.push({ puestoId: p.id, puestoNombre: p.nombre, cedula: g.cedula, nombreGuardia: g.nombreGuardia });
      });
    });
    // Quien salió del puesto sigue con su fila mientras tenga turnos por reasignar (así tampoco se pierden al guardar otra celda del puesto).
    return [...out, ...filasHuerfanas];
  }, [puestos, filasHuerfanas]);

  // Guardias en dos puestos el mismo día, solo de ESTE horario y calculado con lo que hay en pantalla (se actualiza al editar una celda).
  const choques = useMemo(() => {
    const nombres = new Map(filas.map((f) => [f.cedula, f.nombreGuardia]));
    return choquesDeMatriz(matriz, puestos, codigoPorCodigo, nombres);
  }, [matriz, puestos, codigoPorCodigo, filas]);

  const filasPorPuesto = useMemo(() => {
    const map = new Map<number, FilaGuardia[]>();
    filas.forEach((f) => {
      const arr = map.get(f.puestoId) || [];
      arr.push(f);
      map.set(f.puestoId, arr);
    });
    return map;
  }, [filas]);

  /**
   * Cobertura de cada puesto, día por día: cuántos guardias TRABAJAN (código que no es descanso y que no está «por reasignar»)
   * frente al mínimo que pide el puesto. `falta` > 0 = día descubierto. Solo cuenta a quienes siguen en el puesto.
   */
  const cobertura = useMemo(() => {
    const out = new Map<number, { requerido: number; dias: Map<string, { cubiertos: number; falta: number; turno?: 'Día' | 'Noche' }>; diasConFalta: number }>();
    puestos.forEach((p) => {
      // Un puesto de 24 h se cubre con Día y Noche: pide al menos 2 a la vez (mismo cálculo que el servidor).
      const requerido = Math.max(0, p.guardiasSimultaneosRequeridos ?? 1, p.tipoTurno === '24H' ? 2 : 0);
      const propias = (filasPorPuesto.get(p.id) || []).filter((f) => !f.yaNoEstaEnElPuesto);
      const dias = new Map<string, { cubiertos: number; falta: number; turno?: 'Día' | 'Noche' }>();
      let diasConFalta = 0;
      // Puesto de 24 h con un solo guardia: se dice QUÉ turno queda libre («falta el turno de noche»), no solo «−1».
      const [turnoDia, turnoNoche] = p.tipoTurno === '24H' ? turnosConDiaYNoche(p.turnos ?? []) : [];
      fechas.forEach((fe) => {
        const cubiertos = propias.filter((f) => {
          const k = `${f.puestoId}|${f.cedula}|${fe}`;
          const cod = matriz[k];
          return !!cod && !reasignar.has(k) && !codigoPorCodigo.get(cod)?.esDescanso;
        }).length;
        const falta = Math.max(0, requerido - cubiertos);
        if (falta > 0) diasConFalta++;
        let turno: 'Día' | 'Noche' | undefined;
        if (falta > 0 && cubiertos === 1 && turnoDia && turnoNoche) {
          const trabaja = propias.find((f) => { const k = `${f.puestoId}|${f.cedula}|${fe}`; const cod = matriz[k]; return !!cod && !reasignar.has(k) && !codigoPorCodigo.get(cod)?.esDescanso; });
          const c = trabaja ? codigoPorCodigo.get(matriz[`${trabaja.puestoId}|${trabaja.cedula}|${fe}`]) : undefined;
          const h = horasEnPuesto(c, p.turnos ?? []);
          if (h.horaInicio === turnoDia.horaInicio) turno = 'Noche';
          else if (h.horaInicio === turnoNoche.horaInicio) turno = 'Día';
        }
        dias.set(fe, { cubiertos, falta, turno });
      });
      out.set(p.id, { requerido, dias, diasConFalta });
    });
    return out;
  }, [puestos, filasPorPuesto, fechas, matriz, reasignar, codigoPorCodigo]);

  // Puestos con días sin cubrir (para avisarlo también en la pantalla de «Pedir aprobación»).
  const resumenFaltas = useMemo(() => puestos.flatMap((p) => {
    const c = cobertura.get(p.id);
    if (!c || c.diasConFalta === 0) return [];
    return [{ id: p.id, nombre: p.nombre, dias: c.diasConFalta, maxFalta: Math.max(...[...c.dias.values()].map((d) => d.falta)) }];
  }), [puestos, cobertura]);

  const handleCambiarCelda = async (fila: FilaGuardia, fecha: string, nuevoCodigo: string) => {
    if (!horario || !editable) return;
    const key = `${fila.puestoId}|${fila.cedula}|${fecha}`;
    setError('');
    if (nuevoCodigo) {
      // ruta rápida: upsert de una sola celda
      setMatriz((m) => ({ ...m, [key]: nuevoCodigo }));
      // Quien edita el turno ya decidió qué pasa con él: deja de estar «por reasignar» (el servidor también lo quita).
      setReasignar((r) => { if (!r.has(key)) return r; const n = new Set(r); n.delete(key); return n; });
      try {
        await upsertCeldaHorario(horario.id, {
          puestoId: fila.puestoId,
          cedula: fila.cedula,
          nombreGuardia: fila.nombreGuardia,
          fecha,
          codigoTurno: nuevoCodigo,
        });
      } catch (err: any) {
        setError(err.response?.data?.message || 'No se pudo guardar la celda.');
        load();
      }
      return;
    }

    // Limpiar celda: no hay endpoint de borrado puntual, se reemplaza el
    // lote completo del puesto sin esa celda (ver backend `reemplazarCeldasPuesto`).
    const filasDelPuesto = filasPorPuesto.get(fila.puestoId) || [];
    const celdasRestantes = filasDelPuesto
      .flatMap((f) =>
        fechas
          .filter((fe) => !(f.cedula === fila.cedula && fe === fecha))
          .map((fe) => ({ cedula: f.cedula, nombreGuardia: f.nombreGuardia, fecha: fe, codigo: matriz[`${f.puestoId}|${f.cedula}|${fe}`] })),
      )
      .filter((c) => c.codigo)
      .map((c) => ({ cedula: c.cedula, nombreGuardia: c.nombreGuardia, fecha: c.fecha, codigoTurno: c.codigo! }));

    setMatriz((m) => { const next = { ...m }; delete next[key]; return next; });
    setReasignar((r) => { if (!r.has(key)) return r; const n = new Set(r); n.delete(key); return n; });
    try {
      await reemplazarCeldasPuestoHorario(horario.id, { puestoId: fila.puestoId, celdas: celdasRestantes });
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo limpiar la celda.');
      load();
    }
  };

  const filasIntercambio = useMemo(
    () => filas.filter((f) => String(f.puestoId) === intercambioPuestoId),
    [filas, intercambioPuestoId],
  );

  const handleIntercambiar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!horario || !intercambioPuestoId || !intercambioFecha || !intercambioA || !intercambioB || intercambioA === intercambioB) {
      setError('Selecciona un puesto, una fecha y dos guardias distintos para intercambiar.');
      return;
    }
    setIntercambiando(true);
    setError('');
    try {
      await intercambiarTurnoHorario(horario.id, {
        puestoId: Number(intercambioPuestoId),
        fecha: intercambioFecha,
        cedulaA: intercambioA,
        cedulaB: intercambioB,
      });
      setShowIntercambio(false);
      setIntercambioPuestoId(''); setIntercambioFecha(''); setIntercambioA(''); setIntercambioB('');
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo intercambiar el turno.');
    } finally {
      setIntercambiando(false);
    }
  };

  const handleCambiarEstado = async (forzado?: string) => {
    const nuevoEstado = forzado ?? confirmandoEstado;
    setConfirmandoEstado(null);
    if (!horario || !nuevoEstado) return;
    setCambiandoEstado(true);
    setError('');
    try {
      await cambiarEstadoHorario(horario.id, {
        estado: nuevoEstado,
        motivoRechazo: nuevoEstado === 'RECHAZADO' ? motivoRechazo : undefined,
        motivo: horario.estado === 'APROBADO' && nuevoEstado === 'BORRADOR' ? motivoReabrir.trim() : undefined,
      });
      setShowRechazarForm(false);
      setShowReabrirForm(false);
      setMotivoRechazo('');
      setMotivoReabrir('');
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cambiar el estado del horario.');
    } finally {
      setCambiandoEstado(false);
    }
  };

  // «Exportar» (2026-11-16): un solo botón; el formato se elige en ExportarHorarioModal. Los dos se descargan
  // (abrir el PDF en otra pestaña después de esperar al servidor lo bloquea el navegador).
  const handleExportar = async (formato: 'excel' | 'pdf') => {
    if (!horario) return;
    try {
      const blob = formato === 'pdf' ? await getHorarioPdfBlob(horario.id) : await getHorarioExcelBlob(horario.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `horario_${horario.fechaInicio.slice(0, 10)}_${horario.fechaFin.slice(0, 10)}.${formato === 'pdf' ? 'pdf' : 'xlsx'}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(formato === 'pdf' ? 'No se pudo generar el PDF del horario.' : 'No se pudo generar el Excel del horario.');
    }
  };

  if (loading) return <div className="page-container"><div className="loading-state">Cargando horario...</div></div>;
  if (!horario) return <div className="page-container"><div className="empty-state">Horario no encontrado.</div></div>;

  const permitidas = puedeEscribir ? TRANSICIONES[horario.estado] || [] : [];
  const puestoPatron = patronPuestoId != null ? puestos.find((p) => p.id === patronPuestoId) : undefined;

  return (
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
        <button className="cacao-back-btn" onClick={() => navigate(volverA)} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> {volverAlContrato ? 'Volver al contrato' : 'Volver a Horarios'}
        </button>
        <OperacionesPageHeader
          title={`Horario del ${formatFechaCorta(horario.fechaInicio)} al ${formatFechaCorta(horario.fechaFin)}`}
          description={`Contrato ${horario.contrato?.numero ?? `n.º ${horario.contratoId}`}${horario.contrato?.entidad ? ` · ${horario.contrato.entidad.nombre}` : ''}. Quién cubre cada puesto, día por día.`}
          actions={
          <>
            <span className="status-badge" style={{ background: ESTADO_COLOR[horario.estado]?.bg, color: ESTADO_COLOR[horario.estado]?.fg }}>
              {ESTADO_HORARIO_LABEL[horario.estado] ?? horario.estado}
            </span>
            <button className="btn-secondary" onClick={() => setExportandoHorario(true)}>
              <Download size={16} /> Exportar
            </button>
            <button className="btn-secondary" onClick={() => setVerEjecutado(true)}>
              <ClipboardCheck size={16} /> Ejecutado
            </button>
            {editable && (
              <button className="btn-secondary" onClick={() => setImportando(true)}>
                <Upload size={16} /> Importar Excel
              </button>
            )}
            {editable && (
              <button className="btn-secondary" onClick={() => setShowIntercambio((v) => !v)}>
                <Repeat size={16} /> Intercambiar turno
              </button>
            )}
            {puedeEscribir && (
              <button
                className="btn-secondary"
                style={{ color: '#c53030' }}
                onClick={async () => setConfirmandoEliminar(await mensajeEliminarHorario(horario.id, horario.estado))}
              >
                <Trash2 size={16} /> Eliminar
              </button>
            )}
            {permitidas.includes('ENVIADO') && (
              <button className="auth-btn" disabled={cambiandoEstado} onClick={() => setConfirmandoEstado('ENVIADO')}>
                <Send size={16} /> Pedir aprobación
              </button>
            )}
            {permitidas.includes('APROBADO') && (
              <button className="auth-btn" disabled={cambiandoEstado} onClick={() => setConfirmandoEstado('APROBADO')} style={{ background: '#276749', borderColor: '#276749' }}>
                <CheckCircle2 size={16} /> Aprobar
              </button>
            )}
            {permitidas.includes('RECHAZADO') && (
              <button className="btn-secondary" disabled={cambiandoEstado} onClick={() => setShowRechazarForm((v) => !v)} style={{ color: '#c53030' }}>
                <XCircle size={16} /> Rechazar
              </button>
            )}
            {permitidas.includes('BORRADOR') && horario.estado !== 'APROBADO' && (
              <button className="btn-secondary" disabled={cambiandoEstado} onClick={() => setConfirmandoEstado('BORRADOR')}>
                <RotateCcw size={16} /> Volver a Borrador
              </button>
            )}
            {permitidas.includes('BORRADOR') && horario.estado === 'APROBADO' && puedeEscribir && (
              <button className="btn-secondary" disabled={cambiandoEstado} onClick={() => { setErrorReabrir(''); setShowReabrirForm((v) => !v); }} title="Volver a editar un horario ya aprobado; después hay que pedir la aprobación otra vez">
                <RotateCcw size={16} /> Reabrir
              </button>
            )}
          </>
          }
        />
      </div>

      {error && (
        <div ref={errorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem', whiteSpace: 'pre-line' }}>{error}</div>
      )}

      {!editable && (
        <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.82rem', color: '#2b6cb0' }}>
          Este horario está <strong>{ESTADO_HORARIO_LABEL[horario.estado] ?? horario.estado}</strong> — la matriz es de solo lectura. {horario.estado === 'BORRADOR' ? 'Tu permiso en Operaciones es solo de consulta.' : 'Solo se puede editar en Borrador.'}
          {horario.estado === 'RECHAZADO' && horario.motivoRechazo && (
            <div style={{ marginTop: '6px' }}>Motivo de rechazo: {horario.motivoRechazo}</div>
          )}
        </div>
      )}

      {(textoEnviadoPor(horario) || textoAprobadoPor(horario)) && (
        <div data-testid="horario-quien-aprobo" style={{ display: 'flex', gap: '18px', flexWrap: 'wrap', marginBottom: '16px', fontSize: '0.82rem', color: '#276749' }}>
          {textoEnviadoPor(horario) && <span style={{ color: '#2b6cb0' }}>{textoEnviadoPor(horario)}</span>}
          {textoAprobadoPor(horario) && <strong>{textoAprobadoPor(horario)}</strong>}
        </div>
      )}

      {horario.estado === 'BORRADOR' && horario.motivoReapertura && (
        <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: '0.84rem' }}>
          Este horario estaba aprobado y se reabrió: «{horario.motivoReapertura}». Cuando termines los cambios, pide la aprobación otra vez.
        </div>
      )}

      {choques.length > 0 && (
        <div role="note" data-testid="horario-choques" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 10, padding: '10px 14px', marginBottom: 16, fontSize: '0.84rem', lineHeight: 1.5 }}>
          <strong>{choques.length === 1 ? 'Un guardia aparece' : `${new Set(choques.map((c) => c.cedula)).size} guardias aparecen`} en dos puestos a la misma hora ({choques.length} {choques.length === 1 ? 'día' : 'días'}):</strong>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            {choques.slice(0, 12).map((c) => (
              <li key={`${c.cedula}-${c.fecha}`}>{lineaChoque(c)}</li>
            ))}
            {choques.length > 12 && <li>y {choques.length - 12} más</li>}
          </ul>
          <div style={{ marginTop: 4, color: '#9c4221' }}>Puedes guardar igual: puede ser un doble turno real. Es solo para que lo revises.</div>
        </div>
      )}

      {showReabrirForm && (
        <div className="admin-section" style={{ marginBottom: '16px' }}>
          <div className="form-group">
            <label htmlFor="motivo-reabrir">¿Por qué se reabre este horario aprobado? *</label>
            <textarea id="motivo-reabrir" value={motivoReabrir} onChange={(e) => { setMotivoReabrir(e.target.value); setErrorReabrir(''); }} rows={2} placeholder="Ej: cambió el guardia del 15 al 20" />
          </div>
          {errorReabrir && <div className="form-error">{errorReabrir}</div>}
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button className="btn-secondary" onClick={() => setShowReabrirForm(false)}>Cancelar</button>
            <button className="auth-btn" disabled={cambiandoEstado} onClick={() => { if (motivoReabrir.trim().length < 3) { setErrorReabrir('Escribe el motivo para poder reabrirlo.'); return; } void handleCambiarEstado('BORRADOR'); }}>Reabrir horario</button>
          </div>
        </div>
      )}

      {showRechazarForm && (
        <div className="admin-section" style={{ marginBottom: '16px' }}>
          <div className="form-group">
            <label>Motivo de rechazo (opcional)</label>
            <textarea value={motivoRechazo} onChange={(e) => setMotivoRechazo(e.target.value)} rows={2} />
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button className="btn-secondary" onClick={() => setShowRechazarForm(false)}>Cancelar</button>
            <button className="auth-btn" style={{ background: '#c53030', borderColor: '#c53030' }} onClick={() => setConfirmandoEstado('RECHAZADO')}>Confirmar Rechazo</button>
          </div>
        </div>
      )}

      {showIntercambio && (
        <form onSubmit={handleIntercambiar} className="admin-section" style={{ display: 'flex', gap: '14px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '16px' }}>
          <div className="form-group" style={{ margin: 0, minWidth: 220 }}>
            <label>Puesto</label>
            <SelectorPropio value={intercambioPuestoId} onChange={(v) => { setIntercambioPuestoId(v); setIntercambioA(''); setIntercambioB(''); }} placeholder="Elige el puesto" options={puestos.map((p) => ({ value: String(p.id), label: p.nombre }))} />
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 150 }}>
            <label>Día</label>
            <SelectorPropio value={intercambioFecha} onChange={setIntercambioFecha} placeholder="Elige el día" options={fechas.map((f) => ({ value: f, label: formatFechaCorta(f) }))} />
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 240 }}>
            <label>Guardia A</label>
            <SelectorPropio value={intercambioA} onChange={setIntercambioA} disabled={!intercambioPuestoId} placeholder="Elige al guardia" options={filasIntercambio.map((f) => ({ value: f.cedula, label: f.nombreGuardia, detalle: cedulaMostrable(f.cedula) || undefined }))} />
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 240 }}>
            <label>Guardia B</label>
            <SelectorPropio value={intercambioB} onChange={setIntercambioB} disabled={!intercambioPuestoId} placeholder="Elige al guardia" options={filasIntercambio.map((f) => ({ value: f.cedula, label: f.nombreGuardia, detalle: cedulaMostrable(f.cedula) || undefined }))} />
          </div>
          <button type="submit" className="auth-btn" disabled={intercambiando}>{intercambiando ? 'Intercambiando...' : 'Intercambiar'}</button>
          <button type="button" className="btn-secondary" onClick={() => setShowIntercambio(false)}>Cancelar</button>
        </form>
      )}

      {reasignar.size > 0 && (
        <div data-testid="leyenda-por-reasignar" style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 10px', fontSize: '0.82rem', color: '#4a5568', flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-block', width: 16, height: 16, borderRadius: 4, background: FONDO_POR_REASIGNAR, border: '1px solid #d69e2e' }} aria-hidden="true" />
          <strong>Por reasignar</strong>
          <span>({reasignar.size} {reasignar.size === 1 ? 'turno' : 'turnos'}): eran de una persona que ya no está en el puesto. Elige otro código o limpia la celda cuando alguien los cubra.</span>
        </div>
      )}

      {filas.length > 0 && (
        <div data-testid="leyenda-codigos" className="admin-section" style={{ padding: '10px 14px', marginBottom: 10 }}>
          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#4a5568', marginBottom: 6 }}>
            Qué significa cada código{editable ? ' (toca una celda para cambiarlo)' : ''}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', fontSize: '0.78rem', color: '#4a5568' }}>
            {codigosActivos.map((c) => (
              <span key={c.codigo} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={chipStyle(c.color)}>{c.codigo}</span>
                <span>{c.nombre}{c.horaInicio && c.horaFin ? ` (${c.horaInicio}–${c.horaFin}${hayPuestosConOtraHora ? ', según el puesto' : ''})` : ''}</span>
              </span>
            ))}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={chipStyle(null)}>·</span><span>Sin turno</span>
            </span>
          </div>
          <div style={{ marginTop: 8, fontSize: '0.76rem', color: '#4a5568' }}>
            <strong>Fila «Cobertura» de cada puesto:</strong>{' '}
            <span style={{ color: '#276749', fontWeight: 700 }}>3/3</span> = hay los guardias que pide el puesto ese día;{' '}
            <span style={{ color: '#c53030', fontWeight: 700 }}>−1</span> = falta un guardia. Solo cuentan los turnos de trabajo, no los descansos.
          </div>
        </div>
      )}

      <div className="admin-section" style={{ padding: 0, overflow: 'hidden' }}>
        {filas.length === 0 ? (
          <div className="empty-state">
            Este contrato no tiene guardias asignados a sus puestos todavía.
            {puedeEscribir && (
              <div style={{ marginTop: 12 }}>
                <button type="button" className="auth-btn" onClick={() => navigate(`/operaciones/contratos/${horario.contratoId}?tab=PUESTOS`)}>
                  <UserPlus size={16} /> Asignar guardias
                </button>
              </div>
            )}
          </div>
        ) : (
          <div style={{ overflow: 'auto', maxHeight: '62vh' }}>
            <table style={{ borderCollapse: 'collapse', width: 'max-content', minWidth: '100%', fontSize: '0.78rem' }}>
              <thead>
                <tr>
                  <th style={{ position: 'sticky', left: 0, top: 0, zIndex: 3, background: '#f7fafc', border: '1px solid #e2e8f0', padding: '8px 10px', minWidth: '180px', textAlign: 'left' }}>
                    Guardia
                  </th>
                  {fechas.map((f) => (
                    <th key={f} title={formatFechaCorta(f)} style={{ position: 'sticky', top: 0, zIndex: 2, background: '#f7fafc', border: '1px solid #e2e8f0', padding: '4px 0', width: ANCHO_DIA, minWidth: ANCHO_DIA, maxWidth: ANCHO_DIA, textAlign: 'center' }}>
                      <div style={{ fontSize: '0.66rem', color: '#94a3b8' }}>{diaSemanaInicial(f)}</div>
                      <div>{f.slice(8, 10)}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {puestos.map((p) => {
                  const filasPuesto = filasPorPuesto.get(p.id) || [];
                  if (filasPuesto.length === 0) return null;
                  // Códigos usados en este puesto cuyas horas no son las de su jornada (ej. D de 12 h en un puesto de 8 h).
                  const horasJornada = ({ '8H': 8, '12H': 12, '24H': 24 } as Record<string, number>)[p.tipoTurno];
                  const codigosUsados = new Set<string>();
                  for (const fila of filasPuesto) for (const f of fechas) { const v = matriz[`${fila.puestoId}|${fila.cedula}|${f}`]; if (v) codigosUsados.add(v); }
                  // Un puesto de 24 h se cubre con Día y Noche (12 h cada uno): lo esperable allí es de 12 h; en los demás, la duración de su jornada.
                  const horasEsperadas = p.tipoTurno === '24H' ? 12 : horasJornada;
                  const codigosRaros = horasEsperadas ? [...codigosUsados].filter((cod) => {
                    const c = codigoPorCodigo.get(cod);
                    const h = horasDeTurno(c?.horaInicio, c?.horaFin);
                    return h != null && h !== horasEsperadas;
                  }) : [];
                  const horasPuesto = textoDiaNoche(p.turnos);
                  return (
                    <Fragment key={p.id}>
                      <tr>
                        <td
                          colSpan={fechas.length + 1}
                          style={{ position: 'sticky', left: 0, background: '#edf2f7', border: '1px solid #e2e8f0', padding: '6px 10px' }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' }}>
                            <span style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{p.nombre} · {p.tipoTurno}{horasPuesto && <span style={{ fontWeight: 500, color: '#4a5568', fontSize: '0.74rem', marginLeft: 8 }}>{horasPuesto}</span>}</span>
                            {codigosRaros.length > 0 && (
                              <span role="note" title={p.tipoTurno === '24H' ? `Un puesto de 24 horas se cubre con dos turnos de 12 horas: D (día) y N (noche), cada uno con sus horas. El horario usa ${codigosRaros.join(', ')}, que tiene otra duración.` : `Este puesto es de ${horasJornada} horas, pero el horario usa ${codigosRaros.join(', ')} (otra duración). Cambia esos turnos o la jornada del puesto.`} style={{ fontSize: '0.72rem', color: '#7b341e', background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: 8, padding: '2px 8px', marginRight: 'auto' }}>
                                {p.tipoTurno === '24H' ? `24 h se cubre con D (día) y N (noche). Aquí usa ${codigosRaros.join(', ')}` : `Usa ${codigosRaros.join(', ')}: no son turnos de ${horasJornada} h`}
                              </span>
                            )}
                            {editable && (
                              <button
                                className="btn-secondary"
                                style={{ fontSize: '0.72rem', padding: '3px 9px', whiteSpace: 'nowrap' }}
                                onClick={() => setPatronPuestoId(p.id)}
                              >
                                <Wand2 size={13} /> Generar patrón
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {filasPuesto.map((fila) => (
                        <tr key={`${fila.puestoId}-${fila.cedula}`}>
                          <td style={{ position: 'sticky', left: 0, zIndex: 1, background: '#fff', border: '1px solid #e2e8f0', padding: '6px 10px', whiteSpace: 'nowrap' }}>
                            <div style={{ fontWeight: 600 }}>{fila.nombreGuardia}</div>
                            {fila.yaNoEstaEnElPuesto
                              ? <div style={{ fontSize: '0.68rem', color: '#975a16', fontWeight: 700 }}>Por reasignar · ya no está en el puesto</div>
                              : <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{cedulaMostrable(fila.cedula)}</div>}
                          </td>
                          {fechas.map((f) => {
                            const key = `${fila.puestoId}|${fila.cedula}|${f}`;
                            const valor = matriz[key] || '';
                            const codigoInfo = valor ? codigoPorCodigo.get(valor) : undefined;
                            const porReasignar = reasignar.has(key);
                            const titulo = codigoInfo ? `${formatFechaCorta(f)} · ${valor} = ${codigoInfo.nombre}` : formatFechaCorta(f);
                            return (
                              <td key={f} data-por-reasignar={porReasignar ? 'true' : undefined} title={porReasignar ? `${titulo} · Por reasignar` : titulo} style={{ border: porReasignar ? '1px solid #d69e2e' : '1px solid #e2e8f0', padding: 0, textAlign: 'center', width: ANCHO_DIA, minWidth: ANCHO_DIA, maxWidth: ANCHO_DIA, background: porReasignar ? FONDO_POR_REASIGNAR : undefined }}>
                                {editable ? (
                                  <CeldaTurnoSelect
                                    valor={valor}
                                    codigos={codigosActivos}
                                    turnosPuesto={p.turnos}
                                    onChange={(nuevo) => handleCambiarCelda(fila, f, nuevo)}
                                    etiqueta={`${fila.nombreGuardia}, día ${formatFechaCorta(f)}`}
                                    fondo={porReasignar ? FONDO_POR_REASIGNAR : codigoInfo?.color ? `${codigoInfo.color}33` : 'transparent'}
                                    color={porReasignar ? '#744210' : codigoInfo?.color || '#2d3748'}
                                  />
                                ) : (
                                  <div style={{ padding: '6px 1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700, background: porReasignar ? FONDO_POR_REASIGNAR : codigoInfo?.color ? `${codigoInfo.color}33` : 'transparent', color: porReasignar ? '#744210' : codigoInfo?.color || '#2d3748' }}>
                                    {valor || '·'}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {(() => {
                        const cob = cobertura.get(p.id);
                        if (!cob || cob.requerido === 0) return null;
                        return (
                          <tr data-testid={`cobertura-puesto-${p.id}`}>
                            <td style={{ position: 'sticky', left: 0, zIndex: 1, background: '#f7fafc', border: '1px solid #e2e8f0', padding: '6px 10px', whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: 700, fontSize: '0.74rem', color: cob.diasConFalta ? '#c53030' : '#276749' }}>
                                {cob.diasConFalta ? `Falta cubrir ${cob.diasConFalta} ${cob.diasConFalta === 1 ? 'día' : 'días'}` : 'Todos los días cubiertos'}
                              </div>
                              <div style={{ fontSize: '0.68rem', color: '#718096' }}>Cobertura · mínimo {cob.requerido} por día</div>
                              {(() => {
                                // En un puesto de 24 h con un solo guardia, la fila dice qué turno queda sin nadie.
                                const t = new Set([...cob.dias.values()].filter((d) => d.falta > 0 && d.turno).map((d) => d.turno));
                                if (t.size === 0) return null;
                                return <div style={{ fontSize: '0.68rem', color: '#c53030', fontWeight: 600 }}>{t.size === 1 ? `Falta el turno de ${[...t][0] === 'Noche' ? 'noche' : 'día'}` : 'Faltan turnos de día y de noche'}</div>;
                              })()}
                            </td>
                            {fechas.map((f) => {
                              const d = cob.dias.get(f) ?? { cubiertos: 0, falta: cob.requerido };
                              const ok = d.falta === 0;
                              return (
                                <td
                                  key={f}
                                  title={ok ? `${formatFechaCorta(f)} · ${d.cubiertos} de ${cob.requerido} cubiertos` : d.turno ? `${formatFechaCorta(f)} · falta el turno de ${d.turno === 'Noche' ? 'noche' : 'día'}` : `${formatFechaCorta(f)} · falta ${d.falta} (hay ${d.cubiertos} de ${cob.requerido})`}
                                  style={{ border: '1px solid #e2e8f0', padding: '5px 0', textAlign: 'center', width: ANCHO_DIA, minWidth: ANCHO_DIA, maxWidth: ANCHO_DIA, fontSize: '0.7rem', fontWeight: 700, background: ok ? '#f0fff4' : '#fff5f5', color: ok ? '#276749' : '#c53030' }}
                                >
                                  {ok ? `${d.cubiertos}/${cob.requerido}` : `−${d.falta}`}
                                  {!ok && d.turno && <div style={{ fontSize: '0.56rem', fontWeight: 600, lineHeight: 1 }}>{d.turno === 'Noche' ? 'noche' : 'día'}</div>}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })()}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmandoEstado != null && (
        <ConfirmDialog
          title={confirmandoEstado === 'ENVIADO' ? 'Pedir aprobación' : 'Cambiar estado del horario'}
          message={confirmandoEstado === 'ENVIADO'
            ? (
              <>
                <p style={{ margin: 0 }}>El horario quedará «Por aprobar» y no se podrá editar. Les llegará una notificación en la app a quienes trabajan en Operaciones para que lo revisen.</p>
                {resumenFaltas.length > 0 && (
                  <div data-testid="confirmar-faltas" style={{ marginTop: 10, background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 8, padding: '8px 12px', fontSize: '0.86rem' }}>
                    <strong>{resumenFaltas.length === 1 ? 'Todavía hay un puesto con días sin cubrir.' : `Todavía hay ${resumenFaltas.length} puestos con días sin cubrir.`}</strong> El sistema no deja pedir la aprobación hasta cubrirlos; si confirmas, te mostrará el detalle de cada día.
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {resumenFaltas.map((x) => <li key={x.id}>{x.nombre}: {x.dias} {x.dias === 1 ? 'día' : 'días'}, falta {x.maxFalta === 1 ? '1 guardia' : `hasta ${x.maxFalta} guardias`} por día</li>)}
                    </ul>
                  </div>
                )}
              </>
            )
            : `¿Pasar este horario a «${ESTADO_HORARIO_LABEL[confirmandoEstado] ?? confirmandoEstado}»?`}
          confirmLabel="Confirmar"
          onConfirm={() => handleCambiarEstado()}
          onCancel={() => setConfirmandoEstado(null)}
        />
      )}

      {confirmandoEliminar && (
        <ConfirmDialog
          title="Eliminar horario"
          message={confirmandoEliminar}
          confirmLabel="Eliminar"
          danger
          onConfirm={async () => {
            setConfirmandoEliminar(null);
            try {
              await deleteHorario(horario.id, horario.estado !== 'BORRADOR');
              navigate(volverA);
            } catch (err: any) {
              setError(err.response?.data?.message || 'No se pudo eliminar el horario.');
            }
          }}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}

      {verEjecutado && <EjecutadoModal horarioId={horario.id} onClose={() => setVerEjecutado(false)} />}

      {exportandoHorario && (
        <ExportarHorarioModal onExportar={handleExportar} onClose={() => setExportandoHorario(false)} />
      )}
      {importando && (
        <ImportarExcelModal
          horarioId={horario.id}
          onClose={() => setImportando(false)}
          onImportado={() => { setImportando(false); load(); }}
        />
      )}

      {patronPuestoId != null && puestoPatron && (
        <GeneradorPatronModal
          puestoId={patronPuestoId}
          puestoNombre={puestoPatron.nombre}
          horarioId={horario.id}
          fechaInicio={horario.fechaInicio.slice(0, 10)}
          fechaFin={horario.fechaFin.slice(0, 10)}
          guardiasDelPuesto={(filasPorPuesto.get(patronPuestoId) || []).map((f) => ({ cedula: f.cedula, nombreGuardia: f.nombreGuardia }))}
          codigosTurno={codigos}
          celdasExistentesCount={(filasPorPuesto.get(patronPuestoId) || []).reduce(
            (acc, f) => acc + fechas.filter((fe) => matriz[`${f.puestoId}|${f.cedula}|${fe}`]).length,
            0,
          )}
          onClose={() => setPatronPuestoId(null)}
          onGenerated={() => { setPatronPuestoId(null); load(); }}
        />
      )}
    </div>
  );
}

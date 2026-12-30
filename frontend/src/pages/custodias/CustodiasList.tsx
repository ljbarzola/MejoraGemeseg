import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { lugarViaje } from '../../utils/lugarViaje';
import { FileText, Eye, Trash2, Plus, Pencil, Undo2, Mail, Copy, Ban, RotateCcw } from 'lucide-react';
import { getCustodias, updateCustodiaEstado, descargarOrdenCustodia, reactivarCustodia } from '../../services/custodia.service';
import AnularViajeModal from '../../components/custodias/AnularViajeModal';
import EliminarViajeModal from '../../components/custodias/EliminarViajeModal';
import MarcasViaje from '../../components/custodias/MarcasViaje';
import CustodiaDetalleModal from '../../components/custodias/CustodiaDetalleModal';
import ChipEstadoViaje from '../../components/custodias/ChipEstadoViaje';
import { ETIQUETA_CLAVE_ESTADO_VIAJE, ORDEN_ESTADO_VIAJE, etiquetaEstadoViaje, useAhoraMinuto } from '../../utils/estadoViaje';
import CustodiaFormModal from '../../components/custodias/CustodiaFormModal';
import MarcarEstadoModal from '../../components/custodias/MarcarEstadoModal';
import CustodiaGuardadaModal from '../../components/custodias/CustodiaGuardadaModal';
import EnviarGuiaModal from '../../components/custodias/EnviarGuiaModal';
import PageHeader from '../../components/common/PageHeader';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { filtroDeFecha, filtroDeValores, VACIO, type FiltrosColumna } from '../../utils/columnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePermissions } from '../../hooks/usePermissions';
import { useConsolaCustodias } from '../../hooks/useConsolaCustodias';
import CustodiasComoFunciona from '../../components/custodias/CustodiasComoFunciona';
import '../../components/custodias/listas/listas.css';

const TYPE_COLORS: Record<string, string> = { HACIENDA: '#276749', PUERTO: '#2b6cb0', VIP: '#6b46c1' };
const TYPE_LABELS: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };

// Columnas que se pueden mostrar u ocultar; la guía va siempre primera y fija.
const COLUMNAS: { key: string; label: string }[] = [
  { key: 'estado', label: 'Estado' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'cliente', label: 'Cliente' },
  { key: 'guiaCliente', label: 'Guía del cliente' },
  { key: 'placa', label: 'Placa' },
  { key: 'personal', label: 'Personal' },
  { key: 'salida', label: 'Salida' },
  { key: 'llegada', label: 'Llegada' },
  { key: 'ruta', label: 'Ruta' },
  { key: 'observaciones', label: 'Observaciones' },
];
// «Guía del cliente» y «Placa» van ocultas de entrada (se activan en «Columnas»): con ellas la tabla medía 1171 px y a 1440 px se cortaban «Salió» y el «⋯» (2026-12-22).
const COLUMNAS_POR_DEFECTO = ['estado', 'tipo', 'cliente', 'personal', 'salida', 'llegada'];
// Los anchos de las columnas visibles de entrada (+ guía 95 y acciones 116) suman ~1000 px: caben a 1440 px (1090 de área útil) sin barra horizontal.
const ANCHO: Record<string, number> = {
  estado: 160, tipo: 152, cliente: 140, guiaCliente: 90, placa: 85, personal: 155, salida: 100, llegada: 105, ruta: 260, observaciones: 240,
};
const COLUMNAS_EXPORTAR = [
  { key: 'guia', label: 'Guía' },
  { key: 'estado', label: 'Estado' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'cliente', label: 'Cliente' },
  { key: 'guiaCliente', label: 'Guía del cliente' },
  { key: 'placa', label: 'Placa' },
  { key: 'chofer', label: 'Chofer' },
  { key: 'custodio1', label: 'Custodio 1' },
  { key: 'custodio2', label: 'Custodio 2' },
  { key: 'custodio3', label: 'Custodio 3' },
  { key: 'custodio4', label: 'Custodio 4' },
  { key: 'salida', label: 'Salida' },
  { key: 'llegada', label: 'Llegada' },
  { key: 'origen', label: 'Dirección de salida' },
  { key: 'destino', label: 'Dirección de llegada' },
  { key: 'observaciones', label: 'Observaciones' },
];

/** Un aviso pensado para la persona (error 400 del servidor, p. ej. «ya tiene pagos registrados») se muestra tal cual; el resto, un mensaje general. */
function avisoDe(err: any, general: string): string {
  const m = err?.response?.data?.message;
  return err?.response?.status === 400 && typeof m === 'string' ? m : general;
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function formatFechaHora(date?: string | null) {
  if (!date) return '—';
  const d = new Date(date);
  return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Fecha y hora completas en dos líneas (dd/mm/aaaa y hh:mm): así caben sin cortarse en una columna angosta. */
function FechaHora({ date }: { date?: string | null }) {
  if (!date) return <span style={{ color: '#a0aec0' }}>—</span>;
  const [dia, hora] = formatFechaHora(date).split(' ');
  return (
    <div style={{ fontSize: '0.8rem', lineHeight: 1.3, color: '#4a5568' }}>
      <div>{dia}</div>
      <div style={{ color: '#718096' }}>{hora}</div>
    </div>
  );
}

/** Los nombres del viaje con su rol, de más a menos importante: quien va a cargo primero. */
function personasDelViaje(c: any): { rol: string; nombre: string }[] {
  const todas = [
    { clave: 'custodio1', rol: 'Custodio 1', nombre: c.custodio1Name },
    { clave: 'custodio2', rol: 'Custodio 2', nombre: c.custodio2Name },
    { clave: 'custodio3', rol: 'Custodio 3', nombre: c.custodio3Name },
    { clave: 'custodio4', rol: 'Custodio 4', nombre: c.custodio4Name },
    { clave: 'chofer', rol: 'Chofer', nombre: c.choferName },
  ].filter((p) => typeof p.nombre === 'string' && p.nombre.trim());
  const aCargo = todas.find((p) => p.clave === c.custodioACargo) ?? todas[0];
  return [...(aCargo ? [aCargo] : []), ...todas.filter((p) => p !== aCargo)].map((p) => ({ rol: p.rol, nombre: p.nombre.trim() }));
}

const fechaSalida = (c: any): string => c.fechaHoraSalida || c.createdAt;
/** El número de guía o pedido del propio cliente (vive dentro de la guía digital del viaje). */
const guiaCliente = (c: any): string => (typeof c.guia?.numeroGuiaCliente === 'string' ? c.guia.numeroGuiaCliente : '');
const personalTexto = (c: any) =>
  [c.choferName, c.custodio1Name, c.custodio2Name, c.custodio3Name, c.custodio4Name, c.choferCedula, c.custodio1Cedula, c.custodio2Cedula, c.custodio3Cedula, c.custodio4Cedula].filter(Boolean).join(' ');

function valorExportar(c: any, key: string): string {
  switch (key) {
    case 'guia': return c.numeroGuia;
    case 'estado': return etiquetaEstadoViaje(c.estado, c.fechaHoraSalida).texto;
    case 'tipo': return TYPE_LABELS[c.tipoCustodia] || c.tipoCustodia;
    case 'cliente': return c.cliente || '';
    case 'guiaCliente': return guiaCliente(c);
    case 'placa': return c.placa || '';
    case 'chofer': return c.choferName || '';
    case 'custodio1': return c.custodio1Name || '';
    case 'custodio2': return c.custodio2Name || '';
    case 'custodio3': return c.custodio3Name || '';
    case 'custodio4': return c.custodio4Name || '';
    case 'salida': return formatFechaHora(fechaSalida(c));
    case 'llegada': return c.fechaHoraLlegada ? formatFechaHora(c.fechaHoraLlegada) : '';
    case 'origen': return lugarViaje(c.ciudadSalida, c.direccionSalida);
    case 'destino': return lugarViaje(c.ciudadLlegada, c.direccionLlegada) || 'Por definir';
    case 'observaciones': return c.observaciones || '';
    default: return '';
  }
}

/** Qué viene después de cada estado: es la acción visible de la fila (el resto va en «⋯»). */
const SIGUIENTE: Record<string, { estado: 'EN_CAMINO' | 'LLEGO'; texto: string; ayuda: string }> = {
  LISTO_PARA_CUSTODIAR: { estado: 'EN_CAMINO', texto: 'Marcar salida', ayuda: 'Marcar salida' }, // vale para «Programado» y «Listo para salir»
  EN_CAMINO: { estado: 'LLEGO', texto: 'Marcar llegada', ayuda: 'Marcar llegada' },
};

export default function CustodiasList() {
  const { canWrite, canView } = usePermissions();
  const puedeEscribir = canWrite('CUSTODIAS');
  // M-086: la consola (Ver + perfil «Consola») puede marcar la salida de un viaje, pero no editarlo.
  const esConsola = useConsolaCustodias(canView('CUSTODIAS') && !puedeEscribir);
  const [params, setParams] = useSearchParams();
  const [custodias, setCustodias] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detalle, setDetalle] = useState<any>(null);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<any>(null);
  // «Anular»: los viajes con movimiento no se eliminan, se anulan con motivo.
  const [anulando, setAnulando] = useState<any>(null);
  const [confirmandoReactivar, setConfirmandoReactivar] = useState<any>(null);
  const [formAbierto, setFormAbierto] = useState(false);
  const [creada, setCreada] = useState<any>(null);
  const [editando, setEditando] = useState<any>(null);
  // «Duplicar»: el viaje a copiar; abre «Nueva custodia» con sus datos.
  const [duplicando, setDuplicando] = useState<any>(null);
  const [enviando, setEnviando] = useState<any>(null);
  const [confirmandoVolver, setConfirmandoVolver] = useState<any>(null);
  // «Salió»/«Llegó» abren una ventana para elegir la hora real.
  const [marcando, setMarcando] = useState<{ custodia: any; estado: 'EN_CAMINO' | 'LLEGO' } | null>(null);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');

  const load = useCallback(() => {
    setLoading(true);
    // La API devuelve todos los viajes de la empresa; los filtros viven en la cabecera de cada columna.
    getCustodias()
      .then((d) => { setCustodias(d); setError(''); })
      .catch(() => setError('No se pudieron cargar los viajes. Inténtalo de nuevo.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  // Los enlaces viejos a «Nueva Custodia» (`/custodias/new`) llegan como `?nueva=1`: se abre la ventana.
  useEffect(() => {
    if (params.get('nueva') && puedeEscribir) {
      setFormAbierto(true);
      params.delete('nueva');
      setParams(params, { replace: true });
    }
  }, [params, setParams, puedeEscribir]);

  const columnPrefs = useColumnPreferences('custodias-viajes', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('custodias-viajes', ['guia', ...visibles, 'acciones']);

  // La etiqueta del estado depende de la hora: cada minuto se recalcula y el filtro de la columna se actualiza solo.
  const ahora = useAhoraMinuto();
  const custodiasVista = useMemo(
    () => custodias.map((c) => ({ ...c, estadoClave: etiquetaEstadoViaje(c.estado, c.fechaHoraSalida, ahora).clave })),
    [custodias, ahora],
  );

  const cf = useColumnFilters<any>(custodiasVista, [
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (c) => c.numeroGuia },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO_VIAJE, getValues: (c) => ({ valor: c.estadoClave, etiqueta: ETIQUETA_CLAVE_ESTADO_VIAJE[c.estadoClave as keyof typeof ETIQUETA_CLAVE_ESTADO_VIAJE] ?? c.estado }) },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: Object.keys(TYPE_LABELS), getValues: (c) => ({ valor: c.tipoCustodia, etiqueta: TYPE_LABELS[c.tipoCustodia] || c.tipoCustodia }) },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', vacio: 'Sin cliente', getValues: (c) => c.cliente },
    { key: 'guiaCliente', etiqueta: 'Guía del cliente', tipo: 'texto', getValue: guiaCliente },
    { key: 'placa', etiqueta: 'Placa', tipo: 'texto', getValue: (c) => c.placa },
    // Por nombre o por cédula: reemplaza a la antigua «Consulta por cédula».
    { key: 'personal', etiqueta: 'Personal (nombre o cédula)', tipo: 'texto', getValue: personalTexto },
    { key: 'salida', etiqueta: 'Salida', tipo: 'fecha', getValue: fechaSalida },
    { key: 'llegada', etiqueta: 'Llegada', tipo: 'fecha', getValue: (c) => c.fechaHoraLlegada },
    { key: 'ruta', etiqueta: 'Ruta', tipo: 'texto', getValue: (c) => `${lugarViaje(c.ciudadSalida, c.direccionSalida)} ${lugarViaje(c.ciudadLlegada, c.direccionLlegada) || 'Por definir'}` },
    { key: 'observaciones', etiqueta: 'Observaciones', tipo: 'texto', getValue: (c) => c.observaciones },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  // Enlaces desde «Clientes» (?cliente=) y desde el Resumen (?mes=, ?estado=, ?cliente=, ?personal=): quedan como filtros de columna.
  const { fijarVarios } = cf;
  useEffect(() => {
    const cliente = params.get('cliente');
    const mes = params.get('mes');
    const estado = params.get('estado');
    const personal = params.get('personal');
    if (!cliente && !mes && !estado && !personal) return;
    const filtros: FiltrosColumna = {};
    if (cliente) filtros.cliente = filtroDeValores([cliente === 'Sin cliente' ? VACIO : cliente]);
    if (personal) filtros.personal = { tipo: 'texto', texto: personal };
    if (mes && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) {
      const ultimo = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate();
      filtros.salida = filtroDeFecha({ atajo: 'personalizado', desde: `${mes}-01`, hasta: `${mes}-${ultimo}` });
      // El Resumen no cuenta los anulados: la lista del enlace tampoco.
      filtros.estado = filtroDeValores(['PROGRAMADO', 'LISTO', 'EN_CAMINO', 'LLEGO']);
    }
    if (estado) filtros.estado = filtroDeValores([estado]);
    fijarVarios(filtros);
    ['cliente', 'mes', 'estado', 'personal'].forEach((k) => params.delete(k));
    setParams(params, { replace: true });
  }, [params, setParams, fijarVarios]);

  // El aviso de una novedad llega como `?ver=GEM-0007`: abre el detalle de ese viaje.
  useEffect(() => {
    const ver = params.get('ver');
    if (!ver || loading) return;
    const viaje = custodias.find((c) => c.numeroGuia === ver);
    if (viaje) setDetalle(viaje);
    else setError(`No se encontró el viaje ${ver}. Puede que se haya eliminado.`);
    params.delete('ver');
    setParams(params, { replace: true });
  }, [params, setParams, custodias, loading]);

  // Los filtros de columna ya se aplicaron (cf.filas); aquí solo falta el buscador general.
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((c) =>
      sinTildes([c.numeroGuia, guiaCliente(c), c.cliente, c.placa, personalTexto(c)].filter(Boolean).join(' ')).includes(q),
    );
  }, [cf.filas, busqueda]);

  async function cambiarEstado(c: any, estado: string) {
    setError('');
    try {
      await updateCustodiaEstado(c.id, estado);
      load();
    } catch (err) {
      setError(avisoDe(err, 'No se pudo cambiar el estado del viaje. Inténtalo de nuevo.'));
    }
  }

  async function reactivar() {
    if (!confirmandoReactivar) return;
    const c = confirmandoReactivar;
    setConfirmandoReactivar(null);
    setError('');
    try {
      await reactivarCustodia(c.id);
      load();
    } catch (err) {
      console.error(err);
      setError(avisoDe(err, 'No se pudo reactivar el viaje. Inténtalo de nuevo.'));
    }
  }

  async function descargarCreada() {
    if (!creada) return;
    const c = creada;
    setCreada(null);
    setError('');
    try {
      await descargarOrdenCustodia(c.id, c.numeroGuia);
    } catch {
      setError('No se pudo generar el PDF. Inténtalo de nuevo desde «⋯ → Orden en PDF».');
    }
  }

  /** A qué estado vuelve un viaje anulado: el que tenía antes de anularlo (así lo dice el aviso antes de reactivar). */
  const destinoReactivar = (c: any): string => {
    if (c.anuladoEstadoPrevio === 'LLEGO') return '«Terminado», con su hora de llegada';
    if (c.anuladoEstadoPrevio === 'EN_CAMINO') return '«En camino» (el seguimiento se abre de nuevo desde ahora)';
    if (c.anuladoEstadoPrevio === 'LISTO_PARA_CUSTODIAR') return `«${etiquetaEstadoViaje('LISTO_PARA_CUSTODIAR', c.fechaHoraSalida, ahora).corto}»`;
    return 'el estado en que estaba antes de anularse (si no hay registro, el que muestren sus salidas y llegadas)';
  };

  const accionesDe = (c: any): RowAction[] => {
    const acciones: RowAction[] = [
      { label: 'Ver detalle', icon: <Eye size={14} />, onClick: () => setDetalle(c) },
      {
        label: 'Orden en PDF', icon: <FileText size={14} />,
        onClick: () => descargarOrdenCustodia(c.id, c.numeroGuia).catch(() => setError('No se pudo generar la orden en PDF. Inténtalo de nuevo.')),
      },
    ];
    if (puedeEscribir && c.estado === 'ANULADO') {
      // Un viaje anulado solo se consulta o se reactiva (vuelve al inicio).
      acciones.push({ label: 'Reactivar', icon: <RotateCcw size={14} />, hint: 'Vuelve al estado que tenía antes de anularse', onClick: () => setConfirmandoReactivar(c) });
    } else if (puedeEscribir) {
      acciones.push({ label: 'Enviar al cliente', icon: <Mail size={14} />, hint: 'La guía en PDF por correo', onClick: () => setEnviando(c) });
      // Facturado o pagado (`bloqueo`): se corrigen los datos sin dinero; deshacer, anular y eliminar quedan apagados.
      acciones.push({ label: 'Editar', icon: <Pencil size={14} />, hint: c.bloqueo ? 'Solo datos que no mueven dinero' : undefined, onClick: () => setEditando(c) });
      acciones.push({ label: 'Duplicar', icon: <Copy size={14} />, hint: 'Nuevo viaje con los mismos datos', onClick: () => setDuplicando(c) });
      // Un viaje solo avanza al paso siguiente (botón de la fila) o vuelve al inicio.
      if (c.estado !== 'LISTO_PARA_CUSTODIAR') {
        acciones.push({
          label: `Volver a «${etiquetaEstadoViaje('LISTO_PARA_CUSTODIAR', c.fechaHoraSalida, ahora).corto}»`, icon: <Undo2 size={14} />,
          hint: 'Se borra lo que se registró de la salida y la llegada', disabled: !!c.bloqueo,
          // Un viaje que llegó ya cuenta como pago en Contabilidad: se pide confirmar antes de sacarlo de ahí.
          onClick: () => (c.estado === 'LLEGO' ? setConfirmandoVolver(c) : cambiarEstado(c, 'LISTO_PARA_CUSTODIAR')),
        });
      }
      // Eliminar vale para cualquier viaje (si ya tuvo movimiento pide escribir la guía); «Anular» deja constancia con un motivo.
      acciones.push({ label: 'Eliminar', icon: <Trash2 size={14} />, danger: true, hint: 'Se borra del todo', disabled: !!c.bloqueo, onClick: () => setConfirmandoEliminar(c) });
      acciones.push({ label: 'Anular', icon: <Ban size={14} />, separadorAntes: true, disabled: !!c.bloqueo, hint: 'Queda en la lista como «Anulado», con motivo', onClick: () => setAnulando(c) });
    }
    if (puedeEscribir && c.estado === 'ANULADO') {
      acciones.push({ label: 'Eliminar', icon: <Trash2 size={14} />, danger: true, hint: 'Se borra del todo', onClick: () => setConfirmandoEliminar(c) });
    }
    return acciones;
  };

  const celda = (k: string, c: any) => {
    switch (k) {
      // Una sola etiqueta calculada: «Programado · sale HH:MM» mientras la salida es futura; «Listo para salir» desde la hora.
      case 'estado': return <><ChipEstadoViaje estado={c.estado} fechaHoraSalida={c.fechaHoraSalida} ahora={ahora} /><MarcasViaje viaje={c} /></>;
      case 'tipo':
        return (
          <span className="status-badge" style={{ backgroundColor: `${TYPE_COLORS[c.tipoCustodia]}20`, color: TYPE_COLORS[c.tipoCustodia] }}>
            {TYPE_LABELS[c.tipoCustodia] || c.tipoCustodia}
          </span>
        );
      case 'cliente': return <span className="cus-2l" title={c.cliente || undefined}>{c.cliente || '—'}</span>;
      case 'guiaCliente': return <span className="truncate" style={{ fontFamily: 'monospace' }}>{guiaCliente(c) || '—'}</span>;
      case 'placa': return <span style={{ fontFamily: 'monospace' }}>{c.placa || '—'}</span>;
      case 'personal': {
        // Solo quien va a cargo; el resto del equipo, en el «+N» (con su detalle al pasar el cursor) y en el detalle del viaje.
        const personas = personasDelViaje(c);
        if (personas.length === 0) return <span style={{ color: '#a0aec0' }}>—</span>;
        const resto = personas.slice(1);
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', minWidth: 0 }}>
            <span className="cus-2l" title={`${personas[0].nombre} (${personas[0].rol})`}>{personas[0].nombre}</span>
            {resto.length > 0 && (
              <span
                className="status-badge"
                style={{ background: '#edf2f7', color: '#4a5568', fontSize: '0.68rem', padding: '1px 7px', flex: '0 0 auto' }}
                title={personas.map((p) => `${p.rol}: ${p.nombre}`).join('\n')}
              >
                +{resto.length}
              </span>
            )}
          </div>
        );
      }
      case 'salida': return <FechaHora date={fechaSalida(c)} />;
      case 'llegada': return <FechaHora date={c.fechaHoraLlegada} />;
      case 'ruta': return <span style={{ fontSize: '0.8rem' }}>{lugarViaje(c.ciudadSalida, c.direccionSalida) || '—'} ➔ {lugarViaje(c.ciudadLlegada, c.direccionLlegada) || 'Por definir'}</span>;
      case 'observaciones': return <span className="truncate" style={{ fontSize: '0.8rem' }}>{c.observaciones || '—'}</span>;
      default: return null;
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Custodias"
        title="Viajes"
        description="Todos los viajes de custodia. Cada uno está «Programado» hasta su hora de salida, pasa a «Listo para salir», luego a «En camino» y a «Llegó»; solo los que llegaron se pagan en Contabilidad."
        actions={(
          <>
            <CustodiasComoFunciona pantalla="viajes" />
            {puedeEscribir && <button className="auth-btn" onClick={() => setFormAbierto(true)}><Plus size={16} /> Nueva custodia</button>}
          </>
        )}
      />

      <ErrorBanner mensaje={error} />

      <div className="filter-bar cus-barra" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar guía, cliente, placa o persona..." title="Busca por número de guía, guía del cliente, cliente, placa o persona (nombre o cédula)"
            style={{ flex: '1 1 200px', minWidth: 160, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem', boxSizing: 'border-box' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Guía"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton
            titulo="Viajes de custodia"
            etiqueta="Exportar"
            columns={COLUMNAS_EXPORTAR}
            defaultKeys={['guia', ...visibles.filter((k) => k !== 'personal' && k !== 'ruta'), 'chofer', 'custodio1', 'custodio2', 'custodio3', 'custodio4']}
            rows={filas}
            getValue={valorExportar}
          />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && custodias.length === 0 ? (
          <div className="loading-state">Cargando viajes...</div>
        ) : custodias.length === 0 ? (
          <div className="empty-state">
            <div>Todavía no hay viajes registrados.{puedeEscribir ? ' Registra el primero con «Nueva custodia».' : ''}</div>
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table cus-lista viajes-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 95 }}>Guía<ColumnFilter cf={cf} col="guia" orden={cf.ordenDe('guia')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>
                      {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones col-acciones--dos" style={{ width: 170 }}><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay viajes que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filas.map((c) => {
                  const siguiente = SIGUIENTE[c.estado];
                  return (
                    <tr key={c.id} className={`viajes-fila${c.estado === 'ANULADO' ? ' cus-fila-anulada' : ''}`}>
                      <td data-col="guia">
                        <a href="#detalle" className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600 }}
                          onClick={(e) => { e.preventDefault(); setDetalle(c); }}>
                          {c.numeroGuia}
                        </a>
                      </td>
                      {visibles.map((k) => <td key={k} data-col={k} data-etiqueta={COLUMNAS.find((col) => col.key === k)?.label}>{celda(k, c)}</td>)}
                      <td className="col-acciones col-acciones--dos" data-col="acciones" style={{ width: 170 }}>
                        <div className="acciones-iconos" style={{ justifyContent: 'flex-end' }}>
                          {/* El siguiente paso, con una sola palabra («Salió» / «Llegó») para que se entienda sin ensanchar la columna. */}
                          {(puedeEscribir || (esConsola && siguiente?.estado === 'EN_CAMINO')) && siguiente && (
                            <button
                              type="button" className="btn-secondary"
                              title={siguiente.ayuda} aria-label={siguiente.ayuda}
                              onClick={() => setMarcando({ custodia: c, estado: siguiente.estado })}
                              style={{ padding: '4px 10px', fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}
                            >
                              {siguiente.texto}
                            </button>
                          )}
                          <RowActionsMenu actions={accionesDe(c)} nota={c.bloqueo ?? undefined} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <CustodiaDetalleModal custodia={detalle} onClose={() => setDetalle(null)} puedeEnviar={puedeEscribir} />

      {enviando && <EnviarGuiaModal custodia={enviando} onClose={() => setEnviando(null)} />}

      {(formAbierto || editando || duplicando) && (
        <CustodiaFormModal
          custodia={editando ?? undefined}
          copiaDe={duplicando ?? undefined}
          onClose={() => { setFormAbierto(false); setEditando(null); setDuplicando(null); }}
          onGuardada={(c, esNueva) => {
            setFormAbierto(false);
            setEditando(null);
            setDuplicando(null);
            if (esNueva) setCreada(c); // solo un viaje nuevo ofrece descargar su orden
            load();
          }}
        />
      )}

      {marcando && (
        <MarcarEstadoModal
          custodia={marcando.custodia}
          estado={marcando.estado}
          onClose={() => setMarcando(null)}
          onHecho={() => { setMarcando(null); load(); }}
        />
      )}

      {confirmandoVolver && (
        <ConfirmDialog
          title="Volver al estado de salida"
          message={`El viaje ${confirmandoVolver.numeroGuia} ya llegó. Si vuelve a «${etiquetaEstadoViaje('LISTO_PARA_CUSTODIAR', confirmandoVolver.fechaHoraSalida, ahora).corto}» dejará de contarse como pago en Contabilidad hasta que vuelva a llegar. ¿Continuar?`}
          confirmLabel="Sí, volver"
          onConfirm={() => { const c = confirmandoVolver; setConfirmandoVolver(null); cambiarEstado(c, 'LISTO_PARA_CUSTODIAR'); }}
          onCancel={() => setConfirmandoVolver(null)}
        />
      )}

      {creada && (
        <CustodiaGuardadaModal numeroGuia={creada.numeroGuia} onDescargar={descargarCreada} onCerrar={() => setCreada(null)} />
      )}

      {anulando && (
        <AnularViajeModal viaje={anulando} onClose={() => setAnulando(null)} onAnulado={() => { setAnulando(null); load(); }} />
      )}

      {confirmandoReactivar && (
        <ConfirmDialog
          title="Reactivar viaje"
          message={`El viaje ${confirmandoReactivar.numeroGuia} volverá a ${destinoReactivar(confirmandoReactivar)}. Conserva sus horas de salida y de llegada; solo se borra el motivo de la anulación. ¿Continuar?`}
          confirmLabel="Reactivar"
          onConfirm={() => { void reactivar(); }}
          onCancel={() => setConfirmandoReactivar(null)}
        />
      )}

      {confirmandoEliminar && (
        <EliminarViajeModal viaje={confirmandoEliminar} onClose={() => setConfirmandoEliminar(null)} onEliminado={() => { setConfirmandoEliminar(null); load(); }} />
      )}
    </div>
  );
}

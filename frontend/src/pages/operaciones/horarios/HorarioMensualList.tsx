import SelectorPropio from '../../../components/common/SelectorPropio';
import { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import {
  getHorarios,
  getHorariosByContrato,
  createHorario,
  deleteHorario,
  getContrato,
  getContratos,
} from '../../../services/contratacion-publica.service';
import { textoAprobadoPor } from '../../../components/operaciones/horarioAprobacion';
import { ESTADO_HORARIO_LABEL, TIPO_ENTIDAD_LABEL, type CPHorarioMensual, type CPContrato } from '../../../types/contratacion-publica';
import { fechaCorta } from '../../../utils/bitacoras';
import { usePerm } from '../../../contexts/PermissionsContext';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import MovidoAConfiguracion from '../../../components/common/MovidoAConfiguracion';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { proponerCiclo } from '../../../utils/cicloMensual';
import { mensajeEliminarHorario } from '../../../utils/horarioEliminar';
import DateInput from '../../../components/common/DateInput';
import EnlaceEntidad from '../../../components/contratacion-publica/EnlaceEntidad';

const formatFechaCorta = (fechaIso: string): string => fechaCorta(fechaIso);

const ESTADO_COLOR: Record<string, { bg: string; fg: string }> = {
  BORRADOR: { bg: '#fefcbf', fg: '#975a16' },
  ENVIADO: { bg: '#bee3f8', fg: '#2b6cb0' },
  APROBADO: { bg: '#c6f6d5', fg: '#276749' },
  RECHAZADO: { bg: '#fed7d7', fg: '#c53030' },
};

/** Los títulos largos pasan a dos líneas en lugar de cortarse (se pidió en la revisión de 2026-12-22). */
const TH_ENVUELTO = { whiteSpace: 'normal', overflow: 'visible', textOverflow: 'clip', lineHeight: 1.25, minWidth: 112 } as const;

/**
 * «Horarios» del menú: los horarios de TODOS los contratos en una tabla. Con `?contratoId=` (desde la
 * pestaña Horarios de un contrato) muestra solo los de ese contrato y el nuevo horario ya sabe de cuál es.
 */
export default function HorarioMensualList() {
  const navigate = useNavigate();
  const location = useLocation();
  // Al abrir un horario se le avisa de dónde venimos (esta lista, con su filtro) para que «Volver» regrese aquí.
  const origen = { state: { volverA: `${location.pathname}${location.search}` } };
  const { canWrite } = usePerm();
  const canEdit = canWrite('OPERACIONES');
  const [searchParams] = useSearchParams();
  const contratoId = Number(searchParams.get('contratoId')) || 0;
  // Columnas a gusto de cada persona (el periodo va siempre).
  const columnasElegibles = [
    ...(!contratoId ? [{ key: 'contrato', label: 'Contrato' }, { key: 'entidad', label: 'Entidad' }, { key: 'tipo', label: 'Tipo' }] : []),
    { key: 'estado', label: 'Estado' },
  ];
  const prefs = useColumnPreferences('op-horarios-v1', ['contrato', 'entidad', 'tipo', 'estado']);
  const clavesVisibles = prefs.visible.filter((k) => columnasElegibles.some((c) => c.key === k));
  const tablaRef = useResizableColumns('op-horarios-v1', ['periodo', ...clavesVisibles, 'acciones']);

  const [contrato, setContrato] = useState<CPContrato | null>(null);
  const [contratos, setContratos] = useState<CPContrato[]>([]);
  const [horarios, setHorarios] = useState<CPHorarioMensual[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // «?nuevo=1» (desde Puestos de un contrato) abre el formulario de nuevo horario de una vez.
  const [showForm, setShowForm] = useState(searchParams.get('nuevo') === '1');
  const [contratoElegido, setContratoElegido] = useState('');
  const [fechaInicio, setFechaInicio] = useState('');
  const [fechaFin, setFechaFin] = useState('');
  const [saving, setSaving] = useState(false);
  // Para proponer las fechas del ciclo una sola vez por contrato elegido (sin pisar lo que la persona escriba).
  const propuestoPara = useRef<number | null>(null);

  const [confirmandoEliminar, setConfirmandoEliminar] = useState<{ h: CPHorarioMensual; mensaje: React.ReactNode } | null>(null);

  const load = () => {
    setLoading(true);
    setError('');
    const pedidos = contratoId
      ? Promise.all([getContrato(contratoId), getHorariosByContrato(contratoId)]).then(([c, h]) => { setContrato(c); setHorarios(h); })
      : Promise.all([getHorarios(), getContratos()]).then(([h, cs]) => { setContrato(null); setHorarios(h); setContratos(cs); });
    pedidos
      .catch((err) => setError(err.response?.data?.message || 'No se pudieron cargar los horarios.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, [contratoId]);
  // Un aviso de fechas de un intento anterior no debe quedarse pegado al corregir los datos o al cerrar el formulario.
  useEffect(() => { setError(''); }, [fechaInicio, fechaFin, contratoElegido, showForm]);

  // Filtros en la cabecera de cada columna. «Periodo» es un tramo: sale el horario que cubre algún día del rango.
  const porTipo = useFiltroEntidad();
  const cf = useColumnFilters<CPHorarioMensual>(horarios.filter((h) => porTipo.coincide({ tipo: h.contrato?.entidad?.tipo ?? 'PUBLICA' })), [
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'valores', getValues: (h) => ({ valor: String(h.contratoId), etiqueta: h.contrato?.numero ?? `#${h.contratoId}` }) },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (h) => ({ valor: String(h.contrato?.entidad?.id ?? 0), etiqueta: h.contrato?.entidad?.nombre ?? '—' }) },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], getValues: (h) => { const t = h.contrato?.entidad?.tipo ?? 'PUBLICA'; return { valor: t, etiqueta: TIPO_ENTIDAD_LABEL[t] }; } },
    { key: 'periodo', etiqueta: 'Periodo', tipo: 'fecha', getValue: (h) => h.fechaInicio, getFin: (h) => h.fechaFin },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['BORRADOR', 'ENVIADO', 'APROBADO', 'RECHAZADO'], getValues: (h) => ({ valor: h.estado, etiqueta: ESTADO_HORARIO_LABEL[h.estado] ?? h.estado }) },
  ]);

  // Al abrir «Nuevo horario» (o cambiar el contrato) se proponen las fechas del siguiente ciclo del contrato.
  useEffect(() => {
    if (!showForm) {
      propuestoPara.current = null;
      return;
    }
    const destino = contratoId || Number(contratoElegido);
    const c = contratoId ? contrato : contratos.find((x) => x.id === destino);
    if (!c || propuestoPara.current === c.id) return;
    propuestoPara.current = c.id;
    const fines = horarios.filter((h) => h.contratoId === c.id).map((h) => h.fechaFin.slice(0, 10)).sort();
    const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
    const p = proponerCiclo(c.diaCorte, fines[fines.length - 1] ?? null, hoy);
    setFechaInicio(p.desde);
    setFechaFin(p.hasta);
  }, [showForm, contratoElegido, contrato, contratos, horarios, contratoId]);

  const handleCrear = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const destino = contratoId || Number(contratoElegido);
    if (!destino) {
      setError('Elige el contrato del horario.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const creado = await createHorario({ contratoId: destino, fechaInicio, fechaFin });
      navigate(`/operaciones/horarios/${creado.id}`, origen);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo crear el horario mensual.');
    } finally {
      setSaving(false);
    }
  };

  const confirmarEliminar = async () => {
    const h = confirmandoEliminar?.h;
    setConfirmandoEliminar(null);
    if (!h) return;
    try {
      await deleteHorario(h.id, h.estado !== 'BORRADOR');
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo eliminar el horario.');
    }
  };

  const columnas = clavesVisibles.length + 2;

  return (
    <div className="page-container">
      {contratoId > 0 && (
        <button className="cacao-back-btn" onClick={() => navigate(`/operaciones/contratos/${contratoId}`)} style={{ alignSelf: 'flex-start', marginBottom: 10 }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver al contrato
        </button>
      )}
      <OperacionesPageHeader
        pantalla="horarios"
        title={contrato ? `Horarios · Contrato ${contrato.numero}` : 'Horarios'}
        description="Quién cubre cada puesto, día por día, para un rango de fechas. Se arma en borrador, se envía y se aprueba; al enviarlo se valida que cada puesto tenga los guardias mínimos."
        actions={
          canEdit && (
            <button className="auth-btn" onClick={() => setShowForm((v) => !v)}>
              <Plus size={16} /> Nuevo Horario
            </button>
          )
        }
      />
      <MovidoAConfiguracion to="/operaciones/configuracion?pestana=codigos" enlace="Abrir Códigos de turno">
        Los códigos de turno (D, N, L…) se crean y editan en Configuración.
      </MovidoAConfiguracion>

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      {showForm && (
        <form onSubmit={handleCrear} className="admin-section" style={{ display: 'flex', gap: '14px', alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: '18px' }}>
          {!contratoId && (
            <div className="form-group" style={{ margin: 0, minWidth: 260 }}>
              <label>Contrato</label>
              <SelectorPropio
                value={contratoElegido}
                onChange={setContratoElegido}
                placeholder="Elige un contrato…"
                options={contratos.filter((c) => c.estado !== 'FINALIZADO' || (c._count?.puestos ?? 0) > 0).map((c) => ({ value: String(c.id), label: c.numero, detalle: c.entidad?.nombre }))}
              />
            </div>
          )}
          <div className="form-group" style={{ margin: 0 }}>
            <label>Fecha inicio</label>
            <DateInput required value={fechaInicio} onChange={setFechaInicio} />
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label>Fecha fin</label>
            <DateInput required min={fechaInicio || undefined} value={fechaFin} onChange={setFechaFin} />
          </div>
          <button type="submit" className="auth-btn" disabled={saving || !fechaInicio || !fechaFin || (!contratoId && !contratoElegido)}>{saving ? 'Creando...' : 'Crear Horario'}</button>
          <button type="button" className="btn-secondary" onClick={() => setShowForm(false)}>Cancelar</button>
        </form>
      )}

      {horarios.length > 0 && (
        <>
          <div className="filter-bar">
            <div className="filter-bar-fields"><FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} /></div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu
                columns={columnasElegibles}
                visible={clavesVisibles}
                pinned={prefs.pinned}
                maxPinned={prefs.maxPinned}
                fixedLabel="Periodo"
                onApply={async (keys, fijas) => { await prefs.set(keys, fijas); }}
              />
              <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
            </div>
          </div>
          <ChipsFiltros cf={cf} />
        </>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando horarios...</div>
        ) : horarios.length === 0 ? (
          <div className="empty-state">{contratoId ? 'No hay horarios creados para este contrato.' : 'Todavía no hay horarios. Pulsa «Nuevo Horario» y elige el contrato.'}</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={prefs.fijas}>
              <thead>
                <tr>
                  <th style={TH_ENVUELTO}>Periodo<ColumnFilter cf={cf} col="periodo" orden={cf.ordenDe('periodo')} /></th>
                  {clavesVisibles.map((k) => {
                    const c = columnasElegibles.find((x) => x.key === k)!;
                    return <th key={k} style={k === 'entidad' ? { ...TH_ENVUELTO, minWidth: 260, width: 260 } : TH_ENVUELTO}>{c.label}<ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>;
                  })}
                  <th className="col-acciones col-acciones--ancha" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={columnas} mensaje="No hay horarios que coincidan con los filtros." onLimpiar={cf.limpiar} />
                )}
                {cf.filas.map((h) => (
                  <tr key={h.id}>
                    <td style={{ fontWeight: 600 }}>{formatFechaCorta(h.fechaInicio)} – {formatFechaCorta(h.fechaFin)}</td>
                    {clavesVisibles.map((k) => {
                      if (k === 'contrato') return <td key={k} style={{ fontWeight: 600 }}>{h.contrato?.numero ?? `#${h.contratoId}`}</td>;
                      if (k === 'entidad') return <td key={k}><EnlaceEntidad entidadId={h.contrato?.entidadId} nombre={h.contrato?.entidad?.nombre} /></td>;
                      if (k === 'tipo') return <td key={k}>{TIPO_ENTIDAD_LABEL[h.contrato?.entidad?.tipo ?? 'PUBLICA']}</td>;
                      return (
                        <td key={k}>
                          <span className="status-badge" style={{ background: ESTADO_COLOR[h.estado]?.bg, color: ESTADO_COLOR[h.estado]?.fg }}>
                            {ESTADO_HORARIO_LABEL[h.estado] ?? h.estado}
                          </span>
                          {h.estado === 'APROBADO' && (
                            <div style={{ fontSize: '0.72rem', color: '#276749', marginTop: 3 }}>{textoAprobadoPor(h)}</div>
                          )}
                        </td>
                      );
                    })}
                    <td>
                      <div className="acciones-iconos" style={{ alignItems: 'center' }}>
                        <button type="button" className="btn-secondary" onClick={() => navigate(`/operaciones/horarios/${h.id}`, origen)}>Abrir</button>
                        {canEdit ? (
                          <button
                            type="button"
                            className="btn-secondary icon-btn"
                            style={{ color: '#c53030' }}
                            title="Eliminar horario"
                            aria-label="Eliminar horario"
                            onClick={async () => setConfirmandoEliminar({ h, mensaje: await mensajeEliminarHorario(h.id, h.estado) })}
                          >
                            <Trash2 size={16} />
                          </button>
                        ) : (
                          <span className="icon-btn" aria-hidden="true" />
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmandoEliminar && (
        <ConfirmDialog
          title={`Eliminar el horario del ${formatFechaCorta(confirmandoEliminar.h.fechaInicio)} al ${formatFechaCorta(confirmandoEliminar.h.fechaFin)}`}
          message={confirmandoEliminar.mensaje}
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </div>
  );
}

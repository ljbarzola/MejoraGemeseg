import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, FileSpreadsheet, Pencil, RotateCcw, UserMinus, Workflow } from 'lucide-react';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import BajaGuardiaModal, { type DatosBaja } from '../../../components/personal/padron/BajaGuardiaModal';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import DateInput from '../../../components/common/DateInput';
import ErrorBanner from '../../../components/common/ErrorBanner';
import FormModal from '../../../components/common/FormModal';
import RowActionsMenu, { type RowAction } from '../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { filtroDeValores, type FiltrosColumna } from '../../../utils/columnFilters';
import { mensajeError } from '../../../utils/entregasCp';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import {
  crearGuardiaListado,
  darDeBajaGuardiaListado,
  editarGuardiaListado,
  getGuardiasListado,
  importarGuardiasListado,
  reactivarGuardiaListado,
  sembrarGuardiasListado,
} from '../../../services/guardiasListado.service';
import {
  AREA_ETIQUETA,
  type AreaGuardia,
  type FilaImportarGuardia,
  type GuardiaListado,
  type GuardiaListadoForm,
  type ResultadoImportacionGuardias,
} from '../../../types/guardiasListado';

/** «AAAA-MM-DD» → «03/12/2026» sin pasar por zonas horarias (es un día, no un instante). */
const diaLegible = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

// `ancho` es el de la columna en table-layout fixed (la tabla es .resizable-table): lo justo para que el encabezado y su
// botón de filtro quepan sin cortarse; «Nombre» no lleva ancho y se queda con lo que sobra.
// «Ingreso» casi siempre está vacío: empieza oculta (se activa en «Columnas») y así «Nombre» se ve completo.
const COLUMNAS = [
  { key: 'cedula', label: 'Cédula', ancho: 118 },
  { key: 'cargo', label: 'Cargo', ancho: 140 },
  { key: 'telefono', label: 'Teléfono', ancho: 134 },
  { key: 'area', label: 'Trabaja en', ancho: 150 },
  { key: 'puestos', label: 'Puestos', ancho: 200 },
  { key: 'pin', label: 'PIN app', ancho: 112 },
  { key: 'ingreso', label: 'Ingreso', ancho: 122 },
  { key: 'estado', label: 'Estado', ancho: 215 },
];

/** «Salió el 08/12/2026 · Renuncia» (si falta el motivo o la fecha real, usa lo que haya). */
const textoSalida = (g: GuardiaListado) => {
  const fecha = g.fechaSalida ?? g.bajaEn;
  const motivo = g.motivoSalida ?? g.bajaMotivo;
  return [fecha ? `Salió el ${diaLegible(fecha)}` : '', motivo ?? ''].filter(Boolean).join(' · ');
};

const FORM_VACIO: GuardiaListadoForm = { nombre: '', cedula: '', telefono: '', correo: '', area: 'AMBOS', fechaIngreso: '', notas: '' };

const ACCION_IMPORT: Record<string, { texto: string; bg: string; fg: string }> = {
  CREAR: { texto: 'Se creará', bg: '#c6f6d5', fg: '#276749' },
  ACTUALIZAR: { texto: 'Se actualizará', bg: '#bfdbfe', fg: '#1d4ed8' },
  OMITIR: { texto: 'Se omitirá', bg: '#fed7d7', fg: '#9b2c2c' },
};

/**
 * Listado de personal de seguridad (guardias y supervisores) para Operaciones y Custodias. Desde 2026-12-09 es el MISMO padrón
 * que mantiene RRHH: el servidor ya filtra el área de seguridad, y la baja pide fecha real y motivo de la lista editable de RRHH.
 * No usa Drive ni muestra «sin carpeta». Se abre desde /operaciones/guardias y /custodias/guardias; el encabezado dice «Custodias» u «Operaciones» según la ruta.
 */
export default function ListadoGuardiasOperaciones() {
  const location = useLocation();
  const { showToast } = useToast();
  // Misma pantalla en dos módulos: escribe con el permiso del módulo desde donde se abre.
  const puedeEscribir = usePerm().canWrite(location.pathname.startsWith('/custodias') ? 'CUSTODIAS' : 'OPERACIONES');
  const [guardias, setGuardias] = useState<GuardiaListado[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [formulario, setFormulario] = useState<{ editando: GuardiaListado | null } | null>(null);
  const [dandoBaja, setDandoBaja] = useState<GuardiaListado | null>(null);
  const [importando, setImportando] = useState(false);
  const [confirmandoSembrar, setConfirmandoSembrar] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = () =>
    getGuardiasListado()
      .then((g) => { setGuardias(g); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar la lista de guardias.')));
  useEffect(() => { void cargar(); }, []);

  // Abre sin los guardias dados de baja (Estado = Activo), igual que el listado de RRHH.
  const [filtrosIniciales] = useState<FiltrosColumna>({ estado: filtroDeValores(['ACTIVO']) });
  const cf = useColumnFilters<GuardiaListado>(guardias ?? [], [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (g) => g.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (g) => g.cedula ?? '' },
    { key: 'cargo', etiqueta: 'Cargo', tipo: 'valores', vacio: 'Sin cargo', getValues: (g) => g.cargo },
    { key: 'telefono', etiqueta: 'Teléfono', tipo: 'texto', getValue: (g) => g.telefono ?? '' },
    { key: 'area', etiqueta: 'Trabaja en', tipo: 'valores', orden: ['PUESTOS', 'CUSTODIAS', 'AMBOS'], getValues: (g) => ({ valor: g.area, etiqueta: AREA_ETIQUETA[g.area] }) },
    { key: 'puestos', etiqueta: 'Puestos actuales', tipo: 'valores', vacio: 'Sin puesto', getValues: (g) => g.puestos },
    { key: 'pin', etiqueta: 'PIN app', tipo: 'valores', orden: ['SI', 'NO'], getValues: (g) => (g.tienePin ? { valor: 'SI', etiqueta: 'Tiene PIN' } : { valor: 'NO', etiqueta: 'Sin PIN' }) },
    { key: 'ingreso', etiqueta: 'Fecha de ingreso', tipo: 'fecha', soloDia: true, getValue: (g) => g.fechaIngreso },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVO', 'BAJA'],
      getValues: (g) => (g.activo ? { valor: 'ACTIVO', etiqueta: 'Activo' } : { valor: 'BAJA', etiqueta: 'De baja' }),
    },
  ], { inicial: filtrosIniciales });

  const q = search.trim().toLowerCase();
  const filtradas = cf.filas.filter((g) => !q || `${g.nombre} ${g.cedula ?? ''} ${g.telefono ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const { filas, thProps, ordenDe } = useSortableTable(
    filtradas,
    {
      nombre: (g) => g.nombre,
      cedula: (g) => g.cedula ?? '',
      cargo: (g) => g.cargo ?? '',
      telefono: (g) => g.telefono ?? '',
      area: (g) => AREA_ETIQUETA[g.area],
      puestos: (g) => g.puestos.join(', '),
      pin: (g) => (g.tienePin ? 1 : 0),
      ingreso: (g) => g.fechaIngreso ?? '',
      estado: (g) => (g.activo ? 0 : 1),
    },
    'nombre',
  );

  const columnPrefs = useColumnPreferences('guardias-listado-operaciones', COLUMNAS.map((c) => c.key).filter((k) => k !== 'ingreso'));
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('guardias-listado-operaciones', ['nombre', ...visibles, 'acciones']);

  /** Si falla, el error se relanza y el modal lo muestra dentro (con scrollIntoView). */
  const confirmarBaja = async (g: GuardiaListado, datos: DatosBaja) => {
    await darDeBajaGuardiaListado(g.id, datos);
    setDandoBaja(null);
    showToast(`${g.nombre} quedó de baja.`, 'success');
    await cargar();
  };

  const reactivar = async (g: GuardiaListado) => {
    try {
      await reactivarGuardiaListado(g.id);
      showToast(`${g.nombre} volvió a estar activo.`, 'success');
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo reactivar al guardia.'));
    }
  };

  const sembrar = async () => {
    setConfirmandoSembrar(false);
    setTrabajando(true);
    try {
      const r = await sembrarGuardiasListado();
      showToast(
        r.creados > 0
          ? `Se agregaron ${r.creados} ${r.creados === 1 ? 'guardia' : 'guardias'} desde puestos y viajes.${r.yaExistian ? ` ${r.yaExistian} ya estaban en la lista.` : ''}`
          : 'No había nadie nuevo: todos los de puestos y viajes ya están en la lista.',
        'success',
      );
      if (r.parecidos?.length) {
        showToast(`${r.parecidos.length} ya estaban en la lista sin cédula (${r.parecidos.slice(0, 3).join('; ')}${r.parecidos.length > 3 ? '…' : ''}). Ponles la cédula en esa fila en lugar de crearlas otra vez.`, 'info');
      }
      await cargar();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo traer a los guardias de puestos y viajes.'));
    } finally {
      setTrabajando(false);
    }
  };

  const accionesFila = (g: GuardiaListado): RowAction[] => {
    if (!puedeEscribir) return [];
    const a: RowAction[] = [{ label: 'Editar', icon: <Pencil size={16} />, onClick: () => setFormulario({ editando: g }) }];
    if (g.activo) a.push({ label: 'Dar de baja', icon: <UserMinus size={16} />, danger: true, onClick: () => setDandoBaja(g), hint: 'Deja de salir al elegir guardias y no podrá entrar a la app' });
    else a.push({ label: 'Reactivar', icon: <RotateCcw size={16} />, onClick: () => void reactivar(g) });
    return a;
  };

  const accionesSecundarias: RowAction[] = [
    { label: 'Importar Excel', icon: <FileSpreadsheet size={16} />, onClick: () => setImportando(true), hint: 'Carga o actualiza guardias desde un archivo' },
    { label: 'Traer de puestos y viajes', icon: <Workflow size={16} />, onClick: () => setConfirmandoSembrar(true), hint: 'Agrega a quienes ya figuran en puestos, horarios y viajes' },
  ];

  const total = guardias?.length ?? 0;
  const acciones: ReactNode = puedeEscribir ? (
    <>
      <RowActionsMenu actions={accionesSecundarias} label="Más acciones de guardias" boton={{ texto: 'Importar y traer', className: 'btn-secondary' }} />
      <button type="button" className="auth-btn" onClick={() => setFormulario({ editando: null })} disabled={trabajando}>Nuevo guardia</button>
    </>
  ) : undefined;

  return (
    <div className="page-container">
      <OperacionesPageHeader
        eyebrow={location.pathname.startsWith('/custodias') ? 'Custodias' : 'Operaciones'}
        title="Guardias"
        pantalla="guardias"
        description="Es el mismo listado de personal que mantiene RRHH; aquí se ve solo el personal de seguridad (guardias y supervisores). Es la lista que se usa para elegir guardias en puestos, viajes, bitácoras e inventario. Las altas y bajas quedan registradas con su fecha y motivo."
        actions={acciones}
      />

      <ErrorBanner mensaje={error} />

      <div className="admin-section">
        <div className="filter-bar" style={{ marginBottom: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="filter-bar-fields">
            <input
              type="text"
              placeholder="Buscar por nombre, cédula o teléfono..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: '1 1 200px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
            />
          </div>
          <div className="filter-bar-actions">
            <ColumnPickerMenu
              columns={COLUMNAS}
              visible={columnPrefs.visible}
              pinned={columnPrefs.pinned}
              maxPinned={columnPrefs.maxPinned}
              fixedLabel="Nombre"
              onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
            />
            <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          </div>
        </div>

        <ChipsFiltros cf={cf} />

        {!guardias ? (
          !error && <div className="loading-state">Cargando guardias...</div>
        ) : total === 0 ? (
          <div className="empty-state" data-testid="guardias-listado-vacio">
            <p style={{ margin: '0 0 12px' }}>Todavía no hay guardias en la lista.</p>
            {puedeEscribir && (
              <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="auth-btn" onClick={() => setConfirmandoSembrar(true)}>Traer de puestos y viajes</button>
                <button type="button" className="btn-secondary" onClick={() => setFormulario({ editando: null })}>Nuevo guardia</button>
                <button type="button" className="btn-secondary" onClick={() => setImportando(true)}>Importar Excel</button>
              </div>
            )}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas} data-testid="guardias-listado-tabla"
              // «Nombre» se queda con lo que sobra, pero nunca menos de 170px: en pantallas angostas la tabla se desplaza dentro de su marco.
              style={{ minWidth: 230 + 64 + visibles.reduce((t, k) => t + (COLUMNAS.find((c) => c.key === k)?.ancho ?? 0), 0) }}
            >
              <thead>
                <tr>
                  <th {...thProps('nombre')}>Nombre <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} {...thProps(k)} style={{ width: COLUMNAS.find((c) => c.key === k)!.ancho }}>{COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} /></th>
                  ))}
                  <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No se encontraron guardias con estos filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((g) => {
                  const acc = accionesFila(g);
                  return (
                    <tr key={g.id} style={{ opacity: g.activo ? 1 : 0.6 }}>
                      <td><span className="truncate" title={g.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{g.nombre}</span></td>
                      {visibles.map((k) => {
                        if (k === 'cargo') return <td key={k}>{g.cargo ? <span className="truncate" title={g.cargo}>{g.cargo}</span> : <span style={{ color: '#a0aec0' }}>Sin cargo</span>}</td>;
                        if (k === 'cedula') return <td key={k} style={{ fontFamily: 'monospace', fontWeight: 600 }}>{g.cedula || <span style={{ color: '#a0aec0', fontFamily: 'inherit', fontWeight: 400 }}>Sin cédula</span>}</td>;
                        if (k === 'telefono') return <td key={k}>{g.telefono || <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                        if (k === 'area') return <td key={k}>{AREA_ETIQUETA[g.area]}</td>;
                        if (k === 'puestos') return <td key={k}><span className="truncate" title={g.puestos.join(', ')}>{g.puestos.length === 0 ? <span style={{ color: '#a0aec0' }}>—</span> : g.puestos.length === 1 ? g.puestos[0] : `${g.puestos[0]} +${g.puestos.length - 1}`}</span></td>;
                        if (k === 'pin') return (
                          <td key={k}>
                            <span className="status-badge" style={g.tienePin ? { background: '#c6f6d5', color: '#276749' } : { background: '#edf2f7', color: '#718096' }}>{g.tienePin ? 'Sí' : 'No'}</span>
                          </td>
                        );
                        if (k === 'ingreso') return <td key={k}>{g.fechaIngreso ? diaLegible(g.fechaIngreso) : <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                        const salida = g.activo ? '' : textoSalida(g);
                        return (
                          <td key={k}>
                            <span className="status-badge" style={g.activo ? { background: '#c6f6d5', color: '#276749' } : { background: '#edf2f7', color: '#718096' }}>
                              {g.activo ? 'Activo' : 'De baja'}
                            </span>
                            {salida && <span className="truncate" title={salida} style={{ display: 'block', marginTop: 2, fontSize: '0.74rem', color: '#718096' }}>{salida}</span>}
                          </td>
                        );
                      })}
                      <td className="col-acciones">{acc.length > 0 && <RowActionsMenu actions={acc} label={`Acciones de ${g.nombre}`} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {formulario && (
        <GuardiaFormModal
          editando={formulario.editando}
          onClose={() => setFormulario(null)}
          onGuardado={(mensaje) => { setFormulario(null); showToast(mensaje, 'success'); void cargar(); }}
        />
      )}

      {importando && (
        <ImportarModal
          onClose={() => setImportando(false)}
          onImportado={(mensaje) => { setImportando(false); showToast(mensaje, 'success'); void cargar(); }}
        />
      )}

      {dandoBaja && (
        <BajaGuardiaModal
          nombre={dandoBaja.nombre}
          onClose={() => setDandoBaja(null)}
          onGuardar={(datos) => confirmarBaja(dandoBaja, datos)}
        />
      )}

      {confirmandoSembrar && (
        <ConfirmDialog
          title="Traer de puestos y viajes"
          message="Se agregará a la lista quien ya figura como guardia en los puestos, los horarios y los viajes de custodia y todavía no está. Nadie se repite (se compara por cédula o, sin cédula, por nombre) y lo que ya está en la lista no cambia."
          confirmLabel="Traer guardias"
          onConfirm={() => void sembrar()}
          onCancel={() => setConfirmandoSembrar(false)}
        />
      )}
    </div>
  );
}

// ───────────────────────────── Nuevo / editar ─────────────────────────────

function GuardiaFormModal({ editando, onClose, onGuardado }: { editando: GuardiaListado | null; onClose: () => void; onGuardado: (mensaje: string) => void }) {
  const [form, setForm] = useState<GuardiaListadoForm>(
    editando
      ? { nombre: editando.nombre, cedula: editando.cedula ?? '', telefono: editando.telefono ?? '', correo: editando.correo ?? '', area: editando.area, fechaIngreso: editando.fechaIngreso ?? '', notas: editando.notas ?? '' }
      : FORM_VACIO,
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof GuardiaListadoForm>(k: K, v: GuardiaListadoForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const cedulaCorta = !!form.cedula && form.cedula.length < 5;
  const correoInvalido = !!form.correo.trim() && !/^\S+@\S+\.\S+$/.test(form.correo.trim());
  const faltan = [
    ...(form.nombre.trim().length < 3 ? [{ id: 'guardia-nombre', etiqueta: 'Apellidos y nombres' }] : []),
    ...(cedulaCorta ? [{ id: 'guardia-cedula', etiqueta: 'Cédula', tipo: 'revisar' as const }] : []),
    ...(correoInvalido ? [{ id: 'guardia-correo', etiqueta: 'Correo', tipo: 'revisar' as const }] : []),
  ];

  const guardar = async () => {
    setGuardando(true);
    setError('');
    try {
      const datos = { ...form, nombre: form.nombre.trim(), correo: form.correo.trim(), telefono: form.telefono.trim() };
      if (editando) await editarGuardiaListado(editando.id, datos);
      else await crearGuardiaListado(datos);
      onGuardado(editando ? 'Cambios guardados.' : `${datos.nombre} se agregó a la lista.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar al guardia. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <FormModal
      title={editando ? 'Editar guardia' : 'Nuevo guardia'}
      descripcion="Solo el nombre es obligatorio. Esta persona queda en el mismo listado que mantiene RRHH; si no tienes la cédula a la mano, puedes ponerla después."
      onClose={onClose}
      onSubmit={() => void guardar()}
      submitLabel={editando ? 'Guardar cambios' : 'Agregar guardia'}
      saving={guardando}
      error={error}
      ancho={560}
      faltan={faltan}
      alineado
    >
      <div className="form-group">
        <label htmlFor="guardia-nombre">Apellidos y nombres *</label>
        <input id="guardia-nombre" value={form.nombre} maxLength={120} placeholder="Ej: Pérez Gómez Juan Carlos" onChange={(e) => set('nombre', e.target.value)} />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="guardia-cedula">Cédula o documento</label>
          <input
            id="guardia-cedula" value={form.cedula} maxLength={20} placeholder="Ej: 0912345678" className={cedulaCorta ? 'input-error' : undefined}
            onChange={(e) => set('cedula', e.target.value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase())}
          />
          {cedulaCorta && <span className="field-error" role="alert">Debe tener al menos 5 caracteres, o déjala vacía.</span>}
        </div>
        <div className="form-group">
          <label htmlFor="guardia-telefono">Teléfono</label>
          <input id="guardia-telefono" value={form.telefono} maxLength={30} placeholder="Ej: 0991234567" onChange={(e) => set('telefono', e.target.value)} />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="guardia-correo">Correo</label>
          <input id="guardia-correo" value={form.correo} maxLength={120} placeholder="Ej: juan@empresa.com" className={correoInvalido ? 'input-error' : undefined} onChange={(e) => set('correo', e.target.value)} />
          {correoInvalido && <span className="field-error" role="alert">El correo no parece válido.</span>}
        </div>
        <div className="form-group">
          <label htmlFor="guardia-area">Trabaja en</label>
          <select id="guardia-area" value={form.area} onChange={(e) => set('area', e.target.value as AreaGuardia)}>
            {(['PUESTOS', 'CUSTODIAS', 'AMBOS'] as AreaGuardia[]).map((a) => <option key={a} value={a}>{AREA_ETIQUETA[a]}</option>)}
          </select>
          <small style={{ color: '#718096' }}>Solo informativo: no limita dónde se le puede asignar.</small>
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="guardia-ingreso">Fecha de ingreso</label>
        <DateInput id="guardia-ingreso" value={form.fechaIngreso} onChange={(v) => set('fechaIngreso', v)} />
      </div>
      <div className="form-group">
        <label htmlFor="guardia-notas">Notas</label>
        <textarea id="guardia-notas" rows={2} value={form.notas} maxLength={500} onChange={(e) => set('notas', e.target.value)} />
      </div>
    </FormModal>
  );
}

// ───────────────────────────── Importar Excel ─────────────────────────────

const normalizar = (t: string) => t.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const ENCABEZADOS: Record<keyof FilaImportarGuardia, string[]> = {
  nombre: ['nombre', 'nombres', 'apellidos y nombres', 'guardia'],
  cedula: ['cedula', 'cedula o documento', 'documento', 'identificacion'],
  telefono: ['telefono', 'celular', 'movil'],
  correo: ['correo', 'email', 'correo electronico'],
  area: ['trabaja en', 'area'],
  fechaIngreso: ['fecha de ingreso', 'fecha ingreso', 'ingreso'],
};

/** Valor de una celda de Excel como texto simple (fechas → AAAA-MM-DD, enlaces y fórmulas → su texto). */
function textoDeCelda(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[] };
    if (o.richText) return o.richText.map((r) => r.text).join('').trim();
    if (o.text != null) return String(o.text).trim();
    if (o.result != null) return textoDeCelda(o.result);
    return '';
  }
  return String(v).trim();
}

async function descargarPlantilla() {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Guardias');
  ws.columns = [
    { header: 'Nombre', key: 'nombre', width: 36 },
    { header: 'Cédula', key: 'cedula', width: 16 },
    { header: 'Teléfono', key: 'telefono', width: 16 },
    { header: 'Correo', key: 'correo', width: 28 },
    { header: 'Trabaja en', key: 'area', width: 14 },
    { header: 'Fecha de ingreso', key: 'fecha', width: 18 },
  ];
  ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12375F' } };
  ws.getColumn('cedula').numFmt = '@';
  ws.getColumn('telefono').numFmt = '@';
  const ayuda = wb.addWorksheet('Cómo llenarla');
  ayuda.columns = [{ width: 110 }];
  [
    'Llena la hoja «Guardias», una fila por guardia (no borres la fila de encabezados).',
    'Nombre: apellidos y nombres. Es lo único obligatorio.',
    'Cédula: 10 dígitos (se revisa el dígito verificador) o un pasaporte. Si ya existe en la lista, esa fila ACTUALIZA al guardia; si está vacía, se reconoce por el nombre y no se duplica.',
    'Trabaja en: Puestos, Custodias o Ambos (si se deja vacío queda en Ambos).',
    'Fecha de ingreso: día/mes/año, por ejemplo 15/03/2026.',
    'Antes de guardar verás qué se creará, qué se actualizará y qué se omitirá.',
  ].forEach((t) => ayuda.addRow([t]));
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'plantilla-guardias.xlsx';
  a.click();
  URL.revokeObjectURL(url);
}

async function leerExcel(archivo: File): Promise<FilaImportarGuardia[]> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await archivo.arrayBuffer());
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error('vacio');
  const columnas: Partial<Record<keyof FilaImportarGuardia, number>> = {};
  hoja.getRow(1).eachCell((celda, n) => {
    const t = normalizar(textoDeCelda(celda.value));
    for (const [campo, nombres] of Object.entries(ENCABEZADOS)) {
      if (nombres.includes(t) && !columnas[campo as keyof FilaImportarGuardia]) columnas[campo as keyof FilaImportarGuardia] = n;
    }
  });
  if (!columnas.nombre) throw new Error('sin-nombre');
  const filas: FilaImportarGuardia[] = [];
  hoja.eachRow((row, i) => {
    if (i === 1) return;
    const g = (c?: number) => (c ? textoDeCelda(row.getCell(c).value) : '');
    filas.push({ nombre: g(columnas.nombre), cedula: g(columnas.cedula), telefono: g(columnas.telefono), correo: g(columnas.correo), area: g(columnas.area), fechaIngreso: g(columnas.fechaIngreso) });
  });
  return filas;
}

function ImportarModal({ onClose, onImportado }: { onClose: () => void; onImportado: (mensaje: string) => void }) {
  const [archivo, setArchivo] = useState('');
  const [filas, setFilas] = useState<FilaImportarGuardia[]>([]);
  const [vista, setVista] = useState<ResultadoImportacionGuardias | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const elegir = async (f: File | undefined) => {
    if (!f) return;
    setError('');
    setVista(null);
    setLeyendo(true);
    try {
      const leidas = await leerExcel(f);
      if (leidas.length === 0) throw new Error('vacio');
      setFilas(leidas);
      setVista(await importarGuardiasListado(leidas, true));
      setArchivo(f.name);
    } catch (err) {
      setArchivo('');
      const m = (err as Error)?.message;
      setError(
        m === 'sin-nombre' ? 'No encontré la columna «Nombre» en la primera fila. Descarga la plantilla y úsala como base.'
          : m === 'vacio' ? 'El archivo no tiene filas para importar.'
            : (err as { response?: unknown })?.response ? mensajeError(err, 'No se pudo revisar el archivo.')
              : 'No se pudo leer el archivo. Usa un Excel (.xlsx), por ejemplo el de la plantilla.',
      );
    } finally {
      setLeyendo(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const confirmar = async () => {
    setGuardando(true);
    setError('');
    try {
      const r = await importarGuardiasListado(filas, false);
      onImportado(`Importación lista: ${r.creados} nuevos, ${r.actualizados} actualizados y ${r.omitidos} omitidos.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo importar el archivo. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  const aplicables = (vista?.creados ?? 0) + (vista?.actualizados ?? 0);
  const resumen = useMemo(() => vista?.detalle ?? [], [vista]);

  return (
    <FormModal
      title="Importar guardias desde Excel"
      descripcion="Sube un archivo con una fila por guardia. Antes de guardar verás qué se creará, qué se actualizará y qué se omitirá."
      onClose={onClose}
      onSubmit={() => void confirmar()}
      submitLabel={aplicables > 0 ? `Importar ${aplicables} ${aplicables === 1 ? 'guardia' : 'guardias'}` : 'Importar'}
      saving={guardando}
      error={error}
      tamano="lg"
      faltan={!vista ? [{ id: 'importar-archivo', etiqueta: 'Archivo de Excel' }] : aplicables === 0 ? [{ id: 'importar-archivo', etiqueta: 'Al menos una fila válida', tipo: 'revisar' }] : []}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <input ref={inputRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => void elegir(e.target.files?.[0])} data-testid="guardias-importar-archivo" />
        <button id="importar-archivo" type="button" className="btn-secondary" disabled={leyendo || guardando} onClick={() => inputRef.current?.click()}>
          <FileSpreadsheet size={16} /> {leyendo ? 'Revisando…' : archivo ? 'Elegir otro archivo' : 'Elegir archivo (.xlsx)'}
        </button>
        <button type="button" className="btn-secondary" onClick={() => void descargarPlantilla()}><Download size={16} /> Descargar plantilla</button>
        {archivo && <span style={{ fontSize: '0.82rem', color: '#4a5568' }}>{archivo}</span>}
      </div>

      {vista && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            {(['CREAR', 'ACTUALIZAR', 'OMITIR'] as const).map((a) => {
              const n = a === 'CREAR' ? vista.creados : a === 'ACTUALIZAR' ? vista.actualizados : vista.omitidos;
              return <span key={a} className="status-badge" style={{ background: ACCION_IMPORT[a].bg, color: ACCION_IMPORT[a].fg }}>{n} {ACCION_IMPORT[a].texto.toLowerCase()}</span>;
            })}
          </div>
          <div className="tasks-table-wrapper" style={{ maxHeight: 280, overflowY: 'auto' }}>
            <table className="tasks-table" data-testid="guardias-importar-vista">
              <thead><tr><th style={{ width: 54 }}>Fila</th><th>Nombre</th><th style={{ width: 120 }}>Cédula</th><th style={{ width: 130 }}>Qué pasará</th><th>Motivo</th></tr></thead>
              <tbody>
                {resumen.map((d) => (
                  <tr key={d.fila}>
                    <td>{d.fila}</td>
                    <td><span className="truncate" title={d.nombre}>{d.nombre || '—'}</span></td>
                    <td style={{ fontFamily: 'monospace' }}>{d.cedula || '—'}</td>
                    <td><span className="status-badge" style={{ background: ACCION_IMPORT[d.accion].bg, color: ACCION_IMPORT[d.accion].fg }}>{ACCION_IMPORT[d.accion].texto}</span></td>
                    <td style={{ whiteSpace: 'normal', fontSize: '0.82rem', lineHeight: 1.3 }}>{d.motivo || ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </FormModal>
  );
}

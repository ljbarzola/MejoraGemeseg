import { useEffect, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useLocation } from 'react-router-dom';
import { Pencil, RotateCcw, UserMinus, Workflow } from 'lucide-react';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../../hooks/useTipoEntidad';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import PersonaFichaModal from '../../../components/personal/padron/PersonaFichaModal';
import AvisoDatosPendientes from '../../../components/datos-pendientes/AvisoDatosPendientes';
import NombreFichaEnlace from '../../../components/personal/padron/NombreFichaEnlace';
import BajaGuardiaModal, { type DatosBaja } from '../../../components/personal/padron/BajaGuardiaModal';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import '../../../components/custodias/listas/listas.css';
import ErrorBanner from '../../../components/common/ErrorBanner';
import RowActionsMenu, { type RowAction } from '../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { filtroDeValores, type FiltrosColumna } from '../../../utils/columnFilters';
import { mensajeError } from '../../../utils/entregasCp';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useToast } from '../../../contexts/ToastContext';
import CustodiasComoFunciona from '../../../components/custodias/CustodiasComoFunciona';
import {
  darDeBajaGuardiaListado,
  getGuardiasListado,
  reactivarGuardiaListado,
  sembrarGuardiasListado,
} from '../../../services/guardiasListado.service';
import type { GuardiaListado } from '../../../types/guardiasListado';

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
  { key: 'cargo', label: 'Cargo', ancho: 106 },
  { key: 'telefono', label: 'Teléfono', ancho: 130 },
  { key: 'custodio', label: 'Custodio', ancho: 140 },
  { key: 'puestos', label: 'Puesto actual', ancho: 176 },
  { key: 'pin', label: 'PIN app', ancho: 132 },
  { key: 'ingreso', label: 'Ingreso', ancho: 120 },
  { key: 'estado', label: 'Estado', ancho: 124 },
];

/** «PIN app»: vale el de la app del guardia o el de la app de Custodias (el de «Configuración › Custodios con PIN»). */
const tienePinAlguno = (g: GuardiaListado) => !!(g.tienePin || g.tienePinCustodia);
const textoPin = (g: GuardiaListado) => {
  const enCustodiasTexto = window.location.pathname.startsWith('/custodias');
  const apps = [g.tienePin ? 'app del guardia' : '', g.tienePinCustodia ? 'app de Custodias' : ''].filter(Boolean);
  return apps.length ? `Tiene PIN para la ${apps.join(' y la ')}` : enCustodiasTexto ? `Todavía no tiene PIN. Se le da en Configuración › Custodios con PIN; entra desde ${window.location.origin}/campo` : 'Todavía no tiene PIN';
};

/** «Salió el 08/12/2026 · Renuncia» (si falta el motivo o la fecha real, usa lo que haya). */
const textoSalida = (g: GuardiaListado) => {
  const fecha = g.fechaSalida ?? g.bajaEn;
  const motivo = g.motivoSalida ?? g.bajaMotivo;
  return [fecha ? `Salió el ${diaLegible(fecha)}` : '', motivo ?? ''].filter(Boolean).join(' · ');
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
  const enCustodias = location.pathname.startsWith('/custodias');
  const puedeEscribir = usePerm().canWrite(enCustodias ? 'CUSTODIAS' : 'OPERACIONES');
  const [guardias, setGuardias] = useState<GuardiaListado[] | null>(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  // `editando` = ficha de esa persona (clic en su nombre o «Editar»); null = «Nueva persona».
  const [formulario, setFormulario] = useState<{ editando: GuardiaListado | null } | null>(null);
  const [dandoBaja, setDandoBaja] = useState<GuardiaListado | null>(null);
  const [confirmandoSembrar, setConfirmandoSembrar] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const cargar = () =>
    getGuardiasListado()
      .then((g) => { setGuardias(g); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar la lista de guardias.')));
  useEffect(() => { void cargar(); }, []);

  // Abre sin los guardias dados de baja (Estado = Activo), igual que el listado de RRHH. En Custodias abre además con «Custodio = Sí»
  // (quien tiene marcada la casilla de su ficha): se quita como cualquier filtro (✕ del chip o «Limpiar filtros»). En Operaciones no hay filtro de custodio.
  const [filtrosIniciales] = useState<FiltrosColumna>({
    estado: filtroDeValores(['ACTIVO']),
    ...(enCustodias ? { custodio: filtroDeValores(['SI']) } : {}),
  });
  const [tipo, setTipo] = useTipoEntidad();
  const delTipo = tipo && !enCustodias ? (guardias ?? []).filter((g) => g.tiposPuesto?.includes(tipo)) : guardias ?? [];
  const cf = useColumnFilters<GuardiaListado>(delTipo, [
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (g) => g.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (g) => g.cedula ?? '' },
    { key: 'cargo', etiqueta: 'Cargo', tipo: 'valores', vacio: 'Sin cargo', getValues: (g) => g.cargo },
    { key: 'telefono', etiqueta: 'Teléfono', tipo: 'texto', getValue: (g) => g.telefono ?? '' },
    { key: 'custodio', etiqueta: 'Custodio', tipo: 'valores', orden: ['SI', 'NO'], etiquetasConocidas: { SI: 'Sí', NO: 'No' }, getValues: (g) => (g.esCustodio ? { valor: 'SI', etiqueta: 'Sí' } : { valor: 'NO', etiqueta: 'No' }) },
    { key: 'puestos', etiqueta: 'Puesto actual', tipo: 'valores', vacio: 'Sin puesto', getValues: (g) => g.puestos },
    { key: 'pin', etiqueta: 'PIN app', tipo: 'valores', orden: ['SI', 'NO'], getValues: (g) => (tienePinAlguno(g) ? { valor: 'SI', etiqueta: 'Tiene PIN' } : { valor: 'NO', etiqueta: 'Sin PIN' }) },
    { key: 'ingreso', etiqueta: 'Fecha de ingreso', tipo: 'fecha', soloDia: true, getValue: (g) => g.fechaIngreso },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVO', 'BAJA'], etiquetasConocidas: { ACTIVO: 'Activo', BAJA: 'De baja' },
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
      custodio: (g) => (g.esCustodio ? 1 : 0),
      puestos: (g) => g.puestos.join(', '),
      pin: (g) => (tienePinAlguno(g) ? 1 : 0),
      ingreso: (g) => g.fechaIngreso ?? '',
      estado: (g) => (g.activo ? 0 : 1),
    },
    'nombre',
  );

  const columnPrefs = useColumnPreferences('guardias-listado-operaciones-v2', COLUMNAS.map((c) => c.key).filter((k) => k !== 'ingreso'));
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('guardias-listado-operaciones-v2', ['nombre', ...visibles, 'acciones']);

  /** Si falla, el error se relanza y el modal lo muestra dentro (con scrollIntoView). */
  const confirmarBaja = async (g: GuardiaListado, datos: DatosBaja) => {
    await darDeBajaGuardiaListado(g.id, datos);
    setDandoBaja(null);
    // La baja abre el mismo trámite de salida (IESS, SUT…) que abre la de RRHH.
    showToast(`${g.nombre} quedó de baja. Se abrió su trámite de salida en RRHH.`, 'success');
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
    { label: 'Agregar personal de puestos y viajes', icon: <Workflow size={16} />, onClick: () => setConfirmandoSembrar(true), hint: 'Suma a quienes ya aparecen en puestos, horarios y viajes y todavía no están en la lista' },
  ];

  const total = guardias?.length ?? 0;
  // En Custodias la ayuda es la de Custodias (el encabezado de Operaciones abriría la de Operaciones).
  const ayudaCustodias = enCustodias ? <CustodiasComoFunciona pantalla="guardias" /> : null;
  const acciones: ReactNode = puedeEscribir ? (
    <>
      {ayudaCustodias}
      <RowActionsMenu actions={accionesSecundarias} label="Más acciones de guardias" boton={{ texto: 'Agregar personal de puestos y viajes', className: 'btn-secondary' }} />
      <button type="button" className="auth-btn" onClick={() => setFormulario({ editando: null })} disabled={trabajando}>Nueva persona</button>
    </>
  ) : ayudaCustodias;

  return (
    <div className="page-container">
      <OperacionesPageHeader
        eyebrow={location.pathname.startsWith('/custodias') ? 'Custodias' : 'Operaciones'}
        title="Guardias"
        pantalla={enCustodias ? undefined : 'guardias'}
        description="El personal de seguridad (guardias y supervisores): la misma lista que mantiene RRHH y de donde se elige a quién poner en puestos y viajes. Haz clic en un nombre para editar su ficha."
        actions={acciones}
      />

      {!enCustodias && <AvisoDatosPendientes area="OPERACIONES" />}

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
            {!enCustodias && <FiltroTipoEntidad value={tipo} onChange={setTipo} />}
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
                <button type="button" className="auth-btn" onClick={() => setConfirmandoSembrar(true)}>Agregar personal de puestos y viajes</button>
                <button type="button" className="btn-secondary" onClick={() => setFormulario({ editando: null })}>Nueva persona</button>
              </div>
            )}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas} data-testid="guardias-listado-tabla"
              // «Nombre» se queda con lo que sobra, pero nunca menos de 170px: en pantallas angostas la tabla se desplaza dentro de su marco.
              style={{ minWidth: 190 + 64 + visibles.reduce((t, k) => t + (COLUMNAS.find((c) => c.key === k)?.ancho ?? 0), 0) }}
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
                  <FilaSinResultados columnas={visibles.length + 2} mensaje={enCustodias && !(guardias ?? []).some((g) => g.esCustodio)
                    ? 'Todavía nadie está marcado como custodio. Marca «Es custodio» en la ficha de cada persona, o limpia los filtros para ver a todo el personal.'
                    : 'No se encontraron guardias con estos filtros.'} onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((g) => {
                  const acc = accionesFila(g);
                  return (
                    <tr key={g.id} style={{ opacity: g.activo ? 1 : 0.6 }}>
                      <td><span className="guardia-nombre" style={{ fontWeight: 700, color: 'var(--azul-oscuro)', display: 'block', minWidth: 0 }}><NombreFichaEnlace onClick={() => setFormulario({ editando: g })} title={`Abrir la ficha de ${g.nombre}`}>{g.nombre}</NombreFichaEnlace></span></td>
                      {visibles.map((k) => {
                        if (k === 'cargo') return <td key={k}>{g.cargo ? <span className="truncate" title={g.cargo}>{g.cargo}</span> : <span style={{ color: '#a0aec0' }}>Sin cargo</span>}</td>;
                        if (k === 'cedula') return g.cedula ? <td key={k} style={{ fontFamily: 'monospace', fontWeight: 600 }}>{g.cedula}</td> : <td key={k}><span style={{ color: '#a0aec0' }}>Sin cédula</span></td>;
                        if (k === 'telefono') return <td key={k}>{g.telefono || <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                        if (k === 'custodio') return (
                          <td key={k}>
                            <span className="status-badge" style={g.esCustodio ? { background: '#c6f6d5', color: '#276749' } : { background: '#edf2f7', color: '#718096' }}>{g.esCustodio ? 'Sí' : 'No'}</span>
                          </td>
                        );
                        if (k === 'puestos') return <td key={k}><span className="truncate" title={g.puestos.join(', ')}>{g.puestos.length === 0 ? <span style={{ color: '#a0aec0' }}>—</span> : g.puestos.length === 1 ? g.puestos[0] : `${g.puestos[0]} +${g.puestos.length - 1}`}</span></td>;
                        if (k === 'pin') return (
                          <td key={k}>
                            <span className="status-badge" title={textoPin(g)} style={tienePinAlguno(g) ? { background: '#c6f6d5', color: '#276749' } : { background: '#edf2f7', color: '#718096' }}>{tienePinAlguno(g) ? 'Tiene PIN' : 'Sin PIN'}</span>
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
        // El MISMO formulario y servicio de RRHH (ficha de la persona): alta y edición con los mismos campos y reglas.
        <PersonaFichaModal
          id={formulario.editando?.id}
          // «Nueva persona» desde Custodias abre con «Es custodio» marcado (se puede desmarcar); desde Operaciones, desmarcado.
          esCustodioInicial={enCustodias}
          onPuestosCambiados={() => void cargar()}
          onClose={() => setFormulario(null)}
          onGuardado={({ nombre, edicion }) => { setFormulario(null); showToast(edicion ? 'Cambios guardados.' : `${nombre} se agregó a la lista.`, 'success'); void cargar(); }}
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
          title="Agregar personal de puestos y viajes"
          message="Se agregará a la lista quien ya figura como guardia en los puestos, los horarios y los viajes de custodia y todavía no está. Nadie se repite (se compara por cédula o, sin cédula, por nombre) y lo que ya está en la lista no cambia."
          confirmLabel="Agregar personal"
          onConfirm={() => void sembrar()}
          onCancel={() => setConfirmandoSembrar(false)}
        />
      )}
    </div>
  );
}

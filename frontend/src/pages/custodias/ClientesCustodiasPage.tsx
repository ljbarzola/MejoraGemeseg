import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import { Eye, HelpCircle, KeyRound, Pencil, Plus, RotateCcw, Route, UserMinus } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import AccesoPortalModal from '../../components/custodias/clientes/AccesoPortalModal';
import AgregarClienteModal from '../../components/custodias/clientes/AgregarClienteModal';
import AyudaClientesModal from '../../components/custodias/clientes/AyudaClientesModal';
import ClienteFichaModal from '../../components/custodias/clientes/ClienteFichaModal';
import EditarContactoClienteModal from '../../components/custodias/clientes/EditarContactoClienteModal';
import { COLOR_ORIGEN, ETIQUETA_ORIGEN, formatoDia } from '../../components/custodias/clientes/origen';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePerm } from '../../contexts/PermissionsContext';
import { useToast } from '../../contexts/ToastContext';
import '../../components/custodias/listas/listas.css';
import {
  getClientesCustodias,
  quitarClienteCustodias,
  restaurarClienteCustodias,
  type ClienteCustodias,
  type OrigenClienteCustodias,
} from '../../services/custodiasClientes.service';
import '../../components/common/controlesPropios.css';
import '../../components/common/controlesPropios.css';

// Columnas que se pueden mostrar u ocultar; el cliente va siempre primero y fijo.
const COLUMNAS: { key: string; label: string }[] = [
  { key: 'ruc', label: 'RUC o cédula' },
  { key: 'contacto', label: 'Contacto' },
  { key: 'correo', label: 'Correo' },
  { key: 'direccion', label: 'Dirección' },
  { key: 'origen', label: 'Origen' },
  { key: 'viajes', label: 'Viajes' },
  { key: 'ultimo', label: 'Último viaje' },
];
// La dirección existe pero no se muestra de entrada: con todas las columnas la tabla no cabe en una pantalla de 1530 px
// sin barra lateral. Cada persona la activa con «Columnas».
const COLUMNAS_POR_DEFECTO = COLUMNAS.map((c) => c.key).filter((k) => k !== 'direccion');
// Con estos anchos (+ cliente 215 y acciones 64) la tabla suma ~1190 px: cabe en 1530 px de pantalla sin barra horizontal.
// «Contacto» lleva el nombre y, debajo, el teléfono (antes eran dos columnas y ambas salían cortadas).
const ANCHO: Record<string, number> = {
  ruc: 128, contacto: 150, correo: 150, direccion: 190, origen: 185, viajes: 92, ultimo: 140,
};
// Al exportar, el teléfono sí va en su propia columna.
const COLUMNAS_EXPORTAR = [
  { key: 'nombre', label: 'Cliente' },
  { key: 'ruc', label: 'RUC o cédula' },
  { key: 'contacto', label: 'Contacto' },
  { key: 'telefono', label: 'Teléfono' },
  { key: 'correo', label: 'Correo' },
  { key: 'direccion', label: 'Dirección' },
  { key: 'origen', label: 'Origen' },
  { key: 'viajes', label: 'Viajes' },
  { key: 'ultimo', label: 'Último viaje' },
];
const ORDEN_ORIGEN: OrigenClienteCustodias[] = ['MANUAL', 'VENTAS', 'VIAJE'];

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Mensaje corto para la persona: el servidor manda uno en español; si no, uno general. */
function avisoDe(err: unknown, general: string): string {
  const r = (err as { response?: { status?: number; data?: { message?: unknown } } })?.response;
  const m = r?.data?.message;
  return r?.status === 400 && typeof m === 'string' ? m : general;
}

const contactoTexto = (c: ClienteCustodias) =>
  c.contactos.map((x) => x.name).join(', ');

const valorExportar = (c: ClienteCustodias, key: string): string | number => {
  switch (key) {
    case 'nombre': return c.nombre;
    case 'ruc': return c.ruc ?? '';
    case 'contacto': return contactoTexto(c);
    case 'telefono': return c.telefonos.join(', ');
    case 'correo': return c.correos.join(', ');
    case 'direccion': return c.direccion ?? '';
    case 'origen': return ETIQUETA_ORIGEN[c.origen];
    case 'viajes': return c.viajes;
    case 'ultimo': return c.ultimoViaje ? formatoDia(c.ultimoViaje) : '';
    default: return '';
  }
};

/** Varios valores en una celda: el primero y «+N» con los demás en el título. */
function Varios({ valores }: { valores: string[] }) {
  if (valores.length === 0) return <span style={{ color: '#a0aec0' }}>—</span>;
  const resto = valores.length - 1;
  return (
    <span className="truncate" title={valores.join('\n')}>
      {valores[0]}{resto > 0 && <span style={{ color: '#718096' }}> +{resto}</span>}
    </span>
  );
}

/**
 * Custodias › Clientes: los clientes de custodias (los que agregas aquí, los que ya tienen viajes
 * de custodia y los que llegan de Ventas al ganar una custodia). No muestra el Directorio completo ni nada comercial.
 * Quitar a un cliente solo lo oculta de esta lista; se puede restaurar con «Mostrar quitados».
 */
export default function ClientesCustodiasPage() {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const { showToast } = useToast();
  const puedeEscribir = canWrite('CUSTODIAS');

  const [clientes, setClientes] = useState<ClienteCustodias[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [mostrarQuitados, setMostrarQuitados] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [viendo, setViendo] = useState<ClienteCustodias | null>(null);
  const [editando, setEditando] = useState<ClienteCustodias | null>(null);
  const [confirmandoQuitar, setConfirmandoQuitar] = useState<ClienteCustodias | null>(null);
  const [portalDe, setPortalDe] = useState<ClienteCustodias | null>(null);
  const [ayuda, setAyuda] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    getClientesCustodias()
      .then((d) => { setClientes(d); setError(''); })
      .catch(() => setError('No se pudo cargar la lista de clientes. Inténtalo de nuevo.'))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const columnPrefs = useColumnPreferences('custodias-clientes', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('custodias-clientes', ['nombre', ...visibles, 'acciones']);

  const quitados = useMemo(() => clientes.filter((c) => c.quitado).length, [clientes]);
  const lista = useMemo(() => (mostrarQuitados ? clientes : clientes.filter((c) => !c.quitado)), [clientes, mostrarQuitados]);

  // Los filtros viven en la cabecera de cada columna; el buscador general se suma después.
  const cf = useColumnFilters<ClienteCustodias>(lista, [
    { key: 'nombre', etiqueta: 'Cliente', tipo: 'texto', getValue: (c) => c.nombre },
    { key: 'ruc', etiqueta: 'RUC o cédula', tipo: 'texto', getValue: (c) => c.ruc },
    // Se filtra por nombre del contacto o por teléfono: los dos se ven en la misma columna.
    { key: 'contacto', etiqueta: 'Contacto (nombre o teléfono)', tipo: 'texto', getValue: (c) => `${contactoTexto(c)} ${c.telefonos.join(' ')}` },
    { key: 'correo', etiqueta: 'Correo', tipo: 'texto', getValue: (c) => c.correos.join(' ') },
    { key: 'direccion', etiqueta: 'Dirección', tipo: 'texto', getValue: (c) => c.direccion },
    {
      key: 'origen', etiqueta: 'Origen', tipo: 'valores', orden: ORDEN_ORIGEN,
      getValues: (c) => ({ valor: c.origen, etiqueta: ETIQUETA_ORIGEN[c.origen] }),
    },
    { key: 'viajes', etiqueta: 'Viajes', tipo: 'numero', getValue: (c) => c.viajes },
    { key: 'ultimo', etiqueta: 'Último viaje', tipo: 'fecha', getValue: (c) => c.ultimoViaje },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((c) =>
      sinTildes([c.nombre, c.ruc, contactoTexto(c), c.telefonos.join(' '), c.correos.join(' '), c.direccion].filter(Boolean).join(' ')).includes(q),
    );
  }, [cf.filas, busqueda]);

  async function confirmarQuitar() {
    const c = confirmandoQuitar;
    if (!c) return;
    setConfirmandoQuitar(null);
    setError('');
    try {
      await quitarClienteCustodias(c.id);
      showToast(`${c.nombre} salió de la lista de Custodias. Sigue en la lista de clientes de Ventas.`, 'success');
      load();
    } catch (err) {
      setError(avisoDe(err, 'No se pudo quitar al cliente de la lista. Inténtalo de nuevo.'));
    }
  }

  async function restaurar(c: ClienteCustodias) {
    setError('');
    try {
      await restaurarClienteCustodias(c.id);
      showToast(`${c.nombre} volvió a la lista.`, 'success');
      load();
    } catch (err) {
      setError(avisoDe(err, 'No se pudo restaurar al cliente. Inténtalo de nuevo.'));
    }
  }

  const accionesDe = (c: ClienteCustodias): RowAction[] => {
    const acciones: RowAction[] = [
      { label: 'Ver ficha', icon: <Eye size={14} />, onClick: () => setViendo(c) },
    ];
    if (c.viajes > 0) {
      acciones.push({
        label: 'Ver sus viajes', icon: <Route size={14} />,
        onClick: () => navigate(`/custodias/viajes?cliente=${encodeURIComponent(c.nombre)}`),
      });
    }
    // Ver la lista de accesos basta con poder ver Operaciones; dar, reenviar y desactivar los pide dentro la ventana.
    if (!c.quitado) {
      acciones.push({ label: 'Acceso al portal', icon: <KeyRound size={14} />, hint: 'Quién de este cliente puede ver sus viajes', onClick: () => setPortalDe(c) });
    }
    if (puedeEscribir) {
      acciones.push({ label: 'Editar contacto', icon: <Pencil size={14} />, onClick: () => setEditando(c) });
      acciones.push(c.quitado
        ? { label: 'Restaurar a la lista', icon: <RotateCcw size={14} />, onClick: () => restaurar(c) }
        : {
            label: 'Quitar de la lista', icon: <UserMinus size={14} />, danger: true,
            hint: 'Solo la oculta aquí; el cliente sigue en Ventas',
            onClick: () => setConfirmandoQuitar(c),
          });
    }
    return acciones;
  };

  const celda = (k: string, c: ClienteCustodias) => {
    switch (k) {
      case 'ruc': return c.ruc ? <span style={{ fontFamily: 'monospace' }}>{c.ruc}</span> : <span style={{ color: '#a0aec0' }}>—</span>;
      case 'contacto': {
        // Nombre del contacto principal arriba y el teléfono debajo.
        if (!c.contactoPrincipal && c.telefonos.length === 0) return <span style={{ color: '#a0aec0' }}>—</span>;
        return (
          <div style={{ lineHeight: 1.3, minWidth: 0 }}>
            {c.contactoPrincipal ? (
              <span className="cus-2l" title={[c.contactoPrincipal.nombre, c.contactoPrincipal.cargo].filter(Boolean).join(' · ')}>
                {c.contactoPrincipal.nombre}
                {c.contactos.length > 1 && <span style={{ color: '#718096' }}> +{c.contactos.length - 1}</span>}
              </span>
            ) : null}
            {c.telefonos.length > 0 && (
              <span className="truncate" style={{ fontSize: '0.8rem', color: '#718096' }} title={c.telefonos.join('\n')}>
                {c.telefonos[0]}{c.telefonos.length > 1 && ` +${c.telefonos.length - 1}`}
              </span>
            )}
          </div>
        );
      }
      case 'correo': return <Varios valores={c.correos} />;
      case 'direccion': return c.direccion ? <span className="truncate" title={c.direccion}>{c.direccion}</span> : <span style={{ color: '#a0aec0' }}>—</span>;
      case 'origen': {
        const color = COLOR_ORIGEN[c.origen];
        return <span className="status-badge" style={{ background: color.bg, color: color.fg }}>{ETIQUETA_ORIGEN[c.origen]}</span>;
      }
      case 'viajes': return c.viajes;
      case 'ultimo': return formatoDia(c.ultimoViaje);
      default: return null;
    }
  };

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Custodias"
        title="Clientes"
        description="Los clientes de custodias: los que agregas aquí, los que tienen viajes y los que llegan de Ventas al ganar una custodia."
        actions={(
          <>
            <button type="button" className="btn-secondary btn-icon-toolbar btn-como-funciona" onClick={() => setAyuda(true)} title="Cómo funciona" aria-label="Cómo funcionan los clientes de Custodias y su portal">
              <HelpCircle size={18} />
            </button>
            {puedeEscribir && <button type="button" className="auth-btn" onClick={() => setAgregando(true)}><Plus size={16} /> Agregar cliente</button>}
          </>
        )}
      />

      <ErrorBanner mensaje={error} />

      <div className="filter-bar cus-barra" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por cliente, RUC, contacto, teléfono o correo..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem', boxSizing: 'border-box' }}
          />
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#4a5568', whiteSpace: 'nowrap', cursor: 'pointer' }}>
            <input type="checkbox" className="chk-propio" checked={mostrarQuitados} onChange={(e) => setMostrarQuitados(e.target.checked)} />
            Mostrar quitados{quitados > 0 ? ` (${quitados})` : ''}
          </label>
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Cliente"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton
            titulo="Clientes de Custodias"
            columns={COLUMNAS_EXPORTAR}
            defaultKeys={['nombre', ...visibles.flatMap((k) => (k === 'contacto' ? ['contacto', 'telefono'] : [k]))]}
            rows={filas}
            getValue={valorExportar}
          />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && clientes.length === 0 ? (
          <div className="loading-state">Cargando clientes...</div>
        ) : lista.length === 0 ? (
          <div className="empty-state">
            <div>
              {clientes.length > 0
                ? 'Todos los clientes están quitados de la lista. Activa «Mostrar quitados» para verlos y restaurarlos.'
                : `Todavía no hay clientes en la lista.${puedeEscribir ? ' Agrega el primero con «Agregar cliente»; los que ganen una custodia en Ventas llegan solos.' : ' Los que ganen una custodia en Ventas llegan solos.'}`}
            </div>
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table cus-lista" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 190 }}>Cliente <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k], ...(k === 'ruc' ? { whiteSpace: 'normal', lineHeight: 1.2 } : null) }}>
                      {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay clientes que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filas.map((c) => (
                  <tr key={c.id} style={{ opacity: c.quitado ? 0.6 : 1 }}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <a
                          href="#ficha" className="enlace-tabla cus-2l" style={{ fontWeight: 700 }} title={c.nombre}
                          onClick={(e) => { e.preventDefault(); setViendo(c); }}
                        >
                          {c.nombre}
                        </a>
                        {c.quitado && (
                          <span className="status-badge" style={{ background: '#edf2f7', color: '#718096', fontSize: '0.68rem' }}>Quitado</span>
                        )}
                      </div>
                    </td>
                    {visibles.map((k) => <td key={k}>{celda(k, c)}</td>)}
                    <td className="col-acciones">
                      <RowActionsMenu actions={accionesDe(c)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {agregando && (
        <AgregarClienteModal
          onClose={() => setAgregando(false)}
          onAgregado={(c, yaExistia) => {
            setAgregando(false);
            showToast(
              yaExistia
                ? `${c.nombre} ya estaba en la lista de clientes de Ventas: se agregó a la lista con sus datos.`
                : `${c.nombre} se agregó a la lista de clientes.`,
              'success',
            );
            load();
          }}
        />
      )}

      {viendo && (
        <ClienteFichaModal
          cliente={viendo}
          puedeEditar={puedeEscribir}
          onClose={() => setViendo(null)}
          onEditar={() => { setEditando(viendo); setViendo(null); }}
        />
      )}

      {editando && (
        <EditarContactoClienteModal
          cliente={editando}
          onClose={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            showToast('Contacto guardado. También se ve en la lista de clientes de Ventas.', 'success');
            load();
          }}
        />
      )}

      {portalDe && <AccesoPortalModal cliente={portalDe} puedeEscribir={puedeEscribir} onClose={() => setPortalDe(null)} />}

      {ayuda && <AyudaClientesModal onClose={() => setAyuda(false)} />}

      {confirmandoQuitar && (
        <ConfirmDialog
          title="Quitar de la lista"
          message={`¿Quitar a ${confirmandoQuitar.nombre} de la lista de clientes de Custodias? Solo se oculta aquí: el cliente sigue en la lista de clientes de Ventas y no se borra ninguno de sus viajes ni contratos. Puedes verlo de nuevo con «Mostrar quitados».`}
          confirmLabel="Sí, quitar de la lista"
          danger
          onConfirm={confirmarQuitar}
          onCancel={() => setConfirmandoQuitar(null)}
        />
      )}
    </div>
  );
}

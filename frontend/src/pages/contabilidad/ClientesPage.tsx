import './contabilidad-ux.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, FileText, Pencil, Settings2 } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import ClienteFiscalModal from '../../components/contabilidad/ClienteFiscalModal';
import FacturaDetalleModal from '../../components/contabilidad/FacturaDetalleModal';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { usePermissions } from '../../hooks/usePermissions';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useToast } from '../../contexts/ToastContext';
import { filtroDeValores } from '../../utils/columnFilters';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import {
  getCamposClientesContab, getClientesContab, getFacturas,
  type CampoCliente, type ClienteConCuenta, type Factura,
} from '../../services/contabilidad.service';
import { CamposClientesModal, ValoresClienteModal } from '../../components/contabilidad/CamposClienteModales';
import { getCamposPropios, type CampoPropio, type CamposClientes } from '../../services/contabilidad-clientes-campos.service';
import { COBRO_LABEL, ESTADO_FACTURA_LABEL, TIPO_ID_LABEL, mensajeDe, textoDia } from '../../utils/facturacion';

// Se pueden mostrar u ocultar; el cliente va siempre primero y fijo.
const COLUMNAS: { key: string; label: string }[] = [
  { key: 'identificacion', label: 'RUC o cédula' },
  { key: 'tipoId', label: 'Tipo de identificación' },
  { key: 'datos', label: 'Datos para facturar' },
  { key: 'razonSocial', label: 'Razón social' },
  { key: 'emailFacturacion', label: 'Correo de facturación' },
  { key: 'email', label: 'Correo' },
  { key: 'telefono', label: 'Teléfono' },
  { key: 'direccion', label: 'Dirección' },
  { key: 'sector', label: 'Público / Privado' },
  { key: 'tipoNegocio', label: 'Tipo de negocio' },
  { key: 'facturado', label: 'Facturado' },
  { key: 'porCobrar', label: 'Por cobrar' },
  { key: 'ultima', label: 'Última factura' },
];
const POR_DEFECTO = ['identificacion', 'datos', 'emailFacturacion', 'telefono', 'facturado', 'porCobrar', 'ultima'];
const ANCHO: Record<string, number> = {
  identificacion: 130, tipoId: 120, datos: 170, razonSocial: 180, emailFacturacion: 190, email: 180, telefono: 110,
  direccion: 200, sector: 110, tipoNegocio: 130, facturado: 105, porCobrar: 105, ultima: 110,
};
const NUM = new Set(['facturado', 'porCobrar']);
const COMPLETOS = 'Completos';
const SIN_PROPIOS: CamposClientes = { campos: [], valores: {} };
/** Clave de columna de un campo propio de Contabilidad. */
const clavePropia = (c: CampoPropio) => `propio_${c.id}`;
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Clientes (2026-12-29): los del Directorio, vistos por Contabilidad para corregir sus datos de facturación (lo comercial
 * se sigue editando en Ventas) y saber cuánto se les ha facturado y deben. «Falta…» marca a quien todavía no se le puede facturar.
 */
export default function ClientesContabPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const { clave: claveEmpresas } = useEmpresasContab();
  const [lista, setLista] = useState<ClienteConCuenta[]>([]);
  const [campos, setCampos] = useState<CampoCliente[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [fichaId, setFichaId] = useState<number | null>(null);
  const [editando, setEditando] = useState<ClienteConCuenta | null>(null);
  const [propios, setPropios] = useState<CamposClientes>(SIN_PROPIOS);
  const [camposAbierto, setCamposAbierto] = useState(false);
  const [llenando, setLlenando] = useState<ClienteConCuenta | null>(null);
  const propiosVisibles = useMemo(() => propios.campos.filter((c) => !c.eliminado && c.visible), [propios.campos]);
  const columnas = useMemo(() => [...COLUMNAS, ...propiosVisibles.map((c) => ({ key: clavePropia(c), label: c.nombre }))], [propiosVisibles]);

  const cargar = useCallback(() => {
    setLoading(true);
    getClientesContab()
      .then((d) => { setLista(d); setError(''); })
      .catch((e) => { console.error(e); setError(mensajeDe(e, 'No se pudieron cargar los clientes. Inténtalo de nuevo.')); })
      .finally(() => setLoading(false));
  }, [claveEmpresas]);
  useEffect(cargar, [cargar]);
  useEffect(() => {
    // Sin estas listas solo faltan «Público / Privado» y «Tipo de negocio»: todo lo demás funciona.
    getCamposClientesContab().then(setCampos).catch((e) => console.error(e));
    getCamposPropios().then(setPropios).catch((e) => console.error(e));
  }, []);

  const opcion = useCallback((clave: 'sector' | 'tipo_negocio', valor: string) =>
    campos.find((c) => c.key === clave)?.options?.find((o) => o.key === valor)?.label ?? valor, [campos]);

  const valor = useCallback((c: ClienteConCuenta, k: string): string | number => {
    switch (k) {
      case 'cliente': return c.name;
      case 'identificacion': return c.ruc ?? '';
      case 'tipoId': return TIPO_ID_LABEL[c.tipoIdentificacion as keyof typeof TIPO_ID_LABEL] ?? '';
      case 'datos': return c.problemas.join(', ') || COMPLETOS;
      case 'razonSocial': return c.razonSocial ?? '';
      case 'emailFacturacion': return c.emailFacturacion ?? '';
      case 'email': return c.email ?? '';
      case 'telefono': return c.phone ?? '';
      case 'direccion': return c.address ?? '';
      case 'sector': return opcion('sector', c.extra?.sector ?? '');
      case 'tipoNegocio': return opcion('tipo_negocio', c.extra?.tipo_negocio ?? '');
      case 'facturado': return c.facturado;
      case 'porCobrar': return c.porCobrar;
      case 'ultima': return textoDia(c.ultima);
      default: {
        const campo = propiosVisibles.find((x) => clavePropia(x) === k);
        const v = campo ? propios.valores[c.id]?.[campo.id] ?? '' : '';
        if (!v) return '';
        return campo?.tipo === 'NUMERO' ? Number(v) : campo?.tipo === 'FECHA' ? textoDia(v) : v;
      }
    }
  }, [opcion, propios.valores, propiosVisibles]);

  const columnPrefs = useColumnPreferences('contabilidad-clientes', POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => columnas.some((c) => c.key === k));
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-clientes', ['cliente', ...visibles, 'acciones']);

  const textoCol = (key: string, etiqueta: string) => ({ key, etiqueta, tipo: 'texto' as const, getValue: (c: ClienteConCuenta) => String(valor(c, key)) });
  const cf = useColumnFilters<ClienteConCuenta>(lista, [
    textoCol('cliente', 'Cliente'),
    textoCol('identificacion', 'RUC o cédula'),
    { key: 'tipoId', etiqueta: 'Tipo de identificación', tipo: 'valores', vacio: 'Sin definir', getValues: (c) => String(valor(c, 'tipoId')) },
    { key: 'datos', etiqueta: 'Datos para facturar', tipo: 'valores', getValues: (c) => (c.problemas.length ? c.problemas : [COMPLETOS]) },
    textoCol('razonSocial', 'Razón social'),
    textoCol('emailFacturacion', 'Correo de facturación'),
    textoCol('email', 'Correo'),
    textoCol('telefono', 'Teléfono'),
    textoCol('direccion', 'Dirección'),
    { key: 'sector', etiqueta: 'Público / Privado', tipo: 'valores', vacio: 'Sin definir', getValues: (c) => String(valor(c, 'sector')) },
    { key: 'tipoNegocio', etiqueta: 'Tipo de negocio', tipo: 'valores', vacio: 'Sin definir', getValues: (c) => String(valor(c, 'tipoNegocio')) },
    { key: 'facturado', etiqueta: 'Facturado', tipo: 'numero', getValue: (c) => c.facturado, formato: (n) => dinero(n) },
    { key: 'porCobrar', etiqueta: 'Por cobrar', tipo: 'numero', getValue: (c) => c.porCobrar, formato: (n) => dinero(n) },
    { key: 'ultima', etiqueta: 'Última factura', tipo: 'fecha', soloDia: true, getValue: (c) => c.ultima },
    ...propiosVisibles.map((p) => (
      p.tipo === 'NUMERO' ? { key: clavePropia(p), etiqueta: p.nombre, tipo: 'numero' as const, getValue: (c: ClienteConCuenta) => { const v = valor(c, clavePropia(p)); return v === '' ? null : Number(v); } }
        : p.tipo === 'FECHA' ? { key: clavePropia(p), etiqueta: p.nombre, tipo: 'fecha' as const, soloDia: true, getValue: (c: ClienteConCuenta) => propios.valores[c.id]?.[p.id] ?? null }
          : p.tipo === 'TEXTO' ? textoCol(clavePropia(p), p.nombre)
            : { key: clavePropia(p), etiqueta: p.nombre, tipo: 'valores' as const, vacio: 'Sin definir', getValues: (c: ClienteConCuenta) => String(valor(c, clavePropia(p))) }
    )),
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((c) => sinTildes([c.name, c.razonSocial, c.ruc, c.emailFacturacion, c.email, c.phone].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const incompletos = filas.filter((c) => c.problemas.length > 0).length;
  const porCobrar = filas.reduce((s, c) => s + c.porCobrar, 0);
  const facturado = filas.reduce((s, c) => s + c.facturado, 0);
  const soloIncompletos = () => {
    const faltas = [...new Set(lista.flatMap((c) => c.problemas))];
    if (faltas.length) cf.fijar('datos', filtroDeValores(faltas));
  };

  const ficha = lista.find((c) => c.id === fichaId) ?? null;
  const acciones = (c: ClienteConCuenta): RowAction[] => [
    { label: 'Ver ficha y facturas', icon: <FileText size={14} />, onClick: () => setFichaId(c.id) },
    ...(puedeEscribir ? [{ label: 'Editar datos para facturar', icon: <Pencil size={14} />, onClick: () => setEditando(c) }] : []),
  ];

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Clientes"
        description="Los datos con los que se factura a cada cliente. Los cambios se ven también en el resto de la app."
        actions={(
          <>
            <FiltroEmpresas />
            {puedeEscribir && (
              <button type="button" className="btn-secondary" onClick={() => setCamposAbierto(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Settings2 size={16} /> Campos
              </button>
            )}
          </>
        )}
      />
      <ErrorBanner mensaje={error} />

      <div style={{ marginTop: 16 }}>
        <KpiFila>
          <Contador titulo="Clientes" valor={filas.length} color="#2b6cb0" detalle={hayFiltros ? 'Con los filtros' : 'En el Directorio'} />
          <Contador titulo="Con datos incompletos" valor={incompletos} color="#c53030" detalle="Falta RUC o correo para facturarles" onClick={soloIncompletos} />
          <Contador titulo="Facturado" valor={dinero(facturado)} color="#2f855a" detalle="Facturas emitidas, menos notas de crédito" />
          <Contador titulo="Por cobrar" valor={dinero(porCobrar)} color="#b7791f" detalle="Saldo de hoy" />
        </KpiFila>
      </div>

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por nombre, RUC, correo o teléfono..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={columnas} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Cliente" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Clientes de Contabilidad" columns={[{ key: 'cliente', label: 'Cliente' }, ...columnas]}
            defaultKeys={['cliente', ...visibles]} rows={filas} getValue={valor} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && lista.length === 0 ? (
          <div className="loading-state">Cargando clientes...</div>
        ) : lista.length === 0 ? (
          <div className="empty-state"><div>Todavía no hay clientes en el Directorio.</div></div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 240 }}>Cliente <ColumnFilter cf={cf} col="cliente" orden={cf.ordenDe('cliente')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] ?? 140, textAlign: NUM.has(k) ? 'right' : undefined }}>
                      {columnas.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay clientes que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                {filas.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', fontWeight: 600, textAlign: 'left', maxWidth: '100%' }}
                        onClick={() => setFichaId(c.id)}>
                        <span className="truncate" title={c.name}>{c.name}</span>
                      </button>
                    </td>
                    {visibles.map((k) => {
                      if (k === 'datos') {
                        return (
                          <td key={k}>
                            {c.problemas.length === 0
                              ? <span className="status-badge" style={{ background: '#2f855a1f', color: '#2f855a' }}>{COMPLETOS}</span>
                              : <span style={{ color: '#c05621', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}><AlertTriangle size={13} /> {c.problemas.join(', ')}</span>}
                          </td>
                        );
                      }
                      const v = valor(c, k);
                      if (NUM.has(k)) return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: k === 'porCobrar' && v ? 700 : undefined }}>{v ? dinero(v as number) : '—'}</td>;
                      return <td key={k} style={k === 'identificacion' ? { fontFamily: 'monospace' } : undefined}><span className="truncate" title={String(v)}>{v === '' ? '—' : v}</span></td>;
                    })}
                    <td className="col-acciones"><RowActionsMenu actions={acciones(c)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {ficha && !editando && !llenando && (
        <FichaCliente cliente={ficha} puedeEscribir={puedeEscribir} valor={valor} propios={propiosVisibles} onLlenar={() => setLlenando(ficha)} onClose={() => setFichaId(null)}
          onEditar={() => setEditando(ficha)} onCambio={cargar} />
      )}
      {camposAbierto && <CamposClientesModal campos={propios.campos} onCambio={setPropios} onClose={() => setCamposAbierto(false)} />}
      {llenando && (
        <ValoresClienteModal cliente={llenando} campos={propiosVisibles} valores={propios.valores[llenando.id] ?? {}} onClose={() => setLlenando(null)}
          onGuardado={(d) => { setPropios(d); setLlenando(null); showToast('Datos del cliente guardados', 'success'); }} />
      )}
      {editando && (
        <ClienteFiscalModal cliente={editando} campos={campos} onClose={() => setEditando(null)}
          onSaved={() => { setEditando(null); showToast('Datos del cliente guardados', 'success'); cargar(); }} />
      )}
    </div>
  );
}

/** La ficha: sus datos para facturar y sus facturas (cada una abre su detalle). */
function FichaCliente({ cliente, puedeEscribir, valor, propios, onLlenar, onClose, onEditar, onCambio }: {
  propios: CampoPropio[];
  onLlenar: () => void;
  cliente: ClienteConCuenta;
  puedeEscribir: boolean;
  valor: (c: ClienteConCuenta, k: string) => string | number;
  onClose: () => void;
  onEditar: () => void;
  onCambio: () => void;
}) {
  const [facturas, setFacturas] = useState<Factura[] | null>(null);
  const [error, setError] = useState('');
  const [facturaId, setFacturaId] = useState<number | null>(null);

  const cargar = useCallback(() => {
    getFacturas()
      .then((d) => { setFacturas(d.filter((f) => f.salesClientId === cliente.id)); setError(''); })
      .catch((e) => { console.error(e); setError(mensajeDe(e, 'No se pudieron cargar sus facturas. Inténtalo de nuevo.')); });
  }, [cliente.id]);
  useEffect(cargar, [cargar]);

  if (facturaId !== null) {
    return <FacturaDetalleModal facturaId={facturaId} puedeEscribir={puedeEscribir} onClose={() => setFacturaId(null)} onCambio={() => { cargar(); onCambio(); }} />;
  }
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-labelledby="ficha-cliente-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="ficha-cliente-titulo">{cliente.name}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body" style={{ display: 'grid', gap: 14 }}>
          <ErrorBanner mensaje={error} />
          {cliente.problemas.length > 0 && (
            <div style={{ background: '#fffaf0', border: '1px solid #f6ad55', borderRadius: 8, padding: '8px 12px', color: '#7b341e', fontSize: 13 }}>
              <AlertTriangle size={14} /> {cliente.problemas.join(', ')}. Sin esto no se le puede facturar o enviar la factura.
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px 16px' }}>
            {['identificacion', 'tipoId', 'razonSocial', 'emailFacturacion', 'email', 'telefono', 'direccion', 'sector', 'tipoNegocio', 'facturado', 'porCobrar'].map((k) => (
              <div key={k}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>{COLUMNAS.find((c) => c.key === k)!.label}</div>
                <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{NUM.has(k) ? dinero(valor(cliente, k) as number) : valor(cliente, k) || '—'}</div>
              </div>
            ))}
          </div>
          {propios.length > 0 && (
            <div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>Datos de Contabilidad</strong>
                {puedeEscribir && <button type="button" className="btn-secondary" onClick={onLlenar} style={{ padding: '2px 10px', fontSize: 12 }}>Llenar o cambiar</button>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px 16px' }}>
                {propios.map((p) => (
                  <div key={p.id}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>{p.nombre}</div>
                    <div style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{valor(cliente, clavePropia(p)) === '' ? '—' : valor(cliente, clavePropia(p))}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div>
            <strong style={{ fontSize: 13 }}>Sus facturas</strong>
            {facturas === null && !error ? (
              <div className="loading-state">Cargando facturas...</div>
            ) : !facturas?.length ? (
              <p style={{ margin: '6px 0 0', fontSize: 13, color: '#718096' }}>Todavía no tiene facturas con las empresas marcadas.</p>
            ) : (
              <div className="tasks-table-wrapper" data-tablas-vivas="off" style={{ marginTop: 6 }}>
                <table className="tasks-table tabla-compacta">
                  <thead><tr><th>Factura</th><th>Emisión</th><th>Estado</th><th style={{ textAlign: 'right' }}>Total</th><th style={{ textAlign: 'right' }}>Saldo</th></tr></thead>
                  <tbody>
                    {facturas.map((f) => (
                      <tr key={f.id}>
                        <td>
                          <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', fontFamily: 'monospace' }} onClick={() => setFacturaId(f.id)}>
                            {f.numero ?? 'Borrador'}
                          </button>
                        </td>
                        <td>{textoDia(f.fechaEmision)}</td>
                        <td>{f.estadoCobro ? COBRO_LABEL[f.estadoCobro] : ESTADO_FACTURA_LABEL[f.estado]}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(f.total)}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(f.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={onEditar} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Pencil size={14} /> Editar datos
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import SelectPropio from './SelectPropio';
import { Pencil, Plus, Power } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ExportTableButton from '../common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { useToast } from '../../contexts/ToastContext';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import {
  actualizarCodigoRetencion, crearCodigoRetencion, getConfigRetenciones,
  type CodigoRetencion, type ConfigRetenciones, type ImpuestoRetencion,
} from '../../services/contabilidad-retenciones.service';
import { mensajeDe } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const IMPUESTO_LABEL: Record<ImpuestoRetencion, string> = { RENTA: 'Renta', IVA: 'IVA' };
const COLUMNAS_TABLA = [
  { key: 'codigo', label: 'Código' }, { key: 'descripcion', label: 'Descripción' }, { key: 'porcentaje', label: 'Porcentaje' }, { key: 'estado', label: 'Estado' },
];
const ANCHO_COL: Record<string, number> = { codigo: 105, descripcion: 560, porcentaje: 130, estado: 115 };
const COLUMNAS_EXPORT = [
  { key: 'impuesto', label: 'Impuesto' }, { key: 'codigo', label: 'Código' }, { key: 'descripcion', label: 'Descripción' },
  { key: 'porcentaje', label: '%' }, { key: 'estado', label: 'Estado' },
];

/**
 * Configuración → Retenciones: la numeración de los comprobantes de retención que emite la empresa y los códigos del SRI
 * (renta e IVA) con su porcentaje. Los porcentajes que se siembran son los de la resolución NAC-DGERCGC26-00000009
 * (vigente desde 01/03/2026); si el SRI los cambia, aquí se corrigen sin tocar las retenciones ya emitidas.
 */
export default function CodigosRetencionPanel({ puedeEscribir }: { puedeEscribir: boolean }) {
  const { showToast } = useToast();
  const [config, setConfig] = useState<ConfigRetenciones | null>(null);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [editando, setEditando] = useState<CodigoRetencion | 'nuevo' | null>(null);

  const cargar = useCallback(() => {
    getConfigRetenciones()
      .then((c) => { setConfig(c); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar la configuración de retenciones. Inténtalo de nuevo.')));
  }, []);
  useEffect(cargar, [cargar]);

  const codigos = config?.codigos ?? [];
  const columnPrefs = useColumnPreferences('contabilidad-codigos-retencion', ['codigo', 'descripcion', 'porcentaje', 'estado']);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_TABLA.some((c) => c.key === k));
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-codigos-retencion', ['impuesto', ...visibles, 'acciones']);
  const cf = useColumnFilters<CodigoRetencion>(codigos, [
    { key: 'impuesto', etiqueta: 'Impuesto', tipo: 'valores', getValues: (c) => ({ valor: c.impuesto, etiqueta: IMPUESTO_LABEL[c.impuesto] }) },
    { key: 'codigo', etiqueta: 'Código', tipo: 'texto', getValue: (c) => c.codigo },
    { key: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', getValue: (c) => c.descripcion },
    { key: 'porcentaje', etiqueta: 'Porcentaje', tipo: 'numero', getValue: (c) => c.porcentaje, formato: (n) => `${n} %` },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', getValues: (c) => ({ valor: c.activo ? 'A' : 'I', etiqueta: c.activo ? 'Activo' : 'Inactivo' }) },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    return q ? cf.filas.filter((c) => sinTildes(`${c.codigo} ${c.descripcion}`).includes(q)) : cf.filas;
  }, [cf.filas, busqueda]);

  async function alternar(c: CodigoRetencion) {
    try {
      await actualizarCodigoRetencion(c.id, { activo: !c.activo });
      showToast(c.activo ? `Código ${c.codigo} desactivado: ya no sale al emitir retenciones` : `Código ${c.codigo} activado`, 'success');
      cargar();
    } catch (e) {
      showToast(mensajeDe(e, 'No se pudo cambiar el estado del código. Inténtalo de nuevo.'), 'error');
    }
  }

  const acciones = (c: CodigoRetencion): RowAction[] => puedeEscribir ? [
    { label: 'Editar', icon: <Pencil size={14} />, onClick: () => setEditando(c) },
    { label: c.activo ? 'Desactivar' : 'Activar', icon: <Power size={14} />, danger: c.activo, onClick: () => { void alternar(c); } },
  ] : [];

  const series = config?.series;

  return (
    <div style={{ marginTop: 16, display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <ErrorBanner mensaje={error} />
      <div className="admin-section" style={{ padding: 20 }}>
        <h4 style={{ margin: '0 0 6px' }}>Numeración de las retenciones</h4>
        <p style={{ margin: '0 0 16px', color: '#718096', fontSize: 14, maxWidth: 720 }}>
          Cada empresa numera sus retenciones con su propia serie del SRI: <strong>establecimiento – punto de emisión – secuencial</strong>.
          La numeración se cambia en la configuración de cada empresa (Configuración de empresas), junto con su RUC y su certificado.
        </p>
        {!series ? (
          !error && <div className="loading-state">Cargando numeración...</div>
        ) : series.length === 0 ? (
          <p className="gasto-ayuda">Todavía no hay empresas configuradas.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
            {series.map((x) => (
              <Dato key={x.emisorId} titulo={`${x.emisorNombre} · próxima retención`} valor={`${x.establecimiento}-${x.puntoEmision}-${String(x.siguiente).padStart(9, '0')}`} />
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="page-title-row" style={{ alignItems: 'center', marginBottom: 8 }}>
          <div>
            <h4 style={{ margin: 0 }}>Códigos de retención</h4>
            <p className="gasto-ayuda" style={{ margin: '2px 0 0' }}>Los que se pueden elegir al emitir una retención. Resolución NAC-DGERCGC26-00000009, vigente desde el 01/03/2026.</p>
          </div>
          {puedeEscribir && (
            <button className="auth-btn" onClick={() => setEditando('nuevo')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Plus size={16} /> Nuevo código
            </button>
          )}
        </div>
        <div className="filter-bar">
          <div className="filter-bar-fields">
            <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código o descripción..."
              style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
          </div>
          <div className="filter-bar-actions">
            <ColumnPickerMenu columns={COLUMNAS_TABLA} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
              fixedLabel="Impuesto" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
            <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
            <ExportTableButton titulo="Códigos de retención" columns={COLUMNAS_EXPORT} defaultKeys={COLUMNAS_EXPORT.map((c) => c.key)} rows={filas}
              getValue={(c, k) => (k === 'impuesto' ? IMPUESTO_LABEL[c.impuesto] : k === 'codigo' ? c.codigo : k === 'descripcion' ? c.descripcion : k === 'porcentaje' ? c.porcentaje : k === 'estado' ? (c.activo ? 'Activo' : 'Inactivo') : '')} />
          </div>
        </div>
        <ChipsFiltros cf={cf} />
        <div className="admin-section">
          {!config ? (
            !error && <div className="loading-state">Cargando códigos...</div>
          ) : codigos.length === 0 ? (
            <div className="empty-state"><div>Todavía no hay códigos. Créalos con «Nuevo código».</div></div>
          ) : (
            <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
              <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                <thead>
                  <tr>
                    <th style={{ width: 125 }}>Impuesto <ColumnFilter cf={cf} col="impuesto" orden={cf.ordenDe('impuesto')} /></th>
                    {visibles.map((k) => (
                      <th key={k} style={{ width: ANCHO_COL[k], textAlign: k === 'porcentaje' ? 'right' : undefined }}>
                        {COLUMNAS_TABLA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                      </th>
                    ))}
                    <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay códigos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                  {filas.map((c) => (
                    <tr key={c.id} style={c.activo ? undefined : { opacity: 0.6 }}>
                      <td>{IMPUESTO_LABEL[c.impuesto]}</td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'codigo': return <td key={k} style={{ fontFamily: 'monospace', fontWeight: 600 }}>{c.codigo}</td>;
                          case 'descripcion': return <td key={k} style={{ whiteSpace: 'normal', lineHeight: 1.3 }}>{c.descripcion}</td>;
                          case 'porcentaje': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace' }}>{Number(c.porcentaje)} %</td>;
                          case 'estado': return <td key={k}><span className="gasto-pastilla" style={{ background: c.activo ? '#2f855a' : '#718096' }}>{c.activo ? 'Activo' : 'Inactivo'}</span></td>;
                          default: return null;
                        }
                      })}
                      <td className="col-acciones">{acciones(c).length > 0 && <RowActionsMenu actions={acciones(c)} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {editando && (
        <CodigoModal codigo={editando === 'nuevo' ? null : editando} onClose={() => setEditando(null)}
          onGuardado={() => { const nuevo = editando === 'nuevo'; setEditando(null); showToast(nuevo ? 'Código creado' : 'Código actualizado', 'success'); cargar(); }} />
      )}
    </div>
  );
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div style={{ padding: 16, border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff' }}>
      <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#718096', textTransform: 'uppercase' }}>{titulo}</div>
      <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#100F31', marginTop: 4, fontFamily: 'monospace' }}>{valor}</div>
    </div>
  );
}

function CodigoModal({ codigo, onClose, onGuardado }: { codigo: CodigoRetencion | null; onClose: () => void; onGuardado: () => void }) {
  const [impuesto, setImpuesto] = useState<ImpuestoRetencion>(codigo?.impuesto ?? 'RENTA');
  const [cod, setCod] = useState(codigo?.codigo ?? '');
  const [descripcion, setDescripcion] = useState(codigo?.descripcion ?? '');
  const [porcentaje, setPorcentaje] = useState(codigo ? String(Number(codigo.porcentaje)) : '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const pctTxt = porcentaje.trim().replace(',', '.');
  const pctValido = /^\d+(\.\d{1,2})?$/.test(pctTxt) && Number(pctTxt) <= 100;

  const faltan: FaltaFormulario[] = [];
  if (!codigo && !cod.trim()) faltan.push({ id: 'cod-codigo', etiqueta: 'Código' });
  if (!descripcion.trim()) faltan.push({ id: 'cod-descripcion', etiqueta: 'Descripción' });
  if (!pctTxt) faltan.push({ id: 'cod-pct', etiqueta: 'Porcentaje' }); else if (!pctValido) faltan.push({ id: 'cod-pct', etiqueta: 'Porcentaje', tipo: 'revisar' });

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      if (codigo) await actualizarCodigoRetencion(codigo.id, { descripcion: descripcion.trim(), porcentaje: Number(pctTxt) });
      else await crearCodigoRetencion({ impuesto, codigo: cod.trim(), descripcion: descripcion.trim(), porcentaje: Number(pctTxt) });
      onGuardado();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar el código. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }
  return (
    <FormModal avisarAlDescartar
      title={codigo ? `Editar código ${codigo.codigo}` : 'Nuevo código de retención'}
      descripcion={codigo ? 'El código y el impuesto no se cambian. Un cambio de porcentaje solo afecta a las retenciones nuevas.' : 'Tal como figura en la tabla de retenciones del SRI.'}
      onClose={onClose} onSubmit={guardar} submitLabel={codigo ? 'Guardar' : 'Crear código'} saving={guardando} error={error} tamano="sm" alineado faltan={faltan}
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cod-impuesto">Impuesto *</label>
          <SelectPropio id="cod-impuesto" value={impuesto} onChange={(e) => setImpuesto(e.target.value as ImpuestoRetencion)} disabled={!!codigo}>
            <option value="RENTA">Impuesto a la renta</option>
            <option value="IVA">IVA</option>
          </SelectPropio>
        </div>
        <div className="form-group">
          <label htmlFor="cod-codigo">Código *</label>
          <input id="cod-codigo" value={cod} maxLength={6} disabled={!!codigo} onChange={(e) => setCod(e.target.value.replace(/[^0-9A-Za-z]/g, ''))} placeholder="Ej: 3481" style={{ fontFamily: 'monospace' }} />
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="cod-descripcion">Descripción *</label>
        <input id="cod-descripcion" value={descripcion} maxLength={200} onChange={(e) => setDescripcion(e.target.value)} placeholder="Ej: Servicios de publicidad y comunicación" />
      </div>
      <div className="form-group">
        <label htmlFor="cod-pct">Porcentaje *</label>
        <input id="cod-pct" className={porcentaje && !pctValido ? 'gasto-campo-error' : undefined} value={porcentaje} inputMode="decimal" maxLength={6} onChange={(e) => setPorcentaje(e.target.value)} placeholder="Ej: 2.75" />
        <p className={porcentaje && !pctValido ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>{porcentaje && !pctValido ? 'Entre 0 y 100, con hasta 2 decimales.' : 'Entre 0 y 100. Con 0 la línea se emite sin valor retenido.'}</p>
      </div>
    </FormModal>
  );
}

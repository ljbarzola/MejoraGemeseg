import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Sparkles } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import FormModal from '../common/FormModal';
import BuscadorSelect from '../common/BuscadorSelect';
import ConfirmDialog from '../common/ConfirmDialog';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useToast } from '../../contexts/ToastContext';
import {
  getCategoriasCuenta, guardarCategoriasCuenta, type CategoriaCuenta, type PlanCuentas,
} from '../../services/contabilidad-plan.service';
import { mensajeDe } from '../../utils/facturacion';

type Estado = 'ASIGNADA' | 'SUGERIDA' | 'SIN';
const ESTADO_ETIQUETA: Record<Estado, string> = { ASIGNADA: 'Con cuenta', SUGERIDA: 'Con sugerencia', SIN: 'Sin cuenta' };
const estadoDe = (c: CategoriaCuenta): Estado => (c.cuenta ? 'ASIGNADA' : c.sugerida ? 'SUGERIDA' : 'SIN');

/**
 * Cuenta contable de cada categoría de gasto, por empresa. Los gastos de esa empresa muestran la cuenta de su categoría. El
 * sistema sugiere la cuenta parecida; nada se asigna hasta que la persona lo confirma. Solo sirven cuentas de movimiento de
 * costos y gastos que estén activas.
 */
const COLUMNAS_TABLA = [{ key: 'cuenta', label: 'Cuenta contable' }, { key: 'estado', label: 'Estado' }];

export default function CuentasPorCategoriaPanel({ plan, puedeEscribir, onCambio }: { plan: PlanCuentas; puedeEscribir: boolean; onCambio: () => void }) {
  const { showToast } = useToast();
  const [filas, setFilas] = useState<CategoriaCuenta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<CategoriaCuenta | null>(null);
  const [confirmandoTodas, setConfirmandoTodas] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const empresaId = plan.empresa.id;
  const cargar = useCallback(() => {
    setCargando(true);
    getCategoriasCuenta(empresaId)
      .then((d) => { setFilas(d.categorias); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las categorías. Inténtalo de nuevo.')))
      .finally(() => setCargando(false));
  }, [empresaId]);
  // Se vuelve a cargar al cambiar de empresa o cuando el plan cambia (alta, importación, deshacer…).
  useEffect(cargar, [cargar, plan.resumen.total, plan.resumen.inactivas, plan.ultimoCambio?.id]);

  const columnPrefs = useColumnPreferences('contabilidad-cuentas-categoria', ['cuenta', 'estado']);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_TABLA.some((c) => c.key === k));
  const cf = useColumnFilters<CategoriaCuenta>(filas, [
    { key: 'categoria', etiqueta: 'Categoría de gasto', tipo: 'valores', getValues: (c) => c.etiqueta },
    { key: 'cuenta', etiqueta: 'Cuenta contable', tipo: 'texto', getValue: (c) => (c.cuenta ? `${c.cuenta.codigo} ${c.cuenta.nombre}` : '') },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', getValues: (c) => ({ valor: estadoDe(c), etiqueta: ESTADO_ETIQUETA[estadoDe(c)] }) },
  ]);

  const sugeridas = useMemo(() => filas.filter((c) => !c.cuenta && c.sugerida), [filas]);
  const opciones = useMemo(() => plan.cuentas
    .filter((c) => c.activa && !c.esGrupo && c.tipo === 'COSTOS_GASTOS')
    .map((c) => ({ value: c.id, label: `${c.codigo}  ${c.nombre}` })), [plan.cuentas]);

  /** Devuelve null si se guardó, o el motivo corto (en el panel, o en la ventana de edición). */
  async function guardar(asignaciones: { categoria: string; cuentaId: number | null }[], mensaje: string, enVentana = false): Promise<string | null> {
    setGuardando(true);
    setError('');
    try {
      const r = await guardarCategoriasCuenta(empresaId, asignaciones);
      setFilas(r.categorias);
      showToast(mensaje, 'success');
      onCambio();
      return null;
    } catch (e) {
      const m = mensajeDe(e, 'No se pudo guardar. Inténtalo de nuevo.');
      if (!enVentana) setError(m);
      return m;
    } finally {
      setGuardando(false);
    }
  }

  const acciones = (c: CategoriaCuenta): RowAction[] => (puedeEscribir ? [
    { label: c.cuenta ? 'Cambiar cuenta' : 'Elegir cuenta', icon: <Pencil size={14} />, onClick: () => setEditando(c) },
    ...(c.sugerida && !c.cuenta ? [{ label: 'Usar la sugerida', icon: <Sparkles size={14} />, onClick: () => guardar([{ categoria: c.categoria, cuentaId: c.sugerida!.id }], `«${c.etiqueta}» usará ${c.sugerida!.codigo}`) }] : []),
    ...(c.cuenta ? [{ label: 'Quitar la cuenta', danger: true, onClick: () => guardar([{ categoria: c.categoria, cuentaId: null }], `«${c.etiqueta}» quedó sin cuenta`) }] : []),
  ] : []);

  if (plan.resumen.total === 0) {
    return <div className="plan-vacio"><h3>Primero carga el plan de {plan.empresa.nombre}</h3><p>Cuando la empresa tenga sus cuentas podrás elegir cuál usa cada categoría de gasto.</p></div>;
  }

  return (
    <div style={{ marginTop: 16 }}>
      <p style={{ margin: '0 0 10px', fontSize: 13, color: '#718096', maxWidth: 760 }}>
        Cada gasto de {plan.empresa.nombre} muestra la cuenta de su categoría. Se sugiere la cuenta parecida; tú confirmas. Solo sirven cuentas de movimiento de costos y gastos.
      </p>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 8 }}>
        <div className="filter-bar-fields">
          <span style={{ fontSize: 13, color: '#4a5568' }}>
            {filas.filter((c) => c.cuenta).length} de {filas.length} categorías con cuenta
          </span>
        </div>
        <div className="filter-bar-actions">
          {puedeEscribir && sugeridas.length > 0 && (
            <button className="btn-secondary" onClick={() => setConfirmandoTodas(true)} disabled={guardando} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Sparkles size={14} /> Usar las {sugeridas.length} sugeridas
            </button>
          )}
          <ColumnPickerMenu columns={COLUMNAS_TABLA} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Categoría de gasto" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="admin-section">
        {cargando && filas.length === 0 ? <div className="loading-state">Cargando categorías...</div> : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table tabla-compacta" data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 230 }}>Categoría de gasto <ColumnFilter cf={cf} col="categoria" /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: k === 'estado' ? 130 : undefined }}>
                      {COLUMNAS_TABLA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} />
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay categorías que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
                {cf.filas.map((c) => (
                  <tr key={c.categoria}>
                    <td><strong style={{ fontWeight: 600 }}>{c.etiqueta}</strong></td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'cuenta': return (
                    <td key={k}>
                      {c.cuenta ? (
                        <div className="plan-cuenta-celda">
                          <span><span className="plan-cod">{c.cuenta.codigo}</span> {c.cuenta.nombre}</span>
                          {!c.cuenta.activa && <small style={{ color: '#c53030' }}>La cuenta está desactivada</small>}
                        </div>
                      ) : c.sugerida ? (
                        <span className="plan-sugerida">
                          Sugerida: <span className="plan-cod">{c.sugerida.codigo}</span> {c.sugerida.nombre}
                          {puedeEscribir && <button type="button" disabled={guardando} onClick={() => guardar([{ categoria: c.categoria, cuentaId: c.sugerida!.id }], `«${c.etiqueta}» usará ${c.sugerida!.codigo}`)}>Usar</button>}
                        </span>
                      ) : <span style={{ color: '#a0aec0' }}>—</span>}
                    </td>
                        );
                        case 'estado': return (
                    <td key={k}><span className={`plan-chip ${c.cuenta ? 'plan-chip--ok' : ''}`}>{ESTADO_ETIQUETA[estadoDe(c)]}</span></td>
                        );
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

      {editando && (
        <ElegirCuentaModal
          categoria={editando}
          opciones={opciones}
          empresa={plan.empresa.nombre}
          onClose={() => setEditando(null)}
          onGuardar={async (cuentaId) => {
            const codigo = plan.cuentas.find((x) => x.id === cuentaId)?.codigo ?? '';
            const falla = await guardar([{ categoria: editando.categoria, cuentaId }], cuentaId ? `«${editando.etiqueta}» usará ${codigo}` : `«${editando.etiqueta}» quedó sin cuenta`, true);
            if (!falla) setEditando(null);
            return falla;
          }}
        />
      )}
      {confirmandoTodas && (
        <ConfirmDialog
          title="Usar las cuentas sugeridas"
          message={(
            <div>
              <p style={{ margin: '0 0 8px' }}>Se asignarán {sugeridas.length} categorías que hoy no tienen cuenta. Puedes cambiar cualquiera después.</p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, maxHeight: 220, overflow: 'auto' }}>
                {sugeridas.map((c) => <li key={c.categoria}>{c.etiqueta}: <span className="plan-cod">{c.sugerida!.codigo}</span> {c.sugerida!.nombre}</li>)}
              </ul>
            </div>
          )}
          confirmLabel={`Asignar ${sugeridas.length}`}
          onCancel={() => setConfirmandoTodas(false)}
          onConfirm={async () => {
            setConfirmandoTodas(false);
            await guardar(sugeridas.map((c) => ({ categoria: c.categoria, cuentaId: c.sugerida!.id })), `Se asignaron ${sugeridas.length} cuentas`);
          }}
        />
      )}
    </div>
  );
}

function ElegirCuentaModal({
  categoria, opciones, empresa, onClose, onGuardar,
}: {
  categoria: CategoriaCuenta;
  opciones: { value: number; label: string }[];
  empresa: string;
  onClose: () => void;
  onGuardar: (cuentaId: number | null) => Promise<string | null>;
}) {
  const [cuentaId, setCuentaId] = useState<number | ''>(categoria.cuenta?.id ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  return (
    <FormModal avisarAlDescartar
      title={`Cuenta para «${categoria.etiqueta}»`}
      descripcion={`Los gastos de ${empresa} con esta categoría mostrarán la cuenta que elijas.`}
      onClose={onClose}
      onSubmit={async () => { setGuardando(true); setError(await onGuardar(cuentaId === '' ? null : cuentaId) ?? ''); setGuardando(false); }}
      submitLabel="Guardar"
      saving={guardando}
      error={error}
      tamano="sm"
    >
      <div className="form-group">
        <label htmlFor="plan-cat-cuenta">Cuenta contable</label>
        <BuscadorSelect id="plan-cat-cuenta" value={cuentaId} options={opciones} vacio="Sin cuenta" placeholder="Buscar por código o nombre…"
          sinOpciones="No hay cuentas de movimiento de costos y gastos activas." onChange={(v) => setCuentaId(v === '' ? '' : Number(v))} />
        {categoria.sugerida && cuentaId !== categoria.sugerida.id && (
          <p className="plan-sugerida" style={{ marginTop: 8 }}>
            Sugerida: <span className="plan-cod">{categoria.sugerida.codigo}</span> {categoria.sugerida.nombre}
            <button type="button" onClick={() => setCuentaId(categoria.sugerida!.id)}>Usar</button>
          </p>
        )}
        {/* Espacio para que la lista desplegable se vea completa dentro de la ventana. */}
        <div style={{ height: 230 }} aria-hidden />
      </div>
    </FormModal>
  );
}

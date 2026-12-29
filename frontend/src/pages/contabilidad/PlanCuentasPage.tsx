import './contabilidad-ux.css';
import SelectPropio from '../../components/contabilidad/SelectPropio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { ChevronRight, FolderPlus, ListTree, Pencil, Plus, Power, Tags, Undo2, Upload } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ContabilidadComoFunciona from '../../components/contabilidad/ContabilidadComoFunciona';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import PlanCuentaFormModal from '../../components/contabilidad/PlanCuentaFormModal';
import PlanCuentasImportarModal from '../../components/contabilidad/PlanCuentasImportarModal';
import CuentasPorCategoriaPanel from '../../components/contabilidad/CuentasPorCategoriaPanel';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import {
  TIPO_CUENTA_COLOR, cambiarActivaCuenta, deshacerPlan, descargarPlanExcel, getPlanCuentas, type Cuenta, type PlanCuentas,
} from '../../services/contabilidad-plan.service';
import ExportTableButton, { tablaExportar } from '../../components/common/ExportTableButton';
import { mensajeDe } from '../../utils/facturacion';
import './gastos.css';
import './plan-cuentas.css';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Pestana = 'plan' | 'categorias';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'plan', label: 'Cuentas', icon: ListTree, title: 'El árbol de cuentas de la empresa' },
  { key: 'categorias', label: 'Cuentas por categoría de gasto', icon: Tags, title: 'Qué cuenta usa cada categoría de gasto' },
];

interface FilaArbol { c: Cuenta; prof: number; contexto: boolean }

/**
 * Plan de cuentas de cada empresa (M-060). Árbol plegable por código con buscador y filtros en cada cabecera; crear, editar y
 * desactivar cuentas (una cuenta nunca se borra); importar y descargar en hoja de cálculo; y el último cambio se puede deshacer.
 * Cada empresa tiene su plan: se elige arriba. «Cuentas por categoría de gasto» enlaza las categorías de gasto con una cuenta.
 */
const COLUMNAS_TABLA = [{ key: 'nombre', label: 'Nombre' }, { key: 'tipo', label: 'Tipo' }, { key: 'funcion', label: 'Función' }, { key: 'estado', label: 'Estado' }];
const ANCHO_COL: Record<string, number | undefined> = { tipo: 150, funcion: 130, estado: 110 };

export default function PlanCuentasPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const { emisores, cargado, ids: marcadas } = useEmpresasContab();
  const [params, setParams] = useSearchParams();
  const pestana: Pestana = params.get('pestana') === 'categorias' ? 'categorias' : 'plan';

  const [empresaId, setEmpresaId] = useState<number | null>(null);
  const [plan, setPlan] = useState<PlanCuentas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const [formulario, setFormulario] = useState<{ cuenta?: Cuenta | null; padre?: Cuenta | null } | null>(null);
  const [importando, setImportando] = useState(false);
  const [deshaciendo, setDeshaciendo] = useState(false);
  const [trabajando, setTrabajando] = useState(false);
  const pedido = useRef(0);

  // Empresa inicial: la de la dirección, la única marcada en el filtro de otras pantallas o la principal.
  useEffect(() => {
    if (!cargado || empresaId !== null || emisores.length === 0) return;
    const deUrl = Number(params.get('empresa'));
    const elegida = emisores.find((e) => e.id === deUrl) ?? (marcadas.length === 1 ? emisores.find((e) => e.id === marcadas[0]) : undefined)
      ?? emisores.find((e) => e.esPrincipal) ?? emisores[0];
    setEmpresaId(elegida.id);
  }, [cargado, emisores, marcadas, empresaId, params]);

  const cargar = useCallback((id: number, abrirNiveles = false) => {
    const n = ++pedido.current;
    setCargando(true);
    getPlanCuentas(id)
      .then((d) => {
        if (n !== pedido.current) return;
        setPlan(d);
        setError('');
        if (abrirNiveles) setAbiertos(new Set(d.cuentas.filter((c) => c.esGrupo && c.nivel <= 2).map((c) => c.id)));
      })
      .catch((e) => { if (n === pedido.current) setError(mensajeDe(e, 'No se pudo cargar el plan de cuentas. Inténtalo de nuevo.')); })
      .finally(() => { if (n === pedido.current) setCargando(false); });
  }, []);
  useEffect(() => { if (empresaId !== null) { setPlan(null); cargar(empresaId, true); } }, [empresaId, cargar]);
  const recargar = () => { if (empresaId !== null) cargar(empresaId); };

  const cambiarEmpresa = (id: number) => {
    setEmpresaId(id);
    setBusqueda('');
    const sig = new URLSearchParams(params);
    sig.set('empresa', String(id));
    setParams(sig, { replace: true });
  };
  const irA = (k: Pestana) => { const sig = new URLSearchParams(params); sig.set('pestana', k); setParams(sig, { replace: true }); };

  const cuentas = useMemo(() => plan?.cuentas ?? [], [plan]);
  const cf = useColumnFilters<Cuenta>(cuentas, [
    { key: 'codigo', etiqueta: 'Código', tipo: 'texto', getValue: (c) => c.codigo },
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (c) => c.nombre },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (c) => ({ valor: c.tipo, etiqueta: c.tipoEtiqueta }) },
    { key: 'funcion', etiqueta: 'Función', tipo: 'valores', getValues: (c) => ({ valor: c.esGrupo ? 'G' : 'M', etiqueta: c.esGrupo ? 'Grupo' : 'De movimiento' }) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', getValues: (c) => ({ valor: c.activa ? 'A' : 'I', etiqueta: c.activa ? 'Activa' : 'Desactivada' }) },
  ]);
  const hayFiltros = !!busqueda.trim() || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  // El árbol: sin filtros respeta lo plegado; con filtros muestra lo que coincide con sus cuentas de arriba (en gris) para dar contexto.
  const filasArbol = useMemo<FilaArbol[]>(() => {
    const porId = new Map(cuentas.map((c) => [c.id, c]));
    const hijos = new Map<number | null, Cuenta[]>();
    for (const c of cuentas) hijos.set(c.padreId ?? null, [...(hijos.get(c.padreId ?? null) ?? []), c]);
    const q = sinTildes(busqueda.trim());
    const coinciden = new Set(cf.filas.filter((c) => !q || sinTildes(`${c.codigo} ${c.nombre}`).includes(q)).map((c) => c.id));
    const mostrar = new Set<number>(coinciden);
    if (hayFiltros) {
      for (const id of coinciden) {
        let p = porId.get(id)?.padreId ?? null;
        while (p && !mostrar.has(p)) { mostrar.add(p); p = porId.get(p)?.padreId ?? null; }
      }
    }
    const salida: FilaArbol[] = [];
    const recorrer = (padre: number | null, prof: number) => {
      for (const c of hijos.get(padre) ?? []) {
        if (hayFiltros && !mostrar.has(c.id)) continue;
        salida.push({ c, prof, contexto: hayFiltros && !coinciden.has(c.id) });
        if (hayFiltros || abiertos.has(c.id)) recorrer(c.id, prof + 1);
      }
    };
    recorrer(null, 0);
    return salida;
  }, [cuentas, cf.filas, busqueda, hayFiltros, abiertos]);

  const alternar = (id: number) => setAbiertos((a) => { const n = new Set(a); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const expandirTodo = () => setAbiertos(new Set(cuentas.filter((c) => c.esGrupo).map((c) => c.id)));
  const plegarTodo = () => setAbiertos(new Set());

  // La hoja que arma el servidor sirve para volver a importar el plan: va como opción dentro de la ventana de descarga.
  const hojaDelPlan = {
    nombre: 'Hoja para volver a importar',
    detalle: 'El plan completo con el formato que acepta «Importar». Sirve también de modelo.',
    excel: async () => descargarPlanExcel(empresaId!),
  };

  async function activar(c: Cuenta, activa: boolean) {
    if (empresaId === null) return;
    setTrabajando(true);
    setError('');
    try {
      await cambiarActivaCuenta(c.id, empresaId, activa);
      showToast(activa ? `Cuenta ${c.codigo} activada` : `Cuenta ${c.codigo} desactivada`, 'success');
      recargar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo cambiar la cuenta. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(false);
    }
  }

  async function confirmarDeshacer() {
    if (empresaId === null) return;
    setDeshaciendo(false);
    setTrabajando(true);
    setError('');
    try {
      const r = await deshacerPlan(empresaId);
      showToast(`Se deshizo: ${r.deshecho}`, 'success');
      recargar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo deshacer. Inténtalo de nuevo.'));
    } finally {
      setTrabajando(false);
    }
  }

  const acciones = (c: Cuenta): RowAction[] => (puedeEscribir ? [
    { label: 'Editar', icon: <Pencil size={14} />, onClick: () => setFormulario({ cuenta: c }) },
    ...(c.esGrupo && c.activa ? [{ label: 'Agregar cuenta dentro', icon: <FolderPlus size={14} />, onClick: () => setFormulario({ padre: c }) }] : []),
    c.activa
      ? { label: 'Desactivar', icon: <Power size={14} />, danger: true, onClick: () => activar(c, false) }
      : { label: 'Activar', icon: <Power size={14} />, onClick: () => activar(c, true) },
  ] : []);

  const sinPlan = !!plan && plan.resumen.total === 0;
  const ultimo = plan?.ultimoCambio ?? null;
  const columnPrefs = useColumnPreferences('contabilidad-plan-cuentas', ['nombre', 'tipo', 'funcion', 'estado']);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_TABLA.some((c) => c.key === k));
  const columnas = visibles.length + 2;

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Plan de cuentas"
        description="Las cuentas con las que se ordena la contabilidad. Cada empresa tiene su propio plan."
        actions={(
          <>
            <ContabilidadComoFunciona pantalla="plan-cuentas" />
            <label className="plan-empresa">
              Empresa
              <SelectPropio value={empresaId ?? ''} onChange={(e) => cambiarEmpresa(Number(e.target.value))} aria-label="Empresa del plan de cuentas">
                {emisores.map((e) => <option key={e.id} value={e.id}>{e.nombre}{e.activo ? '' : ' (desactivada)'}</option>)}
              </SelectPropio>
            </label>
            <ExportTableButton
              etiqueta="Descargar plan"
              titulo="Plan de cuentas"
              disabled={empresaId === null}
              disabledTitle="Elige una empresa"
              otrasTablas={[tablaExportar('Las cuentas que ves', cf.filas, [
                ['Código', (x) => x.codigo], ['Nombre', (x) => x.nombre], ['Tipo', (x) => x.tipoEtiqueta], ['Clase', (x) => (x.esGrupo ? 'Grupo' : 'De movimiento')],
                ['Nivel', (x) => x.nivel], ['Cuenta de arriba', (x) => x.padreCodigo], ['Estado', (x) => (x.activa ? 'Activa' : 'Desactivada')],
              ])]}
              documento={hojaDelPlan}
            />
            {puedeEscribir && (
              <>
                <button className="btn-secondary" onClick={() => setImportando(true)} disabled={!plan} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Upload size={15} /> Importar
                </button>
                <button className="auth-btn" onClick={() => setFormulario({})} disabled={!plan} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Plus size={16} /> Nueva cuenta
                </button>
              </>
            )}
          </>
        )}
      />
      <PageTabs tabs={PESTANAS} value={pestana} onChange={irA} label="Secciones del plan de cuentas" />
      <ErrorBanner mensaje={error} />

      {pestana === 'categorias' && plan && <CuentasPorCategoriaPanel plan={plan} puedeEscribir={puedeEscribir} onCambio={recargar} />}

      {pestana === 'plan' && (
        <>
          {cargando && !plan && <div className="loading-state" style={{ marginTop: 16 }}>Cargando plan de cuentas...</div>}

          {sinPlan && plan && (
            <div className="plan-vacio">
              <h3>{plan.empresa.nombre} todavía no tiene plan de cuentas</h3>
              <p>
                {puedeEscribir
                  ? 'Cárgalo desde una hoja de cálculo (descarga el modelo, llénalo y súbelo) o crea las cuentas una por una. Cuando quieras corregirlo, vuelve a importar: nunca se borra nada.'
                  : 'Quien administra Contabilidad puede cargarlo desde una hoja de cálculo.'}
              </p>
              <div className="plan-vacio-botones">
                <ExportTableButton etiqueta="Descargar hoja modelo" titulo="Plan de cuentas" documento={hojaDelPlan} />
                {puedeEscribir && <button className="auth-btn" onClick={() => setImportando(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Upload size={15} /> Importar plan</button>}
                {puedeEscribir && <button className="btn-secondary" onClick={() => setFormulario({})}>Crear la primera cuenta</button>}
              </div>
            </div>
          )}

          {plan && !sinPlan && (
            <>
              <div className="plan-resumen">
                <div className="plan-resumen-cifras">
                  <span><b>{plan.resumen.total}</b> cuentas</span>
                  <span><b>{plan.resumen.grupos}</b> grupos</span>
                  <span><b>{plan.resumen.movimiento}</b> de movimiento</span>
                  {plan.resumen.inactivas > 0 && <span className="plan-resumen-off"><b>{plan.resumen.inactivas}</b> desactivadas</span>}
                </div>
                {puedeEscribir && ultimo && (
                  <div className="plan-resumen-deshacer">
                    <span title={ultimo.resumen}>Último cambio: <strong>{ultimo.resumen}</strong></span>
                    <button className="btn-secondary" onClick={() => setDeshaciendo(true)} disabled={trabajando} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Undo2 size={14} /> Deshacer
                    </button>
                  </div>
                )}
              </div>

              <div className="filter-bar" style={{ marginTop: 12 }}>
                <div className="filter-bar-fields">
                  <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código o nombre..."
                    style={{ flex: '1 1 220px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
                </div>
                <div className="filter-bar-actions">
                  <button className="btn-secondary" onClick={expandirTodo} disabled={hayFiltros}>Expandir todo</button>
                  <button className="btn-secondary" onClick={plegarTodo} disabled={hayFiltros}>Plegar todo</button>
                  <ColumnPickerMenu columns={COLUMNAS_TABLA} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
                    fixedLabel="Código" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
                  <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
                </div>
              </div>
              <ChipsFiltros cf={cf} />

              <div className="admin-section">
                <div className="tasks-table-wrapper">
                  <table className="tasks-table tabla-compacta plan-tabla" data-fijas={columnPrefs.fijas}>
                    <thead>
                      <tr>
                        <th style={{ width: 330 }}>Código <ColumnFilter cf={cf} col="codigo" /></th>
                        {visibles.map((k) => (
                          <th key={k} style={{ width: ANCHO_COL[k] }}>
                            {COLUMNAS_TABLA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} />
                          </th>
                        ))}
                        <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filasArbol.length === 0 && <FilaSinResultados columnas={columnas} mensaje="No hay cuentas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                      {filasArbol.map(({ c, prof, contexto }) => {
                        const abierto = hayFiltros || abiertos.has(c.id);
                        const clases = ['plan-fila', c.esGrupo ? 'plan-fila--grupo' : '', c.nivel === 1 ? 'plan-fila--n1' : '', contexto ? 'plan-fila--contexto' : '', c.activa ? '' : 'plan-fila--inactiva'].filter(Boolean).join(' ');
                        return (
                          <tr key={c.id} className={clases}>
                            <td className="plan-codigo" style={{ paddingLeft: 10 + prof * 18 }}>
                              <span className="plan-nodo">
                                {c.hijas > 0 ? (
                                  <button type="button" className={`plan-flecha${abierto ? ' plan-flecha--abierta' : ''}`} onClick={() => alternar(c.id)} disabled={hayFiltros}
                                    aria-label={abierto ? `Plegar ${c.codigo}` : `Desplegar ${c.codigo}`} aria-expanded={abierto}><ChevronRight size={15} /></button>
                                ) : <span className="plan-flecha plan-flecha--vacia" />}
                                <span className="plan-cod">{c.codigo}</span>
                              </span>
                            </td>
                            {visibles.map((k) => {
                              switch (k) {
                                case 'nombre': return (
                            <td key={k}>
                              {puedeEscribir && !contexto ? (
                                <button type="button" className="plan-nombre-btn plan-nombre" onClick={() => setFormulario({ cuenta: c })}>
                                  {c.nombre}
                                </button>
                              ) : <span className="plan-nombre">{c.nombre}</span>}
                              {c.categorias > 0 && <span className="plan-chip" style={{ marginLeft: 8 }} title="Es la cuenta de una categoría de gasto">Categoría de gasto</span>}
                            </td>
                                );
                                case 'tipo': return <td key={k}><span className="plan-tipo"><i style={{ background: TIPO_CUENTA_COLOR[c.tipo] }} />{c.tipoEtiqueta}</span></td>;
                                case 'funcion': return <td key={k}><span className={`plan-chip${c.esGrupo ? ' plan-chip--grupo' : ''}`}>{c.esGrupo ? 'Grupo' : 'Movimiento'}</span></td>;
                                case 'estado': return <td key={k}><span className={`plan-chip ${c.activa ? 'plan-chip--ok' : 'plan-chip--off'}`}>{c.activa ? 'Activa' : 'Desactivada'}</span></td>;
                                default: return null;
                              }
                            })}
                            <td className="col-acciones">{acciones(c).length > 0 && <RowActionsMenu actions={acciones(c)} />}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {formulario && plan && (
        <PlanCuentaFormModal
          plan={plan}
          cuenta={formulario.cuenta ?? null}
          padreInicial={formulario.padre ?? null}
          onClose={() => setFormulario(null)}
          onGuardado={(c, creada) => {
            setFormulario(null);
            showToast(creada ? `Cuenta ${c?.codigo ?? ''} creada` : 'Cuenta actualizada', 'success');
            if (creada && c?.padreId) setAbiertos((a) => new Set(a).add(c.padreId!));
            recargar();
          }}
        />
      )}
      {importando && plan && empresaId !== null && (
        <PlanCuentasImportarModal
          empresaId={empresaId}
          empresaNombre={plan.empresa.nombre}
          onClose={() => setImportando(false)}
          onImportado={(r) => {
            setImportando(false);
            showToast(`Plan importado: ${r.nuevas} cuentas nuevas${r.cambios ? ` y ${r.cambios} con cambios` : ''}`, 'success');
            cargar(empresaId, true);
          }}
        />
      )}
      {deshaciendo && ultimo && (
        <ConfirmDialog
          title="Deshacer el último cambio"
          message={`Se deshará: ${ultimo.resumen}. Las cuentas vuelven a como estaban antes.`}
          confirmLabel="Deshacer"
          onConfirm={confirmarDeshacer}
          onCancel={() => setDeshaciendo(false)}
        />
      )}
    </div>
  );
}

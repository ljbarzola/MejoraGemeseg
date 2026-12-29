// OCULTO por decisión de Leidy 2026-12-08: sin ruta ni menú (se cruza con el Directorio de Ventas y el CRM de Planificación y Campo).
// El código se conserva intacto; «Definir cliente ideal» de abajo apuntaría hoy a Configuración → Cliente ideal.
import { useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import { Sparkles, Target } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import FormModal from '../../components/common/FormModal';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import ErrorAviso from '../../components/marketing/ErrorAviso';
import MarketingProgreso from '../../components/marketing/MarketingProgreso';
import { fechaMarketing } from '../../components/marketing/marketingEtiquetas';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { filtroDeValores } from '../../utils/columnFilters';
import {
  agregarProspecto,
  aprobarProspectos,
  descartarProspecto,
  descubrirProspectos,
  getIcp,
  listarProspectos,
  recuperarProspecto,
  type ProspectoManual,
} from '../../services/marketing.service';
import type { MarketingProspecto, MarketingProspectosRespuesta } from '../../types/marketing';
import '../../styles/marketing.css';
import { usePuedeIr } from '../../hooks/usePuedeIr';

const ESTADOS: Record<string, { texto: string; clase: string }> = {
  PROPUESTO: { texto: 'Por revisar', clase: 'pendiente' },
  ENVIANDO: { texto: 'Pasando a Ventas', clase: 'pendiente' },
  ENVIADO: { texto: 'En Ventas', clase: 'aprobada' },
  DUPLICADO: { texto: 'Ya estaba en Ventas', clase: 'borrador' },
  DESCARTADO: { texto: 'Descartado', clase: 'descartada' },
};
const ORDEN_ESTADOS = ['PROPUESTO', 'ENVIANDO', 'ENVIADO', 'DUPLICADO', 'DESCARTADO'];
const estadoDe = (e: string) => ESTADOS[e] ?? { texto: 'Por revisar', clase: 'pendiente' };
const ORIGENES: Record<string, string> = { DIRECTORIO: 'Directorio de Ventas', MANUAL: 'Agregado a mano' };

// «Empresa» es la columna fija; las demás las elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'estado', label: 'Estado' },
  { key: 'segmento', label: 'Segmento' },
  { key: 'encaje', label: 'Encaje' },
  { key: 'motivo', label: 'Por qué encaja' },
  { key: 'contacto', label: 'Contacto' },
  { key: 'ciudad', label: 'Ciudad' },
  { key: 'origen', label: 'Origen' },
  { key: 'fecha', label: 'Sugerido' },
];
const COLUMNAS_POR_DEFECTO = ['estado', 'segmento', 'encaje', 'motivo', 'contacto'];
const COLUMNAS_EXPORTAR = [{ key: 'empresa', label: 'Empresa' }, ...COLUMNAS, { key: 'detalle', label: 'Detalle' }];

const contactoDe = (p: MarketingProspecto) =>
  [p.contacto && `${p.contacto}${p.cargo ? ` (${p.cargo})` : ''}`, p.telefono, p.email].filter(Boolean).join(' · ');

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Singular o plural según la cantidad: «1 prospecto nuevo», «2 prospectos nuevos». */
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const FORM_VACIO: ProspectoManual = { empresa: '', contacto: '', cargo: '', email: '', telefono: '', ciudad: '', segmento: '', nota: '' };

export default function MarketingProspectosPage() {
  const puedeIr = usePuedeIr();
  const navigate = useNavigate();
  const [datos, setDatos] = useState<MarketingProspectosRespuesta | null>(null);
  const [icpDefinido, setIcpDefinido] = useState(true);
  const [cargando, setCargando] = useState(true);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  const [confirmar, setConfirmar] = useState(false);
  const [pasando, setPasando] = useState(false);
  const [form, setForm] = useState<ProspectoManual | null>(null);
  const [errorForm, setErrorForm] = useState('');
  const [guardandoForm, setGuardandoForm] = useState(false);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');

  const prospectos = useMemo(() => datos?.prospectos ?? [], [datos]);
  const segmentos = datos?.analisis?.segmentos ?? [];
  // El buscador recorta la lista antes de los filtros de columna; los filtros y el orden siguen funcionando encima.
  const prospectosBuscados = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return prospectos;
    return prospectos.filter((p) => sinTildes([p.empresa, p.contacto, p.cargo, p.email, p.telefono, p.ciudad, p.segmento, p.motivo, p.nota].filter(Boolean).join(' ')).includes(q));
  }, [prospectos, busqueda]);

  const tablaRef = useResizableColumns('marketing-prospectos');
  const columnPrefs = useColumnPreferences('marketing-prospectos', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const cf = useColumnFilters<MarketingProspecto>(
    prospectosBuscados,
    [
      { key: 'empresa', etiqueta: 'Empresa', tipo: 'texto', getValue: (p) => `${p.empresa} ${p.contacto || ''}` },
      { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADOS, etiquetasConocidas: Object.fromEntries(Object.entries(ESTADOS).map(([k, v]) => [k, v.texto])), getValues: (p) => ({ valor: p.estado, etiqueta: estadoDe(p.estado).texto }) },
      { key: 'segmento', etiqueta: 'Segmento', tipo: 'valores', getValues: (p) => ({ valor: p.segmento || '', etiqueta: p.segmento || 'Sin segmento' }) },
      { key: 'encaje', etiqueta: 'Encaje', tipo: 'numero', getValue: (p) => p.encaje, formato: (n) => `${n}%` },
      { key: 'motivo', etiqueta: 'Por qué encaja', tipo: 'texto', getValue: (p) => p.motivo || p.nota || '' },
      { key: 'contacto', etiqueta: 'Contacto', tipo: 'texto', getValue: (p) => contactoDe(p) },
      { key: 'ciudad', etiqueta: 'Ciudad', tipo: 'texto', getValue: (p) => p.ciudad || '' },
      { key: 'origen', etiqueta: 'Origen', tipo: 'valores', getValues: (p) => ({ valor: p.origen, etiqueta: ORIGENES[p.origen] ?? p.origen }) },
      { key: 'fecha', etiqueta: 'Sugerido', tipo: 'fecha', getValue: (p) => p.createdAt },
    ],
    { inicial: { estado: filtroDeValores(['PROPUESTO']) } },
  );
  const { filas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      empresa: (p) => p.empresa,
      estado: (p) => ORDEN_ESTADOS.indexOf(p.estado),
      segmento: (p) => p.segmento || '',
      encaje: (p) => p.encaje ?? -1,
      motivo: (p) => p.motivo || '',
      contacto: (p) => contactoDe(p),
      ciudad: (p) => p.ciudad || '',
      origen: (p) => p.origen,
      fecha: (p) => new Date(p.createdAt).getTime(),
    },
    'encaje',
    'desc',
  );

  const aplicar = (r: MarketingProspectosRespuesta) => {
    setDatos(r);
    // Solo pueden seguir elegidos los que siguen por revisar.
    setElegidos((v) => new Set([...v].filter((id) => r.prospectos.some((p) => p.id === id && p.estado === 'PROPUESTO'))));
  };

  const cargar = () => {
    setCargando(true);
    Promise.all([listarProspectos(), getIcp()])
      .then(([r, icp]) => {
        aplicar(r);
        setIcpDefinido(icp.definido);
      })
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudieron cargar los prospectos.'))
      .finally(() => setCargando(false));
  };
  useEffect(cargar, []);

  const buscar = async () => {
    setBuscando(true);
    setError('');
    setAviso('');
    try {
      const r = await descubrirProspectos();
      aplicar(r);
      setAviso(r.nuevos ? `Encontré ${plural(r.nuevos, 'prospecto nuevo', 'prospectos nuevos')} en tu Directorio. ${r.nuevos === 1 ? 'Revísalo y pásalo' : 'Revísalos y pasa'} a Ventas ${r.nuevos === 1 ? 'si te sirve' : 'los que te sirvan'}.` : 'No encontré prospectos nuevos en tu Directorio. Mira los segmentos sugeridos para buscar a mano y agrégalos.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo buscar prospectos. Inténtalo de nuevo.');
    } finally {
      setBuscando(false);
    }
  };

  const pasarAVentas = async () => {
    setConfirmar(false);
    setPasando(true);
    setError('');
    setAviso('');
    try {
      const r = await aprobarProspectos([...elegidos]);
      aplicar(r);
      setElegidos(new Set());
      const duplicados = (r.resultado ?? []).filter((x) => x.estado === 'DUPLICADO').length;
      const fallidos = (r.resultado ?? []).filter((x) => x.estado === 'PROPUESTO').length;
      setAviso(
        [
          r.creados ? `${r.creados} ${r.creados === 1 ? 'pasó' : 'pasaron'} a Ventas › Posibles clientes, sin asignar.` : '',
          duplicados ? `${duplicados} ${duplicados === 1 ? 'ya estaba' : 'ya estaban'} en Ventas: no se repitieron (mira «Ya estaba en Ventas»).` : '',
          fallidos ? `${fallidos} no se ${fallidos === 1 ? 'pudo pasar' : 'pudieron pasar'}; inténtalo de nuevo.` : '',
        ].filter(Boolean).join(' ') || 'No había prospectos por pasar.',
      );
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo pasar los prospectos a Ventas. Inténtalo de nuevo.');
    } finally {
      setPasando(false);
    }
  };

  const accion = (fn: () => Promise<MarketingProspectosRespuesta>, falla: string) => {
    setError('');
    fn().then(aplicar).catch((err: any) => setError(err.response?.data?.message || falla));
  };

  const guardarManual = async () => {
    if (!form) return;
    setGuardandoForm(true);
    setErrorForm('');
    try {
      const limpio = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, (v || '').trim() || undefined])) as unknown as ProspectoManual;
      const r = await agregarProspecto(limpio);
      aplicar(r);
      setForm(null);
      setAviso(`«${limpio.empresa}» quedó en la lista, por revisar.`);
    } catch (err: any) {
      const m = err.response?.data?.message;
      setErrorForm(Array.isArray(m) ? m[0] : m || 'No se pudo agregar el prospecto.');
    } finally {
      setGuardandoForm(false);
    }
  };

  const porRevisarVisibles = filas.filter((p) => p.estado === 'PROPUESTO');
  const todosElegidos = porRevisarVisibles.length > 0 && porRevisarVisibles.every((p) => elegidos.has(p.id));
  const alternar = (id: number) => setElegidos((v) => { const n = new Set(v); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const alternarTodos = () => setElegidos(todosElegidos ? new Set() : new Set(porRevisarVisibles.map((p) => p.id)));

  const campo = (k: keyof ProspectoManual, etiqueta: string, tipo = 'text', placeholder = '') => (
    <div className="form-group">
      <label htmlFor={`prospecto-${k}`}>{etiqueta}</label>
      <input
        id={`prospecto-${k}`}
        type={tipo}
        value={form?.[k] || ''}
        placeholder={placeholder}
        onChange={(e) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f))}
      />
    </div>
  );

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Marketing"
        title="Prospectos"
        description="Empresas de tu Directorio que se parecen a tu cliente ideal y hoy no son clientes. Tú decides cuáles pasan a Ventas como posibles clientes."
        actions={
          <>
            <button type="button" className="btn-secondary" onClick={() => { setErrorForm(''); setForm({ ...FORM_VACIO }); }}>
              + Agregar a mano
            </button>
            <button type="button" className="auth-btn" onClick={buscar} disabled={buscando || !icpDefinido}>
              <Sparkles size={16} /> {buscando ? 'Buscando...' : 'Buscar prospectos'}
            </button>
          </>
        }
      />
      <ErrorAviso mensaje={error} />
      {aviso && (
        <div className="marketing-exito" role="status">
          <span>✅</span>
          <span>{aviso}</span>
        </div>
      )}
      {buscando && <MarketingProgreso texto="Comparando tu Directorio con tu cliente ideal..." />}
      {pasando && <MarketingProgreso texto="Pasando los prospectos a Ventas y revisando que no se repitan..." />}

      {!cargando && !icpDefinido && (
        <section className="marketing-panel">
          <div className="marketing-panel-titulo">
            <h3><Target size={18} /> Primero, tu cliente ideal</h3>
            <button type="button" className="auth-btn" onClick={() => navigate('/marketing/configuracion?tab=cliente-ideal')}>Definir cliente ideal</button>
          </div>
          <p className="marketing-nota">Para buscar prospectos el agente necesita saber a quién le conviene venderle a tu empresa: tipo de negocio, zona, tamaño y quién decide.</p>
        </section>
      )}

      {segmentos.length > 0 && (
        // Plegable: con prospectos por revisar, la tabla es lo principal y los segmentos quedan cerrados.
        <details className="marketing-panel mkt-segmentos-panel" open={!prospectos.some((p) => p.estado === 'PROPUESTO')}>
          <summary className="marketing-panel-titulo">
            <h3><Target size={18} /> Segmentos sugeridos ({segmentos.length})</h3>
            <span className="marketing-nota">
              {datos?.analisis?.conIa ? 'Propuestos por la IA' : 'Armados con tu perfil (sin IA)'} · {fechaMarketing(datos!.analisis!.generadoEn)}
            </span>
          </summary>
          {datos?.analisis?.resumen && <p className="marketing-nota" style={{ marginBottom: 12 }}>{datos.analisis.resumen}</p>}
          <div className="mkt-segmentos">
            {segmentos.map((s) => (
              <article key={s.nombre} className="mkt-segmento">
                <h4>{s.nombre} <span className="mkt-segmento-n">{s.candidatos} {s.candidatos === 1 ? 'nuevo' : 'nuevos'} en este análisis</span></h4>
                <p><strong>Cómo reconocerlos:</strong> {s.criterio}</p>
                {s.porque && <p><strong>Por qué:</strong> {s.porque}</p>}
                {s.mensaje && <p><strong>Primer mensaje:</strong> {s.mensaje}</p>}
                {s.dondeBuscar.length > 0 && (
                  <details>
                    <summary><strong>Dónde buscar más (a mano)</strong></summary>
                    <ul>{s.dondeBuscar.map((d) => <li key={d}>{d}</li>)}</ul>
                  </details>
                )}
              </article>
            ))}
          </div>
        </details>
      )}

      {cargando ? (
        <div className="loading-state">Cargando prospectos...</div>
      ) : prospectos.length === 0 ? (
        <div className="admin-section">
          <div className="empty-state">
            {icpDefinido ? 'Todavía no hay prospectos. Pulsa «Buscar prospectos» o agrega uno a mano.' : 'Define tu cliente ideal para empezar.'}
          </div>
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <div className="filter-bar-fields">
              <button type="button" className="auth-btn" disabled={!elegidos.size || pasando} onClick={() => setConfirmar(true)}>
                Pasar a Ventas{elegidos.size ? ` (${elegidos.size})` : ''}
              </button>
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por empresa, contacto, ciudad o segmento..." className="filtro-buscar" aria-label="Buscar prospectos" />
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu
                columns={COLUMNAS}
                visible={columnPrefs.visible}
                pinned={columnPrefs.pinned}
                maxPinned={columnPrefs.maxPinned}
                fixedLabel="Empresa"
                onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
              />
              <ClearFiltersButton onClear={() => { cf.limpiar(); setBusqueda(''); }} disabled={!cf.hayFiltros && !busqueda} />
              <ExportTableButton
                titulo="Prospectos de marketing"
                columns={COLUMNAS_EXPORTAR}
                defaultKeys={['empresa', ...visibles]}
                rows={filas}
                getValue={(p, key) => {
                  switch (key) {
                    case 'empresa': return p.empresa;
                    case 'estado': return estadoDe(p.estado).texto;
                    case 'segmento': return p.segmento || '';
                    case 'encaje': return p.encaje != null ? `${p.encaje}%` : '';
                    case 'motivo': return p.motivo || p.nota || '';
                    case 'contacto': return contactoDe(p);
                    case 'ciudad': return p.ciudad || '';
                    case 'origen': return ORIGENES[p.origen] ?? p.origen;
                    case 'detalle': return p.detalleEstado || '';
                    default: return fechaMarketing(p.createdAt);
                  }
                }}
              />
            </div>
          </div>
          <ChipsFiltros cf={cf} />
          <div className="admin-section">
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table mkt-prospectos-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                <thead>
                  <tr>
                    <th className="col-check">
                      <input type="checkbox" aria-label="Elegir todos los que están por revisar" checked={todosElegidos} onChange={alternarTodos} disabled={!porRevisarVisibles.length} />
                    </th>
                    <th {...thProps('empresa')}>Empresa <ColumnFilter cf={cf} col="empresa" orden={ordenDe('empresa')} /></th>
                    {visibles.map((k) => (
                      <th key={k} {...thProps(k)} style={k === 'motivo' ? { width: 360 } : undefined}>
                        {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} />
                      </th>
                    ))}
                    <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filas.length === 0 && (
                    <FilaSinResultados columnas={3 + visibles.length} mensaje="No hay prospectos que coincidan con los filtros." onLimpiar={() => { cf.limpiar(); setBusqueda(''); }} />
                  )}
                  {filas.map((p) => (
                    <tr key={p.id}>
                      <td className="col-check">
                        {p.estado === 'PROPUESTO' && (
                          <input type="checkbox" aria-label={`Elegir ${p.empresa}`} checked={elegidos.has(p.id)} onChange={() => alternar(p.id)} />
                        )}
                      </td>
                      <td>
                        <strong>{p.empresa}</strong>
                        {p.detalleEstado && <div style={{ fontSize: '0.8rem', color: '#64748b' }}>{p.detalleEstado}</div>}
                      </td>
                      {visibles.map((k) => (
                        <td key={k}>
                          {k === 'estado' ? <span className={`status-badge marketing-estado marketing-estado--${estadoDe(p.estado).clase}`}>{estadoDe(p.estado).texto}</span>
                            : k === 'segmento' ? (p.segmento || '—')
                            : k === 'encaje' ? (p.encaje != null ? `${p.encaje}%` : '—')
                            : k === 'motivo' ? <span style={{ fontSize: '0.85rem' }}>{p.motivo || p.nota || '—'}</span>
                            : k === 'contacto' ? (contactoDe(p) || <span className="marketing-nota">Sin datos de contacto</span>)
                            : k === 'ciudad' ? (p.ciudad || '—')
                            : k === 'origen' ? (ORIGENES[p.origen] ?? p.origen)
                            : fechaMarketing(p.createdAt)}
                        </td>
                      ))}
                      <td className="col-acciones">
                        <RowActionsMenu
                          actions={[
                            {
                              label: 'Descartar',
                              hint: 'No encaja: sale de la lista por revisar.',
                              disabled: p.estado !== 'PROPUESTO',
                              onClick: () => accion(() => descartarProspecto(p.id), 'No se pudo descartar el prospecto.'),
                            },
                            {
                              label: 'Volver a revisar',
                              hint: 'Lo devuelve a «Por revisar».',
                              disabled: p.estado !== 'DESCARTADO',
                              onClick: () => accion(() => recuperarProspecto(p.id), 'No se pudo recuperar el prospecto.'),
                            },
                            ...(puedeIr('/ventas/leads') ? [{
                              label: 'Ver en Posibles clientes',
                              hint: 'Abre la bandeja de Ventas.',
                              disabled: !p.leadId,
                              onClick: () => navigate('/ventas/leads'),
                            }] : []),
                          ]}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {confirmar && (
        <ConfirmDialog
          title="Pasar a Ventas"
          confirmLabel={`Pasar ${elegidos.size}`}
          message={
            <ul className="marketing-confirmar">
              <li>{elegidos.size === 1 ? 'Se crea 1 posible cliente' : `Se crean ${elegidos.size} posibles clientes`} en Ventas, sin asignar, con el motivo por el que encajan.</li>
              <li>Antes se revisa que no estén ya en Ventas (mismo correo, teléfono o nombre muy parecido): esos no se repiten.</li>
              <li>Ventas recibe un solo aviso con el total. No se envía nada a los prospectos.</li>
            </ul>
          }
          onConfirm={pasarAVentas}
          onCancel={() => setConfirmar(false)}
        />
      )}

      {form && (
        <FormModal
          title="Agregar prospecto"
          descripcion="Una empresa que encontraste por tu cuenta (feria, gremio, referido). Queda por revisar hasta que la pases a Ventas."
          onClose={() => setForm(null)}
          onSubmit={guardarManual}
          submitLabel="Agregar"
          saving={guardandoForm}
          error={errorForm}
          tamano="md"
          faltan={form.empresa.trim().length < 2 ? [{ id: 'prospecto-empresa', etiqueta: 'Empresa' }] : []}
        >
          {campo('empresa', 'Empresa o persona *', 'text', 'Ej. EJEMPLO Condominio Las Palmas')}
          <div className="form-row">
            {campo('contacto', 'Persona de contacto')}
            {campo('cargo', 'Cargo')}
          </div>
          <div className="form-row">
            {campo('telefono', 'Teléfono', 'tel')}
            {campo('email', 'Correo', 'email')}
          </div>
          <div className="form-row">
            {campo('ciudad', 'Ciudad')}
            <div className="form-group">
              <label htmlFor="prospecto-segmento">Segmento</label>
              <input
                id="prospecto-segmento"
                list="prospecto-segmentos"
                value={form.segmento || ''}
                onChange={(e) => setForm((f) => (f ? { ...f, segmento: e.target.value } : f))}
              />
              <datalist id="prospecto-segmentos">
                {segmentos.map((s) => <option key={s.nombre} value={s.nombre} />)}
              </datalist>
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="prospecto-nota">Nota</label>
            <textarea id="prospecto-nota" className="form-textarea" rows={2} value={form.nota || ''} onChange={(e) => setForm((f) => (f ? { ...f, nota: e.target.value } : f))} />
          </div>
        </FormModal>
      )}
    </div>
  );
}

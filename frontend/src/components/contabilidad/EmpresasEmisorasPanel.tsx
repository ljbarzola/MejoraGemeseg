import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ArchivoInput from './ArchivoInput';
import SelectPropio from './SelectPropio';
import { Building2, Image as ImageIcon, KeyRound, Pencil, Plus, Power, PowerOff, ShieldCheck, Trash2 } from 'lucide-react';
import ConfirmDialog from '../common/ConfirmDialog';
import ErrorBanner from '../common/ErrorBanner';
import FormModal from '../common/FormModal';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ExportTableButton from '../common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import {
  activarEmisor, actualizarEmisor, crearEmisor, getEmisores, quitarCertificadoEmisor, quitarLogoEmisor, recargarEmisores,
  subirCertificadoEmisor, subirLogoEmisor, type Emisor, type EmisorForm,
} from '../../services/contabilidad-empresas.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';

const PILARES = [
  { key: '', label: 'Sin línea de servicio' },
  { key: 'GEMESEG', label: 'Gemeseg · Seguridad Física' },
  { key: 'MEGAMONT', label: 'Megamont · Monitoreo' },
  { key: 'ADASMEG', label: 'Adasmeg · Soluciones Tecnológicas' },
];
const PILAR_CORTO: Record<string, string> = { GEMESEG: 'Gemeseg', MEGAMONT: 'Megamont', ADASMEG: 'Adasmeg' };
const pad = (n: number) => String(n).padStart(9, '0');
const proxima = (e: Emisor) => `${e.establecimiento}-${e.puntoEmision}-${pad(e.siguienteSecuencial)}`;

const COLUMNAS_EXPORTAR = [
  { key: 'empresa', label: 'Empresa' }, { key: 'razon', label: 'Razón social' }, { key: 'pilar', label: 'Línea de servicio' }, { key: 'ruc', label: 'RUC' },
  { key: 'proxima', label: 'Próxima factura' }, { key: 'certificado', label: 'Certificado' }, { key: 'docs', label: 'Documentos' }, { key: 'estado', label: 'Estado' },
];

const COLUMNAS_TABLA = [
  { key: 'pilar', label: 'Línea de servicio' }, { key: 'ruc', label: 'RUC' }, { key: 'proxima', label: 'Próxima factura' },
  { key: 'certificado', label: 'Certificado' }, { key: 'docs', label: 'Documentos' }, { key: 'estado', label: 'Estado' },
];
const COLUMNAS_POR_DEFECTO = ['pilar', 'ruc', 'proxima', 'certificado', 'estado'];
const ANCHO_COL: Record<string, number> = { pilar: 125, ruc: 140, proxima: 175, certificado: 185, docs: 120, estado: 130 };

const badge = (texto: string, color: string) => (
  <span className="status-badge" style={{ background: `${color}1f`, color }}>{texto}</span>
);

/** Estado del certificado de una empresa para la tabla. */
function estadoCert(e: Emisor): { texto: string; color: string; clave: string } {
  const c = e.certificado;
  if (!c) return { texto: 'Sin certificado', color: '#b7791f', clave: 'SIN' };
  if (c.vencido) return { texto: 'Vencido', color: '#c53030', clave: 'VENCIDO' };
  const dias = c.venceEl ? Math.floor((new Date(c.venceEl).getTime() - Date.now()) / 86_400_000) : 999;
  if (dias <= 30) return { texto: `Vence en ${dias} día${dias === 1 ? '' : 's'}`, color: '#b7791f', clave: 'POR_VENCER' };
  return { texto: `Vigente hasta ${textoDia(c.venceEl)}`, color: '#2f855a', clave: 'VIGENTE' };
}

/**
 * Configuración → Empresas: las empresas que emiten documentos (Gemeseg, Megamont, Adasmeg…). Cada una tiene su RUC, su
 * numeración ante el SRI, su certificado de firma (.p12) y su logo, pero viven en la misma cuenta. Se crean, editan y
 * desactivan; no se borran si ya tienen documentos.
 */
export default function EmpresasEmisorasPanel() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const [lista, setLista] = useState<Emisor[] | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<Emisor | 'nueva' | null>(null);
  const [certDe, setCertDe] = useState<Emisor | null>(null);
  const [logoDe, setLogoDe] = useState<Emisor | null>(null);
  const [desactivando, setDesactivando] = useState<Emisor | null>(null);

  const cargar = useCallback(() => {
    getEmisores()
      .then((d) => { setLista(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las empresas. Inténtalo de nuevo.')));
  }, []);
  useEffect(cargar, [cargar]);
  // Lo que cambia aquí lo ven al instante el filtro de arriba y los formularios.
  const cambio = () => { cargar(); recargarEmisores(); };

  const cf = useColumnFilters<Emisor>(lista ?? [], [
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'texto', getValue: (e) => `${e.nombre} ${e.razonSocial}` },
    { key: 'pilar', etiqueta: 'Línea de servicio', tipo: 'valores', vacio: 'Sin línea', getValues: (e) => (e.pilar ? { valor: e.pilar, etiqueta: PILAR_CORTO[e.pilar] ?? e.pilar } : null) },
    { key: 'ruc', etiqueta: 'RUC', tipo: 'texto', getValue: (e) => e.ruc },
    { key: 'proxima', etiqueta: 'Próxima factura', tipo: 'texto', getValue: (e) => proxima(e) },
    { key: 'certificado', etiqueta: 'Certificado', tipo: 'valores', getValues: (e) => ({ valor: estadoCert(e).clave, etiqueta: estadoCert(e).texto.replace(/ hasta .*/, '').replace(/Vence en .*/, 'Vence pronto') }) },
    { key: 'docs', etiqueta: 'Documentos', tipo: 'numero', getValue: (e) => e.nDocumentos },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', getValues: (e) => ({ valor: e.activo ? 'ACTIVA' : 'INACTIVA', etiqueta: e.activo ? 'Activa' : 'Desactivada' }) },
  ]);
  const columnPrefs = useColumnPreferences('contabilidad-empresas', COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_TABLA.some((c) => c.key === k));
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-empresas', ['empresa', ...visibles, 'acciones']);

  async function alternar(e: Emisor, activo: boolean) {
    try {
      await activarEmisor(e.id, activo);
      showToast(activo ? `${e.nombre} activada` : `${e.nombre} desactivada`, 'success');
      setError('');
      cambio();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo cambiar el estado de la empresa. Inténtalo de nuevo.'));
    } finally {
      setDesactivando(null);
    }
  }

  const accionesDe = (e: Emisor): RowAction[] => {
    const a: RowAction[] = [
      { label: 'Editar datos y numeración', icon: <Pencil size={14} />, onClick: () => setEditando(e) },
      { label: 'Certificado de firma (.p12)', icon: <KeyRound size={14} />, onClick: () => setCertDe(e) },
      { label: 'Logo', icon: <ImageIcon size={14} />, onClick: () => setLogoDe(e) },
    ];
    if (e.activo) a.push({ label: 'Desactivar', icon: <PowerOff size={14} />, danger: true, onClick: () => setDesactivando(e), hint: 'Deja de aparecer al crear documentos; lo ya emitido se conserva' });
    else a.push({ label: 'Activar', icon: <Power size={14} />, onClick: () => alternar(e, true) });
    return a;
  };

  return (
    <div style={{ marginTop: 16 }}>
      <ErrorBanner mensaje={error} />
      <p style={{ margin: '0 0 12px', color: '#718096', fontSize: 14, maxWidth: 780 }}>
        Las empresas que emiten documentos. Cada una lleva su RUC, su numeración ante el SRI, su certificado y su logo. Facturas, notas de crédito,
        retenciones, cobros, gastos, caja chica, bancos, pagos de custodia y rol de pago son de <strong>una</strong> empresa; todas las personas con
        Contabilidad ven todas. Aquí se ven siempre todas las empresas; el filtro «Empresas» está en las demás pantallas de Contabilidad y decide cuáles se ven en sus listas y reportes.
      </p>
      <div className="filter-bar">
        <div className="filter-bar-fields" />
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={COLUMNAS_TABLA} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Empresa" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          <ExportTableButton
            titulo="Empresas emisoras"
            columns={COLUMNAS_EXPORTAR} defaultKeys={COLUMNAS_EXPORTAR.map((c) => c.key)} rows={cf.filas}
            getValue={(e, k) => {
              switch (k) {
                case 'empresa': return e.nombre;
                case 'razon': return e.razonSocial;
                case 'pilar': return e.pilar ? PILAR_CORTO[e.pilar] ?? e.pilar : '';
                case 'ruc': return e.ruc;
                case 'proxima': return proxima(e);
                case 'certificado': return estadoCert(e).texto;
                case 'docs': return e.nDocumentos;
                default: return e.activo ? 'Activa' : 'Desactivada';
              }
            }}
            disabled={!lista || lista.length === 0}
          />
          {puedeEscribir && (
            <button className="auth-btn" onClick={() => setEditando('nueva')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Plus size={16} /> Nueva empresa
            </button>
          )}
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {!lista ? (
          <div className="loading-state">Cargando empresas...</div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas emisoras-tabla" ref={refTarjetas}>
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 235 }}>Empresa <ColumnFilter cf={cf} col="empresa" orden={cf.ordenDe('empresa')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO_COL[k], textAlign: k === 'docs' ? 'right' : undefined }}>
                      {COLUMNAS_TABLA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  {puedeEscribir && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 1 + (puedeEscribir ? 1 : 0)} mensaje="No hay empresas que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
                )}
                {cf.filas.map((e) => {
                  const c = estadoCert(e);
                  return (
                    <tr key={e.id} style={e.activo ? undefined : { opacity: 0.6 }}>
                      <td>
                        <span className="truncate" title={e.razonSocial || e.nombre} style={{ fontWeight: 600 }}>
                          <Building2 size={13} style={{ verticalAlign: -2, marginRight: 4, color: '#718096' }} />{e.nombre}
                        </span>
                        {e.esPrincipal && <span style={{ marginLeft: 6 }}>{badge('Principal', '#2b6cb0')}</span>}
                        {!e.completa && e.activo && <div style={{ fontSize: 11.5, color: '#b7791f' }} title={`Falta: ${e.faltan.join(', ')}`}>Faltan datos para el SRI: {e.faltan.join(', ')}</div>}
                      </td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'pilar': return <td key={k}>{e.pilar ? PILAR_CORTO[e.pilar] ?? e.pilar : '—'}</td>;
                          case 'ruc': return <td key={k} style={{ fontFamily: 'monospace' }}>{e.ruc || '—'}</td>;
                          case 'proxima': return <td key={k} style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{proxima(e)}</td>;
                          case 'certificado': return <td key={k} title={e.certificado?.titular ?? undefined}>{badge(c.texto, c.color)}</td>;
                          case 'docs': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace' }}>{e.nDocumentos}</td>;
                          case 'estado': return <td key={k}>{badge(e.activo ? 'Activa' : 'Desactivada', e.activo ? '#2f855a' : '#718096')}</td>;
                          default: return null;
                        }
                      })}
                      {puedeEscribir && <td className="col-acciones"><RowActionsMenu actions={accionesDe(e)} /></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="dash-aviso" role="status" style={{ marginTop: 12 }}>
        <span>
          <ShieldCheck size={14} style={{ verticalAlign: -2 }} /> <strong>Ambiente de pruebas.</strong> Los envíos al SRI son solo de prueba; cada empresa firma con su propio certificado.
          Una empresa con documentos emitidos no se borra: se desactiva. Su RUC y su numeración no se pueden bajar de lo ya emitido.
        </span>
      </div>

      {editando && (
        <EmisorFormModal
          emisor={editando === 'nueva' ? null : editando}
          onClose={() => setEditando(null)}
          onGuardado={(nombre) => { setEditando(null); showToast(editando === 'nueva' ? `Empresa ${nombre} creada` : 'Empresa guardada', 'success'); cambio(); }}
        />
      )}
      {certDe && <CertificadoModal emisor={certDe} onClose={() => setCertDe(null)} onCambio={cambio} />}
      {logoDe && <LogoModal emisor={logoDe} onClose={() => setLogoDe(null)} onCambio={cambio} />}
      {desactivando && (
        <ConfirmDialog
          title="Desactivar empresa"
          message={`«${desactivando.nombre}» dejará de aparecer al crear facturas, gastos, pagos y demás. Lo que ya emitió se conserva y se sigue viendo. Puedes activarla de nuevo cuando quieras.`}
          confirmLabel="Desactivar"
          danger
          onConfirm={() => alternar(desactivando, false)}
          onCancel={() => setDesactivando(null)}
        />
      )}
    </div>
  );
}

// ───────────── Alta y edición ─────────────

function EmisorFormModal({ emisor, onClose, onGuardado }: { emisor: Emisor | null; onClose: () => void; onGuardado: (nombre: string) => void }) {
  const e = emisor;
  const [v, setV] = useState({
    nombre: e?.nombre ?? '', nombreCorto: e?.nombreCorto ?? '', pilar: e?.pilar ?? '', razonSocial: e?.razonSocial ?? '', nombreComercial: e?.nombreComercial ?? '', ruc: e?.ruc ?? '',
    dirMatriz: e?.dirMatriz ?? '', dirEstablecimiento: e?.dirEstablecimiento ?? '', obligadoContabilidad: e?.obligadoContabilidad ?? false,
    contribuyenteEspecial: e?.contribuyenteEspecial ?? '', contribuyenteRimpe: e?.contribuyenteRimpe ?? '', agenteRetencion: e?.agenteRetencion ?? '',
    establecimiento: e?.establecimiento ?? '001', puntoEmision: e?.puntoEmision ?? '001', siguienteSecuencial: String(e?.siguienteSecuencial ?? 1),
    siguienteNotaCredito: String(e?.siguienteNotaCredito ?? 1), retEstablecimiento: e?.retEstablecimiento ?? '001', retPuntoEmision: e?.retPuntoEmision ?? '001',
    siguienteRetencion: String(e?.siguienteRetencion ?? 1), diasCredito: String(e?.diasCredito ?? 30),
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const campo = (k: keyof typeof v) => (ev: { target: { value: string } }) => setV((x) => ({ ...x, [k]: ev.target.value }));
  const tres = (k: 'establecimiento' | 'puntoEmision' | 'retEstablecimiento' | 'retPuntoEmision') => (ev: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: ev.target.value.replace(/\D/g, '').slice(0, 3) }));
  const entero = (k: 'siguienteSecuencial' | 'siguienteNotaCredito' | 'siguienteRetencion' | 'diasCredito') => (ev: { target: { value: string } }) =>
    setV((x) => ({ ...x, [k]: ev.target.value.replace(/\D/g, '').slice(0, 9) }));
  const conDocs = (e?.nDocumentos ?? 0) > 0;

  async function guardar() {
    setError('');
    if (!v.nombre.trim()) { setError('Escribe el nombre de la empresa (como lo verán en las listas, por ejemplo «Gemeseg»).'); return; }
    if (v.ruc && !/^\d{13}$/.test(v.ruc.trim())) { setError('El RUC tiene 13 dígitos.'); return; }
    for (const [k, t] of [['establecimiento', 'El establecimiento'], ['puntoEmision', 'El punto de emisión'], ['retEstablecimiento', 'El establecimiento de las retenciones'], ['retPuntoEmision', 'El punto de emisión de las retenciones']] as const) {
      if (!/^\d{3}$/.test(v[k])) { setError(`${t} lleva 3 dígitos (por ejemplo 001).`); return; }
    }
    for (const [k, t] of [['siguienteSecuencial', 'La próxima factura'], ['siguienteNotaCredito', 'La próxima nota de crédito'], ['siguienteRetencion', 'La próxima retención']] as const) {
      if (!(Number(v[k]) >= 1)) { setError(`${t} debe ser un número desde 1.`); return; }
    }
    const body: EmisorForm = {
      nombre: v.nombre.trim(), nombreCorto: v.nombreCorto.trim(), pilar: v.pilar || null, razonSocial: v.razonSocial.trim(), nombreComercial: v.nombreComercial.trim(), ruc: v.ruc.trim(),
      dirMatriz: v.dirMatriz.trim(), dirEstablecimiento: v.dirEstablecimiento.trim(), obligadoContabilidad: v.obligadoContabilidad,
      contribuyenteEspecial: v.contribuyenteEspecial, contribuyenteRimpe: v.contribuyenteRimpe, agenteRetencion: v.agenteRetencion,
      establecimiento: v.establecimiento, puntoEmision: v.puntoEmision, siguienteSecuencial: Number(v.siguienteSecuencial),
      siguienteNotaCredito: Number(v.siguienteNotaCredito), retEstablecimiento: v.retEstablecimiento, retPuntoEmision: v.retPuntoEmision,
      siguienteRetencion: Number(v.siguienteRetencion), diasCredito: Number(v.diasCredito) || 0,
    };
    setGuardando(true);
    try {
      if (e) await actualizarEmisor(e.id, body); else await crearEmisor(body);
      onGuardado(v.nombre.trim());
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo guardar la empresa. Revisa los datos e inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title={e ? `Editar ${e.nombre}` : 'Nueva empresa'}
      descripcion="Escribe los datos tal como constan en el RUC: el SRI rechaza el comprobante si no coinciden."
      onClose={onClose}
      onSubmit={guardar}
      saving={guardando}
      error={error}
      tamano="lg"
    >
      <div className="form-row">
        <div className="form-group">
          <label>Nombre en las listas *</label>
          <input value={v.nombre} onChange={campo('nombre')} maxLength={80} placeholder="Gemeseg" />
        </div>
        <div className="form-group">
          <label>Línea de servicio</label>
          <SelectPropio value={v.pilar} onChange={campo('pilar')}>
            {PILARES.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </SelectPropio>
          <small style={{ color: '#718096' }}>Con esto se propone la empresa al facturar contratos y cotizaciones de esa línea.</small>
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Nombre corto</label>
          <input value={v.nombreCorto} onChange={campo('nombreCorto')} maxLength={20} placeholder="Megamont" />
          <small style={{ color: '#718096' }}>Opcional. Es el que se ve en la columna «Empresa» de las tablas; si lo dejas vacío se usa el nombre completo.</small>
        </div>
      </div>
      <div className="form-row">
        <div className="form-group" style={{ flex: 2 }}>
          <label>Razón social</label>
          <input value={v.razonSocial} onChange={campo('razonSocial')} maxLength={300} />
        </div>
        <div className="form-group">
          <label>RUC</label>
          <input value={v.ruc} onChange={(ev) => setV((x) => ({ ...x, ruc: ev.target.value.replace(/\D/g, '').slice(0, 13) }))} inputMode="numeric" placeholder="1790000000001"
            style={{ fontFamily: 'monospace' }} disabled={conDocs} title={conDocs ? 'Ya tiene facturas emitidas: el RUC no se cambia' : undefined} />
        </div>
      </div>
      <div className="form-group">
        <label>Nombre comercial</label>
        <input value={v.nombreComercial} onChange={campo('nombreComercial')} maxLength={300} />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Dirección de la matriz</label>
          <input value={v.dirMatriz} onChange={campo('dirMatriz')} maxLength={300} />
        </div>
        <div className="form-group">
          <label>Dirección del establecimiento</label>
          <input value={v.dirEstablecimiento} onChange={campo('dirEstablecimiento')} maxLength={300} placeholder="Si es la misma, déjalo vacío" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Obligado a llevar contabilidad</label>
          <SelectPropio value={v.obligadoContabilidad ? 'si' : 'no'} onChange={(ev) => setV((x) => ({ ...x, obligadoContabilidad: ev.target.value === 'si' }))}>
            <option value="no">No</option>
            <option value="si">Sí</option>
          </SelectPropio>
        </div>
        <div className="form-group">
          <label>Contribuyente especial (resolución)</label>
          <input value={v.contribuyenteEspecial} onChange={(ev) => setV((x) => ({ ...x, contribuyenteEspecial: ev.target.value.replace(/\D/g, '').slice(0, 13) }))} inputMode="numeric" placeholder="Vacío si no lo es" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Régimen</label>
          <SelectPropio value={v.contribuyenteRimpe} onChange={campo('contribuyenteRimpe')}>
            <option value="">General</option>
            <option value="CONTRIBUYENTE RÉGIMEN RIMPE">Contribuyente régimen RIMPE</option>
            <option value="CONTRIBUYENTE NEGOCIO POPULAR - RÉGIMEN RIMPE">Negocio popular - régimen RIMPE</option>
          </SelectPropio>
        </div>
        <div className="form-group">
          <label>Agente de retención (resolución)</label>
          <input value={v.agenteRetencion} onChange={(ev) => setV((x) => ({ ...x, agenteRetencion: ev.target.value.replace(/\D/g, '').slice(0, 8) }))} inputMode="numeric" placeholder="Vacío si no lo es" />
        </div>
      </div>

      <h4 style={{ margin: '14px 0 4px', fontSize: 13, color: '#4a5568' }}>Numeración propia de esta empresa</h4>
      <p style={{ margin: '0 0 8px', fontSize: 12.5, color: '#718096' }}>
        Formato del SRI: establecimiento – punto de emisión – secuencial. Cada empresa lleva sus contadores; el «siguiente» no puede bajar de lo que ya emitió.
      </p>
      <div className="form-row">
        <div className="form-group"><label>Establecimiento</label><input value={v.establecimiento} onChange={tres('establecimiento')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
        <div className="form-group"><label>Punto de emisión</label><input value={v.puntoEmision} onChange={tres('puntoEmision')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
        <div className="form-group"><label>Próxima factura</label><input value={v.siguienteSecuencial} onChange={entero('siguienteSecuencial')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
        <div className="form-group"><label>Próxima nota de crédito</label><input value={v.siguienteNotaCredito} onChange={entero('siguienteNotaCredito')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
      </div>
      <div className="form-row">
        <div className="form-group"><label>Retenciones: establecimiento</label><input value={v.retEstablecimiento} onChange={tres('retEstablecimiento')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
        <div className="form-group"><label>Retenciones: punto de emisión</label><input value={v.retPuntoEmision} onChange={tres('retPuntoEmision')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
        <div className="form-group"><label>Próxima retención</label><input value={v.siguienteRetencion} onChange={entero('siguienteRetencion')} inputMode="numeric" style={{ fontFamily: 'monospace' }} /></div>
        <div className="form-group"><label>Días de crédito</label><input value={v.diasCredito} onChange={entero('diasCredito')} inputMode="numeric" /><small style={{ color: '#718096' }}>0 = vence el mismo día</small></div>
      </div>
    </FormModal>
  );
}

// ───────────── Certificado (.p12) ─────────────

function CertificadoModal({ emisor, onClose, onCambio }: { emisor: Emisor; onClose: () => void; onCambio: () => void }) {
  const { showToast } = useToast();
  const [actual, setActual] = useState(emisor);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [clave, setClave] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [quitando, setQuitando] = useState(false);
  const [error, setError] = useState('');
  const bannerRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) bannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  const c = estadoCert(actual);

  async function guardar() {
    setError('');
    if (!archivo) { setError('Elige el archivo del certificado (.p12 o .pfx).'); return; }
    if (!/\.(p12|pfx)$/i.test(archivo.name)) { setError('El archivo debe ser un certificado .p12 o .pfx.'); return; }
    if (archivo.size > 512 * 1024) { setError('El archivo pesa demasiado para ser un certificado. Elige el .p12 o .pfx que te entregó la entidad.'); return; }
    if (!clave) { setError('Escribe la contraseña del certificado.'); return; }
    setGuardando(true);
    try {
      const e = await subirCertificadoEmisor(actual.id, archivo, clave);
      setActual(e);
      setArchivo(null);
      setClave('');
      showToast('Certificado guardado', 'success');
      onCambio();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo guardar el certificado. Revisa el archivo y la contraseña e inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }
  async function quitar() {
    setQuitando(false);
    setGuardando(true);
    try {
      setActual(await quitarCertificadoEmisor(actual.id));
      showToast('Certificado quitado', 'success');
      onCambio();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo quitar el certificado. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <FormModal avisarAlDescartar
        title={`Certificado de firma de ${actual.nombre}`}
        descripcion="Cada empresa firma con su propio certificado. Se guarda cifrado en el servidor; al terminar verás hasta cuándo es válido."
        submitLabel="Guardar certificado"
        onClose={onClose}
        onSubmit={guardar}
        saving={guardando}
        error={error}
        tamano="sm"
      >
        <div ref={bannerRef} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13 }}>Ahora:</strong> {badge(c.texto, c.color)}
          {actual.certificado?.titular && <span style={{ fontSize: 12.5, color: '#718096' }}>{actual.certificado.titular}</span>}
          {actual.certificado && (
            <button type="button" className="btn-secondary" style={{ marginLeft: 'auto', padding: '2px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }} onClick={() => setQuitando(true)} disabled={guardando}>
              <Trash2 size={13} /> Quitar
            </button>
          )}
        </div>
        <div className="form-group">
          <label>Archivo del certificado (.p12 o .pfx) *</label>
          <ArchivoInput key={actual.certificado?.venceEl ?? 'sin'} accept=".p12,.pfx,application/x-pkcs12" onChange={(f) => setArchivo(f)} />
        </div>
        <div className="form-group">
          <label>Contraseña del certificado *</label>
          <input type="password" value={clave} onChange={(ev) => setClave(ev.target.value)} autoComplete="new-password" />
        </div>
      </FormModal>
      {quitando && (
        <ConfirmDialog
          title="Quitar certificado"
          message={`Se borra el certificado de ${actual.nombre}. No se podrán firmar facturas de esta empresa hasta subir otro.`}
          confirmLabel="Quitar"
          danger
          onConfirm={quitar}
          onCancel={() => setQuitando(false)}
        />
      )}
    </>
  );
}

// ───────────── Logo ─────────────

function LogoModal({ emisor, onClose, onCambio }: { emisor: Emisor; onClose: () => void; onCambio: () => void }) {
  const { showToast } = useToast();
  const [tieneLogo, setTieneLogo] = useState(emisor.tieneLogo);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const previa = useMemo(() => (archivo ? URL.createObjectURL(archivo) : null), [archivo]);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);

  async function guardar() {
    setError('');
    if (!archivo) { setError('Elige la imagen del logo (PNG o JPG, de hasta 400 KB).'); return; }
    if (!/\.(png|jpe?g)$/i.test(archivo.name)) { setError('El logo debe ser una imagen PNG o JPG.'); return; }
    if (archivo.size > 400 * 1024) { setError('El logo pesa más de 400 KB. Usa una imagen más liviana.'); return; }
    setGuardando(true);
    try {
      await subirLogoEmisor(emisor.id, archivo);
      setTieneLogo(true);
      setArchivo(null);
      showToast('Logo guardado', 'success');
      onCambio();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo guardar el logo. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }
  async function quitar() {
    setGuardando(true);
    try {
      await quitarLogoEmisor(emisor.id);
      setTieneLogo(false);
      showToast('Logo quitado', 'success');
      onCambio();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo quitar el logo. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar title={`Logo de ${emisor.nombre}`} descripcion="Sale en el PDF de las facturas, notas de crédito y retenciones de esta empresa." submitLabel="Guardar logo" onClose={onClose} onSubmit={guardar} saving={guardando} error={error} tamano="sm">
      <div className="form-group">
        <label>Imagen (PNG o JPG, hasta 400 KB)</label>
        {previa && <img src={previa} alt="Vista previa del logo" style={{ maxWidth: 200, maxHeight: 80, display: 'block', marginBottom: 8 }} />}
        <ArchivoInput accept="image/png,image/jpeg" onChange={(f) => setArchivo(f)} />
        {tieneLogo && !archivo && (
          <p style={{ margin: '8px 0 0', fontSize: 12.5, color: '#2f855a' }}>
            Ya tiene un logo.{' '}
            <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12 }} onClick={quitar} disabled={guardando}>Quitar logo</button>
          </p>
        )}
      </div>
    </FormModal>
  );
}

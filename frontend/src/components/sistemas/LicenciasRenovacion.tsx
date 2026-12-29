import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2, HelpCircle, X } from 'lucide-react';
import { getLicencias, createLicencia, updateLicencia, deleteLicencia } from '../../services/tool.service';
import {
  diasParaRenovar, estadoLicencia, textoDias, ESTADO_LICENCIA_COLOR, ESTADO_LICENCIA_ETIQUETA,
  type LicenciaRenovacion,
} from '../../types/tool';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ConfirmDialog from '../common/ConfirmDialog';
import FormModal from '../common/FormModal';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { usePermissions } from '../../hooks/usePermissions';

const fechaLarga = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, m - 1, d).toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' });
};

const VACIO = { nombre: '', empresa: '', renovacion: '', avisoDias: '30', notas: '' };

/** Mensaje corto para la persona: el del servidor si es una sola frase corta; si no, uno genérico (nunca texto crudo). */
const mensajeDe = (err: any, general: string) => {
  const m = err?.response?.data?.message;
  return typeof m === 'string' && m.length < 140 ? m : general;
};

/**
 * Sección «Licencias por renovar» de Sistemas → Herramientas (M-151): las licencias de software que se pagan por
 * periodo (p. ej. el software contable: Matriz en enero, sucursal en marzo, otra empresa en abril), con su fecha de
 * renovación y cuántos días antes se avisa. Lo próximo a vencer también sale en el Dashboard de Sistemas.
 */
export default function LicenciasRenovacion() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('SISTEMAS');
  const [licencias, setLicencias] = useState<LicenciaRenovacion[] | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [editando, setEditando] = useState<LicenciaRenovacion | 'nueva' | null>(null);
  const [form, setForm] = useState(VACIO);
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState('');
  const [borrando, setBorrando] = useState<LicenciaRenovacion | null>(null);
  const [errorLista, setErrorLista] = useState('');
  const [ayuda, setAyuda] = useState(false);

  const cargar = () => {
    setErrorCarga(false);
    getLicencias().then(setLicencias).catch(() => setErrorCarga(true));
  };
  useEffect(cargar, []);

  const cf = useColumnFilters<LicenciaRenovacion>(licencias ?? [], [
    { key: 'nombre', etiqueta: 'Licencia', tipo: 'texto', getValue: (l) => l.nombre },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', vacio: 'Sin empresa', getValues: (l) => l.empresa },
    { key: 'renovacion', etiqueta: 'Renueva', tipo: 'fecha', soloDia: true, getValue: (l) => l.renovacion },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['VENCIDA', 'POR_RENOVAR', 'VIGENTE'],
      getValues: (l) => { const e = estadoLicencia(l); return { valor: e, etiqueta: ESTADO_LICENCIA_ETIQUETA[e] }; },
    },
  ]);
  const tablaRef = useResizableColumns('sistemas-licencias');

  const abrir = (l: LicenciaRenovacion | 'nueva') => {
    setErrorForm('');
    setEditando(l);
    setForm(l === 'nueva' ? VACIO : { nombre: l.nombre, empresa: l.empresa ?? '', renovacion: l.renovacion, avisoDias: String(l.avisoDias), notas: l.notas ?? '' });
  };

  const avisoNum = form.avisoDias.trim() === '' ? 30 : Number(form.avisoDias);
  const avisoValido = Number.isInteger(avisoNum) && avisoNum >= 0 && avisoNum <= 365;

  async function guardar() {
    if (!form.nombre.trim()) return setErrorForm('Escribe el nombre de la licencia.');
    if (!form.renovacion) return setErrorForm('Elige la fecha de renovación.');
    if (!avisoValido) return setErrorForm('Los días de aviso son un número entero entre 0 y 365.');
    setGuardando(true);
    setErrorForm('');
    const datos = {
      nombre: form.nombre.trim(), empresa: form.empresa.trim(), renovacion: form.renovacion,
      avisoDias: avisoNum, notas: form.notas.trim(),
    };
    try {
      if (editando === 'nueva') await createLicencia(datos);
      else if (editando) await updateLicencia(editando.id, datos);
      setEditando(null);
      cargar();
    } catch (err) {
      setErrorForm(mensajeDe(err, 'No se pudo guardar la licencia. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  async function eliminar() {
    if (!borrando) return;
    const id = borrando.id;
    setBorrando(null);
    try {
      await deleteLicencia(id);
      setErrorLista('');
      cargar();
    } catch (err) {
      setErrorLista(mensajeDe(err, 'No se pudo eliminar la licencia. Inténtalo de nuevo.'));
    }
  }

  const porRenovar = (licencias ?? []).filter((l) => estadoLicencia(l) !== 'VIGENTE').length;

  return (
    <div className="tools-section" style={{ marginTop: 32 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <h2 className="tools-section-title" style={{ margin: 0 }}>
          Licencias por renovar{licencias ? ` (${licencias.length})` : ''}
        </h2>
        {porRenovar > 0 && (
          <span className="status-badge" style={{ background: ESTADO_LICENCIA_COLOR.POR_RENOVAR.bg, color: ESTADO_LICENCIA_COLOR.POR_RENOVAR.fg }}>
            {porRenovar} {porRenovar === 1 ? 'requiere atención' : 'requieren atención'}
          </span>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn-secondary btn-como-funciona" onClick={() => setAyuda(true)} title="Cómo funciona" aria-label="Cómo funciona">
          <HelpCircle size={14} aria-hidden /> <span className="btn-como-funciona-txt">Cómo funciona</span>
        </button>
        <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
        {puedeEscribir && <button type="button" className="auth-btn" onClick={() => abrir('nueva')}><Plus size={16} aria-hidden="true" /> Nueva licencia</button>}
      </div>
      <ChipsFiltros cf={cf} />
      {errorLista && <div className="auth-error-banner">{errorLista}</div>}

      {errorCarga ? (
        <div className="empty-state">No se pudieron cargar las licencias. <button type="button" className="enlace-tabla" onClick={cargar}>Reintentar</button></div>
      ) : licencias === null ? (
        <div className="loading-state">Cargando licencias...</div>
      ) : licencias.length === 0 ? (
        <div className="empty-state">Aún no hay licencias. Con «Nueva licencia» registra, por ejemplo, el software contable de cada empresa con su fecha de renovación.</div>
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table resizable-table" ref={tablaRef}>
            <thead>
              <tr>
                <th>Licencia<ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                <th>Empresa<ColumnFilter cf={cf} col="empresa" orden={cf.ordenDe('empresa')} /></th>
                <th>Renueva<ColumnFilter cf={cf} col="renovacion" orden={cf.ordenDe('renovacion')} /></th>
                <th>Faltan</th>
                <th>Aviso</th>
                <th>Estado<ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                {puedeEscribir && <th>Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {cf.filas.length === 0 && (
                <FilaSinResultados columnas={puedeEscribir ? 7 : 6} mensaje="No hay licencias que coincidan con los filtros." onLimpiar={cf.limpiar} />
              )}
              {cf.filas.map((l) => {
                const est = estadoLicencia(l);
                const color = ESTADO_LICENCIA_COLOR[est];
                return (
                  <tr key={l.id}>
                    <td className="tasks-table-title" title={l.notas ?? undefined}>{l.nombre}</td>
                    <td>{l.empresa || '—'}</td>
                    <td className="tasks-table-date">{fechaLarga(l.renovacion)}</td>
                    <td>{textoDias(diasParaRenovar(l.renovacion))}</td>
                    <td>{l.avisoDias} días antes</td>
                    <td><span className="status-badge" style={{ background: color.bg, color: color.fg }}>{ESTADO_LICENCIA_ETIQUETA[est]}</span></td>
                    {puedeEscribir && (
                      <td>
                        <div className="tools-actions-cell">
                          <button className="btn-secondary icon-btn" onClick={() => abrir(l)} title="Editar" aria-label="Editar"><Pencil size={14} /></button>
                          <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => setBorrando(l)} title="Eliminar" aria-label="Eliminar"><Trash2 size={14} /></button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editando && (
        <FormModal
          title={editando === 'nueva' ? 'Nueva licencia' : 'Editar licencia'}
          descripcion="Registra cuándo vence la licencia para que Sistemas reciba el aviso a tiempo."
          onClose={() => setEditando(null)}
          onSubmit={guardar}
          submitLabel="Guardar"
          saving={guardando}
          error={errorForm}
        >
          <div className="form-group">
            <label htmlFor="lic-nombre">Licencia *</label>
            <input id="lic-nombre" type="text" maxLength={120} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} placeholder="Ej.: Software contable" />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="lic-empresa">Empresa o sucursal</label>
              <input id="lic-empresa" type="text" maxLength={120} value={form.empresa} onChange={(e) => setForm({ ...form, empresa: e.target.value })} placeholder="Ej.: Matriz" />
            </div>
            <div className="form-group">
              <label htmlFor="lic-fecha">Fecha de renovación *</label>
              <input id="lic-fecha" type="date" value={form.renovacion} onChange={(e) => setForm({ ...form, renovacion: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="lic-aviso">Avisar cuántos días antes</label>
            <input id="lic-aviso" type="number" min={0} max={365} step={1} value={form.avisoDias} onChange={(e) => setForm({ ...form, avisoDias: e.target.value })} />
          </div>
          <div className="form-group">
            <label htmlFor="lic-notas">Notas</label>
            <textarea id="lic-notas" className="form-textarea" rows={2} maxLength={500} value={form.notas} onChange={(e) => setForm({ ...form, notas: e.target.value })} placeholder="Opcional: proveedor, contacto, costo…" />
          </div>
        </FormModal>
      )}

      {borrando && (
        <ConfirmDialog
          title="Eliminar licencia"
          message={`¿Eliminar «${borrando.nombre}»? Dejará de avisarse su renovación.`}
          confirmLabel="Eliminar"
          danger
          onConfirm={eliminar}
          onCancel={() => setBorrando(null)}
        />
      )}

      {ayuda && (
        <div className="modal-overlay" onClick={() => setAyuda(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label="Cómo funcionan las licencias por renovar" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Cómo funciona «Licencias por renovar»</h3>
              <button className="modal-close" onClick={() => setAyuda(false)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body" style={{ lineHeight: 1.5, fontSize: '0.9rem' }}>
              <p style={{ marginTop: 0 }}><strong>Quién lo hace:</strong> Sistemas (con permiso de escribir).</p>
              <ol style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 6 }}>
                <li><strong>Herramientas → Licencias por renovar → «Nueva licencia»:</strong> escribes el nombre, la empresa o sucursal, la fecha de renovación y cuántos días antes quieres el aviso. Queda en la tabla.</li>
                <li><strong>Estado:</strong> «Vigente» si falta más que el aviso, «Por renovar» desde los días de aviso y «Vencida» si la fecha ya pasó.</li>
                <li><strong>Dashboard de Sistemas → «Licencias por renovar»:</strong> lista lo que vence en los próximos 90 días (y lo vencido); al pulsarla vuelves aquí.</li>
                <li><strong>Renovada la licencia:</strong> edítala y pon la nueva fecha; vuelve a «Vigente».</li>
              </ol>
              <p style={{ marginBottom: 0, color: '#6b7280' }}>El aviso se ve en estas dos pantallas; no envía correos ni notificaciones por sí solo.</p>
            </div>
            <div className="modal-actions">
              <button className="auth-btn" onClick={() => setAyuda(false)}>Entendido</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

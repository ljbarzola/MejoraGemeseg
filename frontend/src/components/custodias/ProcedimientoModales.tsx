import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileText, Upload } from 'lucide-react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import FilePreview from '../common/FilePreview';
import ErrorBanner from '../common/ErrorBanner';
import { mensajeDeError } from './ClienteSelect';
import {
  bajarArchivoProcedimiento, crearProcedimiento, descargarArchivoProcedimiento, editarProcedimiento,
  getHistorialProcedimiento, reemplazarArchivoProcedimiento,
} from '../../services/procedimientos.service';
import type { DatosProcedimiento, HistorialProcedimiento, Procedimiento } from '../../types/procedimientos';
import { CATEGORIAS_BASE, MAX_ARCHIVO_BYTES, TIPOS_ACEPTADOS, fechaDdMmAaaa } from '../../utils/procedimientos';
import { fechaHoraEC, formatBytes } from '../../utils/formatoCampo';
import { irAlCampo } from '../../utils/irAlCampo';
import Selector from '../common/Selector';
import '../common/controlesPropios.css';

const OTRA = '__otra__';
const ID = (n: string) => `proc-${n}`;

/** Revisa el archivo en el navegador (el servidor vuelve a revisarlo): tipo y peso. Devuelve el mensaje o null. */
function errorDeArchivo(f: File): string | null {
  const nombre = f.name.toLowerCase();
  const tipoOk = ['application/pdf', 'image/jpeg', 'image/png'].includes(f.type) || /\.(pdf|jpe?g|png)$/.test(nombre);
  if (!tipoOk) return 'Solo se aceptan archivos PDF, JPG o PNG.';
  if (f.size > MAX_ARCHIVO_BYTES) return 'El archivo pesa más de 10 MB. Reduce su tamaño e inténtalo de nuevo.';
  if (f.size === 0) return 'El archivo está vacío.';
  return null;
}

/** Botón «Elegir archivo» con el nombre y el peso del elegido. */
function ElegirArchivo({ id, archivo, onChange, onError, hayError }: {
  id: string;
  archivo: File | null;
  onChange: (f: File | null) => void;
  onError: (m: string) => void;
  hayError?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div id={id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: hayError ? 6 : 0, border: hayError ? '1px solid #c53030' : undefined, borderRadius: 8 }}>
      <input
        ref={ref} type="file" accept={TIPOS_ACEPTADOS} style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = '';
          if (!f) return;
          const err = errorDeArchivo(f);
          if (err) { onError(err); return; }
          onChange(f);
        }}
      />
      <button type="button" className="btn-secondary" onClick={() => ref.current?.click()}>
        <Upload size={15} /> {archivo ? 'Cambiar archivo' : 'Elegir archivo'}
      </button>
      {archivo ? (
        <>
          <span style={{ fontSize: '0.85rem', fontWeight: 600, wordBreak: 'break-all' }}>{archivo.name}</span>
          <span style={{ fontSize: '0.78rem', color: '#718096' }}>{formatBytes(archivo.size)}</span>
          <button type="button" className="btn-secondary btn-compacto" onClick={() => onChange(null)}>Quitar</button>
        </>
      ) : (
        <span style={{ fontSize: '0.78rem', color: '#718096' }}>PDF, JPG o PNG, hasta 10 MB.</span>
      )}
    </div>
  );
}

const ayudaDebajo = { fontSize: '0.78rem', color: '#718096' } as const;
const errorDebajo = { fontSize: '0.78rem', color: '#c53030' } as const;

/** «Subir documento» (nuevo) o «Editar» (con `procedimiento`). El archivo de uno existente se cambia con «Reemplazar archivo». */
export function ProcedimientoFormModal({ procedimiento, categoriasExistentes, onClose, onGuardado }: {
  procedimiento?: Procedimiento;
  categoriasExistentes: string[];
  onClose: () => void;
  onGuardado: () => void;
}) {
  const editando = !!procedimiento;
  const categorias = useMemo(() => {
    const extra = categoriasExistentes.filter((c) => !(CATEGORIAS_BASE as readonly string[]).includes(c));
    return [...CATEGORIAS_BASE, ...Array.from(new Set(extra))];
  }, [categoriasExistentes]);

  const [titulo, setTitulo] = useState(procedimiento?.titulo ?? '');
  const [catSel, setCatSel] = useState(() => {
    const c = procedimiento?.categoria;
    if (!c) return 'Procedimiento';
    return categorias.includes(c) ? c : OTRA;
  });
  const [catOtra, setCatOtra] = useState(() => {
    const c = procedimiento?.categoria;
    return c && !categorias.includes(c) ? c : '';
  });
  const [descripcion, setDescripcion] = useState(procedimiento?.descripcion ?? '');
  const [texto, setTexto] = useState(procedimiento?.texto ?? '');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [venceEl, setVenceEl] = useState(procedimiento?.venceEl ?? '');
  const [visibleCustodios, setVisibleCustodios] = useState(procedimiento?.visibleCustodios ?? true);
  const [visibleClientes, setVisibleClientes] = useState(procedimiento?.visibleClientes ?? false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [errorCampo, setErrorCampo] = useState<{ id: string; mensaje: string } | null>(null);

  const falla = (id: string, mensaje: string) => {
    setErrorCampo({ id: ID(id), mensaje });
    irAlCampo(ID(id));
  };
  const marcado = (id: string) => errorCampo?.id === ID(id);
  const estiloError = (id: string) => (marcado(id) ? { borderColor: '#c53030' } : undefined);

  // Lo que falta: el botón queda desactivado y se lista al lado («Falta: …»); al tocar un nombre se marca el campo.
  const categoria = (catSel === OTRA ? catOtra : catSel).trim();
  const tieneArchivo = editando ? procedimiento!.tieneArchivo : !!archivo;
  const mensajesFalta: Record<string, string> = {};
  const faltan: FaltaFormulario[] = [];
  const falta = (id: string, etiqueta: string, mensaje: string) => { mensajesFalta[ID(id)] = mensaje; faltan.push({ id: ID(id), etiqueta }); };
  if (!titulo.trim()) falta('titulo', 'Título', 'Escribe el título del documento.');
  if (!categoria) falta(catSel === OTRA ? 'categoria-otra' : 'categoria', 'Categoría', 'Escribe o elige la categoría.');
  if (!tieneArchivo && !texto.trim()) {
    if (editando) falta('texto', 'Texto', 'Escribe el texto: este documento no tiene archivo.');
    else falta('archivo', 'Archivo o texto', 'Sube un archivo o escribe el texto del documento.');
  }

  // ¿Hay algo escrito o elegido que se perdería al cerrar? Se compara con lo que traía el documento (o con la ventana vacía).
  const conCambios = !!archivo
    || titulo.trim() !== (procedimiento?.titulo ?? '').trim()
    || descripcion.trim() !== (procedimiento?.descripcion ?? '').trim()
    || texto.trim() !== (procedimiento?.texto ?? '').trim()
    || venceEl !== (procedimiento?.venceEl ?? '')
    || visibleCustodios !== (procedimiento?.visibleCustodios ?? true)
    || visibleClientes !== (procedimiento?.visibleClientes ?? false)
    || (editando ? categoria !== (procedimiento?.categoria ?? '') : catSel !== 'Procedimiento' || !!catOtra.trim());

  async function guardar() {
    setError('');
    setErrorCampo(null);
    if (faltan.length) return;
    const datos: DatosProcedimiento = {
      titulo: titulo.trim(), categoria, descripcion: descripcion.trim(), texto: texto.trim(),
      visibleCustodios, visibleClientes, venceEl,
    };
    setSaving(true);
    try {
      if (editando) await editarProcedimiento(procedimiento!.id, datos);
      else await crearProcedimiento(datos, archivo);
      onGuardado();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar el documento. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={editando ? 'Editar documento' : 'Subir documento'}
      descripcion="Información general para consultar: permisos, procedimientos, instructivos. Sube un archivo, escribe el texto, o las dos cosas."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={editando ? 'Guardar cambios' : 'Subir documento'}
      saving={saving}
      error={error}
      tamano="md"
      faltan={faltan}
      onIrACampo={(id) => setErrorCampo({ id, mensaje: mensajesFalta[id] ?? '' })}
      alineado
      conCambios={conCambios}
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor={ID('titulo')}>Título *</label>
          <input id={ID('titulo')} value={titulo} maxLength={150} style={estiloError('titulo')} onChange={(e) => { setTitulo(e.target.value); setErrorCampo(null); }} placeholder="Ej: Permiso de circulación 2026" />
          {marcado('titulo') && <span style={errorDebajo}>{errorCampo!.mensaje}</span>}
        </div>
        <div className="form-group">
          <label htmlFor={ID('categoria')}>Categoría *</label>
          <Selector id={ID('categoria')} value={catSel} style={estiloError('categoria')} onChange={(e) => { setCatSel(e.target.value); setErrorCampo(null); }}>
            {categorias.map((c) => <option key={c} value={c}>{c}</option>)}
            <option value={OTRA}>Otra…</option>
          </Selector>
          {marcado('categoria') && <span style={errorDebajo}>{errorCampo!.mensaje}</span>}
        </div>
      </div>
      {catSel === OTRA && (
        <div className="form-group">
          <label htmlFor={ID('categoria-otra')}>Nombre de la categoría *</label>
          <input id={ID('categoria-otra')} value={catOtra} maxLength={60} style={estiloError('categoria-otra')} onChange={(e) => { setCatOtra(e.target.value); setErrorCampo(null); }} placeholder="Ej: Seguros" />
          {marcado('categoria-otra') && <span style={errorDebajo}>{errorCampo!.mensaje}</span>}
        </div>
      )}
      <div className="form-group">
        <label htmlFor={ID('descripcion')}>Descripción</label>
        <textarea id={ID('descripcion')} value={descripcion} rows={2} maxLength={500} onChange={(e) => setDescripcion(e.target.value)} placeholder="Una o dos frases que digan para qué sirve." />
      </div>

      {editando ? (
        <div className="form-group">
          <label>Archivo</label>
          <div style={{ fontSize: '0.88rem' }}>
            {procedimiento!.tieneArchivo
              ? <><strong>{procedimiento!.archivoNombre}</strong> <span style={{ color: '#718096' }}>· versión {procedimiento!.version}</span></>
              : <span style={{ color: '#718096' }}>Este documento no tiene archivo.</span>}
          </div>
          <span style={ayudaDebajo}>Para cambiar el archivo usa «Reemplazar archivo» en el menú «⋯» de la fila: el anterior queda en el historial.</span>
        </div>
      ) : (
        <div className="form-group">
          <label htmlFor={ID('archivo')}>Archivo (PDF o imagen)</label>
          <ElegirArchivo id={ID('archivo')} archivo={archivo} hayError={marcado('archivo')} onChange={(f) => { setArchivo(f); setErrorCampo(null); }} onError={(m) => falla('archivo', m)} />
          {marcado('archivo') && <span style={errorDebajo}>{errorCampo!.mensaje}</span>}
        </div>
      )}

      <div className="form-group">
        <label htmlFor={ID('texto')}>Escribir texto</label>
        <textarea id={ID('texto')} value={texto} rows={5} maxLength={20000} style={estiloError('texto')} onChange={(e) => { setTexto(e.target.value); setErrorCampo(null); }} placeholder="Pasos, recomendaciones o lo que haga falta. Se ve tal cual en el celular del custodio." />
        {marcado('texto') && <span style={errorDebajo}>{errorCampo!.mensaje}</span>}
      </div>

      <div className="form-group">
        <label htmlFor={ID('vence')}>Vence el</label>
        <DateInput id={ID('vence')} value={venceEl} onChange={setVenceEl} />
        <span style={ayudaDebajo}>Opcional. Operaciones recibe un aviso en la app a los 30 días, a los 7, el día que vence y cuando ya venció.</span>
      </div>

      <div className="form-group">
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
          <input type="checkbox" className="chk-propio" checked={visibleCustodios} onChange={(e) => setVisibleCustodios(e.target.checked)} />
          Visible para custodios
        </label>
        <span style={ayudaDebajo}>Lo ven en su celular, en «Procedimientos», también sin señal.</span>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginTop: 6 }}>
          <input type="checkbox" className="chk-propio" checked={visibleClientes} onChange={(e) => setVisibleClientes(e.target.checked)} />
          Visible para clientes
        </label>
        <span style={ayudaDebajo}>Los clientes con acceso lo ven en la pestaña «Procedimientos» de su portal.</span>
      </div>
    </FormModal>
  );
}

/** «Reemplazar archivo» / «Agregar archivo»: el anterior pasa al historial y el documento sube de versión. */
export function ReemplazarArchivoModal({ procedimiento, onClose, onHecho }: {
  procedimiento: Procedimiento;
  onClose: () => void;
  onHecho: () => void;
}) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [errorArchivo, setErrorArchivo] = useState('');
  const agregando = !procedimiento.tieneArchivo;

  async function guardar() {
    setError('');
    setErrorArchivo('');
    if (!archivo) return;
    setSaving(true);
    try {
      await reemplazarArchivoProcedimiento(procedimiento.id, archivo);
      onHecho();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo cambiar el archivo. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={agregando ? 'Agregar archivo' : 'Reemplazar archivo'}
      descripcion={agregando
        ? `Sube el archivo de «${procedimiento.titulo}».`
        : `«${procedimiento.titulo}» pasa a la versión ${procedimiento.version + 1}. El archivo actual queda en el historial.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={agregando ? 'Subir archivo' : 'Reemplazar'}
      saving={saving}
      error={error}
      tamano="sm"
      faltan={archivo ? [] : [{ id: ID('archivo-nuevo'), etiqueta: 'Archivo nuevo' }]}
      onIrACampo={() => setErrorArchivo('Elige el archivo nuevo.')}
      conCambios={!!archivo}
      alineado
    >
      <div className="form-group">
        <label htmlFor={ID('archivo-nuevo')}>Archivo nuevo *</label>
        <ElegirArchivo id={ID('archivo-nuevo')} archivo={archivo} hayError={!!errorArchivo} onChange={(f) => { setArchivo(f); setErrorArchivo(''); }} onError={(m) => { setErrorArchivo(m); irAlCampo(ID('archivo-nuevo')); }} />
        {errorArchivo && <span style={errorDebajo}>{errorArchivo}</span>}
      </div>
    </FormModal>
  );
}

/** Versiones anteriores del archivo, cada una con su descarga. */
export function HistorialModal({ procedimiento, onClose }: { procedimiento: Procedimiento; onClose: () => void }) {
  const [datos, setDatos] = useState<HistorialProcedimiento | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getHistorialProcedimiento(procedimiento.id)
      .then(setDatos)
      .catch((err) => setError(mensajeDeError(err, 'No se pudo cargar el historial. Inténtalo de nuevo.')));
  }, [procedimiento.id]);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  async function bajar(version: number, nombre: string | null) {
    setError('');
    try {
      await descargarArchivoProcedimiento(procedimiento.id, nombre ?? 'documento', version);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo descargar el archivo. Inténtalo de nuevo.'));
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Historial del documento" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Historial · {procedimiento.titulo}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          {!datos && !error && <div className="loading-state">Cargando historial...</div>}
          {datos && (
            <>
              <div style={{ border: '1px solid #bee3f8', background: '#ebf8ff', borderRadius: 8, padding: '8px 12px', fontSize: '0.88rem' }}>
                <strong>Versión {datos.actual.version} (actual)</strong>
                {datos.actual.archivoNombre ? <> · {datos.actual.archivoNombre}{datos.actual.archivoTamano ? ` · ${formatBytes(datos.actual.archivoTamano)}` : ''}</> : ' · sin archivo'}
              </div>
              {datos.versiones.length === 0 ? (
                <p style={{ margin: 0, color: '#718096', fontSize: '0.88rem' }}>Todavía no se ha reemplazado el archivo: no hay versiones anteriores.</p>
              ) : datos.versiones.map((v) => (
                <div key={v.version} style={{ display: 'flex', alignItems: 'center', gap: 10, border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px' }}>
                  <FileText size={18} color="#718096" aria-hidden="true" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '0.88rem', wordBreak: 'break-all' }}>Versión {v.version}{v.archivoNombre ? ` · ${v.archivoNombre}` : ''}</div>
                    <div style={{ fontSize: '0.78rem', color: '#718096' }}>
                      Reemplazada el {fechaHoraEC(v.reemplazadoEn)}{v.reemplazadoPor ? ` por ${v.reemplazadoPor}` : ''}{v.archivoTamano ? ` · ${formatBytes(v.archivoTamano)}` : ''}
                    </div>
                  </div>
                  {v.archivoNombre && (
                    <button type="button" className="btn-secondary" onClick={() => { void bajar(v.version, v.archivoNombre); }}>
                      <Download size={14} /> Descargar
                    </button>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

/** «Ver documento»: el archivo en una vista previa y, debajo, el texto si lo tiene. */
export function VerProcedimientoModal({ procedimiento, onClose }: { procedimiento: Procedimiento; onClose: () => void }) {
  const [error, setError] = useState('');
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  async function descargar() {
    setError('');
    try {
      await descargarArchivoProcedimiento(procedimiento.id, procedimiento.archivoNombre ?? 'documento');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo descargar el archivo. Inténtalo de nuevo.'));
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label={procedimiento.titulo} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{procedimiento.titulo}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          <div style={{ fontSize: '0.82rem', color: '#718096' }}>
            {procedimiento.categoria}
            {procedimiento.venceEl ? ` · Vence el ${fechaDdMmAaaa(procedimiento.venceEl)}` : ''}
            {` · Versión ${procedimiento.version}`}
          </div>
          {procedimiento.descripcion && <p style={{ margin: 0, fontSize: '0.9rem' }}>{procedimiento.descripcion}</p>}
          {procedimiento.tieneArchivo && (
            <div style={{ display: 'flex', flexDirection: 'column', height: '60vh', minHeight: 320, border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
              <FilePreview
                clave={`${procedimiento.id}-${procedimiento.version}`}
                cargar={() => bajarArchivoProcedimiento(procedimiento.id)}
                cargarOriginal={() => bajarArchivoProcedimiento(procedimiento.id)}
                nombreArchivo={procedimiento.archivoNombre ?? 'documento'}
              />
            </div>
          )}
          {procedimiento.texto && (
            <div style={{ whiteSpace: 'pre-wrap', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', fontSize: '0.92rem', lineHeight: 1.55, maxHeight: '40vh', overflowY: 'auto' }}>
              {procedimiento.texto}
            </div>
          )}
        </div>
        <div className="modal-actions">
          {procedimiento.tieneArchivo && (
            <button type="button" className="btn-secondary" onClick={() => { void descargar(); }}><Download size={14} /> Descargar</button>
          )}
          <button type="button" className="auth-btn" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

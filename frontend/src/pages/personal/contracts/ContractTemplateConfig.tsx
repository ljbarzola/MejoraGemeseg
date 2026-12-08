import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Upload, Link as LinkIcon, CheckCircle2 } from 'lucide-react';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import {
  getContractTemplate,
  createContractTemplate,
  updateContractTemplate,
  downloadContractTemplateFromDrive,
  uploadContractTemplateDocx,
  detectContractTemplateVariables,
  saveContractTemplateFields,
  getContractSystemFields,
  getContractTemplateTypes,
  type ContractField,
  type ContractSystemField,
} from '../../../services/personal.service';
import { sugerirCampoSistema } from '../../../utils/sugerirCampoSistema';

const NEW_TYPE_OPTION = '__new__';
const MAX_DOCX_MB = 10;
// Formatos que el servidor reconoce; los que no son .docx los convierte él a Word.
const EXTENSIONES_PLANTILLA = ['.docx', '.docm', '.dotx', '.doc', '.dot', '.odt', '.rtf'];

export default function ContractTemplateConfig() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [name, setName] = useState('');
  const [type, setType] = useState('');
  const [addingNewType, setAddingNewType] = useState(false);
  const [existingTypes, setExistingTypes] = useState<string[]>([]);
  const [driveUrl, setDriveUrl] = useState('');
  // El documento se puede traer de dos formas: enlace de Drive o archivo .docx subido.
  const [origen, setOrigen] = useState<'enlace' | 'archivo'>('enlace');
  const [docxCargado, setDocxCargado] = useState(false);
  const [nombreArchivo, setNombreArchivo] = useState('');
  const [subiendo, setSubiendo] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fields, setFields] = useState<ContractField[]>([]);
  const [systemFields, setSystemFields] = useState<ContractSystemField[]>([]);
  const [detectedVars, setDetectedVars] = useState<string[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState(1);
  const [error, setError] = useState('');
  // Variables cuyo "Autocompletar con" fue sugerido por el sistema (no elegido a mano).
  const [sugeridos, setSugeridos] = useState<Set<string>>(new Set());
  const [avisoSugerencia, setAvisoSugerencia] = useState('');

  useEffect(() => {
    getContractSystemFields().then(setSystemFields).catch(() => setSystemFields([]));
    getContractTemplateTypes().then(setExistingTypes).catch(() => setExistingTypes([]));
  }, []);

  useEffect(() => { if (isEdit && id) loadTemplate(+id); }, [id]);

  // Si el tipo cargado (o el que se está escribiendo) no está en la lista de
  // tipos existentes, mostramos el campo de texto libre en vez del select.
  useEffect(() => {
    if (type && !existingTypes.includes(type) && !addingNewType) {
      setAddingNewType(true);
    }
  }, [existingTypes, type, addingNewType]);

  const loadTemplate = async (tid: number) => {
    try {
      const t = await getContractTemplate(tid);
      setName(t.name);
      setType(t.type);
      setDriveUrl(t.driveUrl || '');
      setFields(t.fields || []);
      if (t.docxPath) setDocxCargado(true);
      // Una plantilla sin enlace pero con documento es de las que se subieron como archivo.
      if (t.docxPath && !t.driveUrl) setOrigen('archivo');
      if (t.driveUrl || t.docxPath) setStep(2);
      if (t.fields?.length) setStep(3);
    } catch {
      navigate('/rrhh/contracts');
    }
  };

  const handleDownload = async () => {
    setError('');
    if (!name.trim()) { setError('Ponle un nombre a la plantilla.'); return; }
    if (!type.trim()) { setError('Elige o escribe el tipo de documento.'); return; }
    if (!driveUrl.trim() || !/(drive|docs)\.google\.com/.test(driveUrl)) {
      setError('Pega un link válido de Google Drive o de un Google Doc.');
      return;
    }
    setDownloading(true);
    try {
      let tid = isEdit ? +id! : null;
      if (!isEdit) {
        const created = await createContractTemplate({ name, type, driveUrl });
        tid = created.id;
      } else {
        await updateContractTemplate(+id!, { name, type, driveUrl });
      }
      if (tid) await downloadContractTemplateFromDrive(tid);
      setStep(2);
      // La URL cambia al final: si cambiara antes, la pantalla se recargaría con
      // la plantilla aún sin documento y perdería lo que se está haciendo.
      if (!isEdit && tid) navigate(`/rrhh/contracts/plantillas/${tid}`, { replace: true });
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          'Error al descargar. Verifica que el archivo esté compartido como "Cualquier persona con el link" y sea un Word (.docx).',
      );
    } finally {
      setDownloading(false);
    }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;
    setError('');
    if (!name.trim()) { setError('Ponle un nombre a la plantilla.'); return; }
    if (!type.trim()) { setError('Elige o escribe el tipo de documento.'); return; }
    if (!EXTENSIONES_PLANTILLA.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      setError(`Ese formato no sirve como plantilla. Sube un documento de Word (.docx, .doc), LibreOffice (.odt) o RTF. Un PDF no se puede editar, así que no vale.`);
      return;
    }
    if (file.size > MAX_DOCX_MB * 1024 * 1024) {
      setError(`El archivo pesa más de ${MAX_DOCX_MB} MB. Reduce su tamaño (por ejemplo, comprime las imágenes) e inténtalo de nuevo.`);
      return;
    }
    setSubiendo(true);
    try {
      let tid = isEdit ? +id! : null;
      if (!isEdit) {
        const created = await createContractTemplate({ name, type });
        tid = created.id;
      } else {
        await updateContractTemplate(+id!, { name, type });
      }
      if (tid) await uploadContractTemplateDocx(tid, file);
      // El servidor quita el enlace de Drive al subir un archivo propio.
      setDriveUrl('');
      setDocxCargado(true);
      setNombreArchivo(file.name);
      setStep((s) => Math.max(s, 2));
      // La URL cambia al final: si cambiara antes de subir, la pantalla se
      // recargaría con la plantilla aún sin documento y parecería que no subió.
      if (!isEdit && tid) navigate(`/rrhh/contracts/plantillas/${tid}`, { replace: true });
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo subir el archivo. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setSubiendo(false);
    }
  };

  const handleDetect = async () => {
    if (!id) return;
    setError('');
    setDetecting(true);
    try {
      const vars = await detectContractTemplateVariables(+id);
      setDetectedVars(vars);
      if (vars.length === 0) {
        setFields([]);
        setStep(2);
        setError('No se encontraron variables. Asegúrate de que el documento tenga placeholders como [NOMBRE].');
        return;
      }
      // Lo que el usuario ya eligió se respeta; solo las variables sin vínculo
      // reciben una sugerencia por parecido de nombre (revisable en la tabla).
      const sugeridosAhora = new Set<string>();
      const newFields: ContractField[] = vars.map((v) => {
        const existing = fields.find((f) => f.variableName === v);
        const label = existing?.label || v.replace(/_/g, ' ');
        let systemField = existing?.systemField ?? null;
        if (!systemField) {
          systemField = sugerirCampoSistema(v, label, systemFields);
          if (systemField) sugeridosAhora.add(v);
        }
        return {
          variableName: v,
          label,
          isRequired: existing?.isRequired ?? true,
          systemField,
        };
      });
      setSugeridos(sugeridosAhora);
      setFields(newFields);
      setStep(3);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Error al detectar variables');
    } finally {
      setDetecting(false);
    }
  };

  const updateField = (idx: number, partial: Partial<ContractField>) => {
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...partial } : f)));
    // Si el usuario cambia el vínculo a mano, ya no es una sugerencia automática.
    if ('systemField' in partial) {
      const variable = fields[idx]?.variableName;
      setSugeridos((prev) => {
        if (!variable || !prev.has(variable)) return prev;
        const next = new Set(prev);
        next.delete(variable);
        return next;
      });
    }
  };

  // Para plantillas ya guardadas con todo en "Manual": completa solo los
  // campos sin vínculo; nada se guarda hasta pulsar "Guardar plantilla".
  const handleSugerir = () => {
    const sugeridosAhora = new Set<string>();
    const nuevos = fields.map((f) => {
      if (f.systemField) return f;
      const sugerido = sugerirCampoSistema(f.variableName, f.label, systemFields);
      if (!sugerido) return f;
      sugeridosAhora.add(f.variableName);
      return { ...f, systemField: sugerido };
    });
    setFields(nuevos);
    setSugeridos((prev) => new Set([...prev, ...sugeridosAhora]));
    setAvisoSugerencia(
      sugeridosAhora.size > 0
        ? ''
        : 'No encontré campos que se parezcan a datos del guardia; quedan en manual.',
    );
  };

  const handleSave = async () => {
    if (!id) return;
    if (!name.trim()) { setError('El nombre es requerido.'); return; }
    if (!type.trim()) { setError('Elige o escribe el tipo de documento.'); return; }
    setSaving(true);
    setError('');
    try {
      await updateContractTemplate(+id, { name, type });
      await saveContractTemplateFields(+id, fields.map((f, i) => ({ ...f, order: i })));
      navigate('/rrhh/contracts');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
        <button className="cacao-back-btn" onClick={() => navigate('/rrhh/contracts')} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
        <RrhhPageHeader
          title="Configuración de Plantilla"
          description="Documentación: carga o enlaza el documento Word, detecta sus variables y define qué dato lleva cada campo."
        />
      </div>

      <div style={{ display: 'flex', gap: 8, margin: '16px 0 24px' }}>
        {[1, 2, 3].map((s) => (
          <div
            key={s}
            style={{
              flex: 1, padding: '12px 16px', borderRadius: 8, textAlign: 'center', fontWeight: 600, fontSize: 13,
              background: step >= s ? 'var(--azul-oscuro)' : '#e2e8f0', color: step >= s ? '#fff' : '#888',
            }}
          >
            {s === 1 ? '1. Fuente del documento' : s === 2 ? '2. Detectar variables' : '3. Configurar campos'}
          </div>
        ))}
      </div>

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      <div className="admin-section" style={{ marginBottom: 16 }}>
        <h3 style={{ marginBottom: 12 }}>Fuente del documento</h3>
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label>Nombre</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej: Contrato a Término Indefinido" />
        </div>
        <div className="form-group" style={{ marginBottom: 10 }}>
          <label>Tipo de documento</label>
          {addingNewType || existingTypes.length === 0 ? (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                value={type}
                onChange={(e) => setType(e.target.value)}
                placeholder="Ej: Contrato a Término Indefinido, Acta de Entrega de Uniformes..."
                style={{ flex: 1 }}
              />
              {existingTypes.length > 0 && (
                <button type="button" className="btn-secondary" style={{ fontSize: '0.78rem' }} onClick={() => { setAddingNewType(false); setType(''); }}>
                  Elegir de la lista
                </button>
              )}
            </div>
          ) : (
            <select
              value={existingTypes.includes(type) ? type : ''}
              onChange={(e) => {
                if (e.target.value === NEW_TYPE_OPTION) { setAddingNewType(true); setType(''); }
                else setType(e.target.value);
              }}
            >
              <option value="" disabled>Selecciona un tipo...</option>
              {existingTypes.map((t) => <option key={t} value={t}>{t}</option>)}
              <option value={NEW_TYPE_OPTION}>+ Agregar nuevo tipo...</option>
            </select>
          )}
          <p style={{ fontSize: '0.75rem', color: '#718096', margin: '4px 0 0' }}>
            No está limitado a una lista fija — puedes agregar el tipo de documento que necesites.
          </p>
        </div>
        <div className="form-group">
          <label>Documento (Word, LibreOffice o RTF)</label>
          <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
            <button
              type="button"
              onClick={() => setOrigen('enlace')}
              className={origen === 'enlace' ? 'auth-btn' : 'btn-secondary'}
              style={{ padding: '4px 10px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <LinkIcon size={12} /> Enlace de Drive
            </button>
            <button
              type="button"
              onClick={() => setOrigen('archivo')}
              className={origen === 'archivo' ? 'auth-btn' : 'btn-secondary'}
              style={{ padding: '4px 10px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <Upload size={12} /> Subir archivo
            </button>
          </div>
          {origen === 'enlace' ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={driveUrl} onChange={(e) => setDriveUrl(e.target.value)} placeholder="https://drive.google.com/file/d/..." style={{ flex: 1 }} />
              <button className="auth-btn" onClick={handleDownload} disabled={downloading || !driveUrl.trim()}>
                {downloading ? 'Descargando...' : isEdit ? 'Volver a descargar' : 'Descargar'}
              </button>
            </div>
          ) : (
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept={EXTENSIONES_PLANTILLA.join(',')}
                onChange={handleUpload}
                disabled={subiendo}
              />
              <p style={{ fontSize: '0.75rem', color: '#718096', margin: '6px 0 0' }}>
                Word (.docx, .doc, .dotx, .docm), LibreOffice (.odt) o RTF, máximo {MAX_DOCX_MB} MB. Los que no son .docx se convierten solos a Word. Un PDF no sirve porque no se puede editar. Al elegirlo se sube de inmediato.
              </p>
              {subiendo && <p style={{ fontSize: '0.78rem', color: '#718096', margin: '6px 0 0' }}>Subiendo...</p>}
              {!subiendo && docxCargado && !driveUrl && (
                <p style={{ fontSize: '0.78rem', color: '#276749', margin: '6px 0 0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle2 size={13} /> {nombreArchivo ? `Archivo cargado: ${nombreArchivo}` : 'Archivo cargado'}. Para reemplazarlo, elige otro.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {step >= 2 && (
        <div className="admin-section" style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 12 }}>Variables detectadas</h3>
          <p style={{ fontSize: '0.8rem', color: '#718096', margin: '0 0 12px' }}>
            El sistema busca placeholders con formato <code>[NOMBRE]</code> dentro del Word. No se reconoce ningún otro formato.
            Si sabes que una variable existe pero no aparece detectada, bórrala en el Word y vuelve a escribirla de una sola vez (el autocorrector a veces la parte en pedazos que el sistema ya no reconoce).
          </p>
          <button className="btn-secondary" onClick={handleDetect} disabled={detecting}>
            {detecting ? 'Detectando...' : 'Detectar variables del documento'}
          </button>
          {detectedVars.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
              {detectedVars.map((v) => (
                <span key={v} className="status-badge" style={{ background: '#e9d8fd', color: '#6b46c1' }}>[{v}]</span>
              ))}
            </div>
          )}
        </div>
      )}

      {step >= 3 && fields.length > 0 && (
        <div className="admin-section" style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 12 }}>Configurar campos ({fields.length})</h3>
          <p style={{ fontSize: '0.8rem', color: '#718096', margin: '0 0 12px' }}>
            Si un campo corresponde a un dato que el sistema ya conoce del guardia, elígelo en "Autocompletar con" para que no haya que escribirlo a mano cada vez.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '0 0 12px' }}>
            <button type="button" className="btn-secondary" onClick={handleSugerir}>
              Sugerir autocompletado
            </button>
            <span style={{ fontSize: '0.78rem', color: '#718096' }}>
              Busca nombres parecidos entre las variables y los datos del guardia. Solo completa los que están en "Manual".
            </span>
          </div>
          {avisoSugerencia && (
            <p style={{ fontSize: '0.8rem', color: '#975a16', margin: '0 0 12px' }}>{avisoSugerencia}</p>
          )}
          {sugeridos.size > 0 && (
            <div style={{ background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210', borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: '0.82rem' }}>
              Se sugirió automáticamente el autocompletado de {sugeridos.size} campo(s) por el parecido de su nombre. <strong>Revisa que cada uno sea el dato correcto</strong> antes de guardar; puedes cambiarlos o dejarlos en "Manual".
            </div>
          )}
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Variable</th>
                  <th>Etiqueta</th>
                  <th>Autocompletar con</th>
                  <th style={{ textAlign: 'center' }}>Requerido</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f, i) => (
                  <tr key={f.variableName}>
                    <td style={{ fontFamily: 'monospace', color: '#6b46c1' }}>[{f.variableName}]</td>
                    <td>
                      <input className="campo-tabla" value={f.label} onChange={(e) => updateField(i, { label: e.target.value })} />
                    </td>
                    <td>
                      <select className="campo-tabla" value={f.systemField || ''} onChange={(e) => updateField(i, { systemField: e.target.value || null })}>
                        <option value="">Manual (se llena al generar)</option>
                        <optgroup label="Datos del sistema">
                          {systemFields.filter((sf) => !sf.personalizado).map((sf) => <option key={sf.code} value={sf.code}>{sf.label}</option>)}
                        </optgroup>
                        {systemFields.some((sf) => sf.personalizado) && (
                          <optgroup label="Campos que agregaste a la ficha">
                            {systemFields.filter((sf) => sf.personalizado).map((sf) => <option key={sf.code} value={sf.code}>{sf.label}</option>)}
                          </optgroup>
                        )}
                        {/* El campo de la ficha vinculado ya no existe (se eliminó): se muestra para poder cambiarlo. */}
                        {f.systemField && systemFields.length > 0 && !systemFields.some((sf) => sf.code === f.systemField) && (
                          <option value={f.systemField}>(campo eliminado de la ficha)</option>
                        )}
                      </select>
                      {sugeridos.has(f.variableName) && (
                        <span style={{ display: 'block', fontSize: '0.72rem', color: '#975a16', marginTop: 2 }}>Sugerido — revísalo</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <input type="checkbox" checked={f.isRequired !== false} onChange={(e) => updateField(i, { isRequired: e.target.checked })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <button className="btn-secondary" onClick={() => navigate('/rrhh/contracts')}>Cancelar</button>
        {step >= 3 && (
          <button className="auth-btn" onClick={handleSave} disabled={saving}>
            {saving ? 'Guardando...' : 'Guardar plantilla'}
          </button>
        )}
      </div>
    </div>
  );
}

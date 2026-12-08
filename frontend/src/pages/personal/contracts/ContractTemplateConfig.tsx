import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Upload, Link as LinkIcon, CheckCircle2, Settings2 } from 'lucide-react';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import DatosContratoConfigModal from '../../../components/personal/DatosContratoConfigModal';
import {
  getContractTemplate,
  createContractTemplate,
  updateContractTemplate,
  downloadContractTemplateFromDrive,
  uploadContractTemplateDocx,
  detectContractTemplateVariables,
  saveContractTemplateFields,
  getContractSystemFields,
  getContractDatosContrato,
  getContractTemplateTypes,
  getContractTemplates,
  createContractDatoContrato,
  type ContractField,
  type ContractSystemField,
  type ContractSystemFieldGroup,
  type ContractDatoContrato,
} from '../../../services/personal.service';
import ValorDatoContratoInput from '../../../components/personal/ValorDatoContratoInput';
import { errorValorDato, nombreTipoDato } from '../../../utils/datoContratoTipo';
import { sugerirCampoSistema } from '../../../utils/sugerirCampoSistema';
import { etiquetaDeVariable, etiquetaLegible } from '../../../utils/etiquetaVariable';

const NEW_TYPE_OPTION = '__new__';
const MAX_DOCX_MB = 10;
// Formatos que el servidor reconoce; los que no son .docx los convierte él a Word.
const EXTENSIONES_PLANTILLA = ['.docx', '.docm', '.dotx', '.doc', '.dot', '.odt', '.rtf'];

// «Autocompletar con»: de dónde sale cada dato, en este orden. Dentro de cada grupo
// van primero los datos fijos y luego los campos que la empresa agregó a la ficha.
const GRUPOS_AUTOCOMPLETAR: Array<{ clave: ContractSystemFieldGroup; titulo: string }> = [
  { clave: 'PERSONAL', titulo: 'Datos personales del guardia' },
  { clave: 'LABORAL', titulo: 'Datos laborales del guardia' },
  { clave: 'CONTRATO', titulo: 'Datos del contrato' },
];

// Ancho reservado a la derecha del desplegable para el aviso «Sugerido»: así todos los
// desplegables miden lo mismo y quedan alineados, tengan o no el aviso.
const ANCHO_AVISO_SUGERIDO = 74;

// Opción del desplegable «Autocompletar con» que crea un dato del contrato con el nombre del campo.
const OPCION_CREAR_DATO = '__crear_dato__';
// Marca, en «autoLlenados», de la ciudad de firma (los datos propios usan su key).
const AUTO_CIUDAD = '__ciudad__';

// Mismo aviso que «Generar documento»: una etiqueta «Auto» junto al nombre, no una línea más debajo.
const chipAuto = (
  <span
    title="Llenado automático — puedes editarlo"
    style={{ flexShrink: 0, fontSize: '0.65rem', fontWeight: 700, color: '#2b6cb0', background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 999, padding: '0 7px', lineHeight: 1.5 }}
  >
    Auto
  </span>
);

// Cómo se muestra un vínculo cuyo código ya no está entre los datos que se ofrecen.
function textoDatoAusente(codigo: string, datos: ContractDatoContrato[]): string {
  if (codigo.startsWith('CAMPO:')) return '(campo eliminado de la ficha)';
  if (datos.some((d) => d.sistema && !d.activo && d.codigo === codigo)) return '(eliminado de la lista; se sigue llenando)';
  return '(dato eliminado)';
}

export default function ContractTemplateConfig() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [name, setName] = useState('');
  const [type, setType] = useState('');
  const [addingNewType, setAddingNewType] = useState(false);
  const [existingTypes, setExistingTypes] = useState<string[]>([]);
  const [tiposCargados, setTiposCargados] = useState(false);
  const [driveUrl, setDriveUrl] = useState('');
  // Ciudad que se escribe sola en las variables enlazadas a «Ciudad de firma».
  const [ciudadFirma, setCiudadFirma] = useState('');
  // Datos propios del contrato (Jornada, Plazo...): su definición es de la empresa y su valor, de esta plantilla.
  const [datosDef, setDatosDef] = useState<ContractDatoContrato[]>([]);
  const [datosDefCargados, setDatosDefCargados] = useState(false);
  const [datosContrato, setDatosContrato] = useState<Record<string, string>>({});
  const [configurandoDatos, setConfigurandoDatos] = useState(false);
  // La plantilla ya se leyó del servidor (o es nueva): recién ahí se llenan solos los vacíos.
  const [plantillaCargada, setPlantillaCargada] = useState(!isEdit);
  // Última ciudad de firma usada en otra plantilla de la empresa ('' si ninguna). null = aún no se sabe.
  const [ultimaCiudad, setUltimaCiudad] = useState<string | null>(null);
  // Qué valores de «Datos del contrato de esta plantilla» se pusieron solos (se quita la marca al editarlos).
  const [autoLlenados, setAutoLlenados] = useState<Set<string>>(new Set());
  const [creandoDato, setCreandoDato] = useState<string | null>(null);
  const datoInputRefs = useRef<Record<string, HTMLElement | null>>({});
  const [datoPorEnfocar, setDatoPorEnfocar] = useState<string | null>(null);
  const datosRevisados = useRef<Set<string>>(new Set());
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
  // El aviso de error sale arriba; los botones que lo provocan están más abajo, así que se lleva a la vista.
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // Datos del contrato configurables y lo que «Autocompletar con» ofrece: se recargan cuando la ventana de configuración cambia algo.
  const cargarDatosContrato = () => {
    getContractSystemFields().then(setSystemFields).catch(() => setSystemFields([]));
    getContractDatosContrato()
      .then((d) => { setDatosDef(d); setDatosDefCargados(true); })
      .catch(() => setDatosDef([]));
  };

  useEffect(() => {
    cargarDatosContrato();
    getContractTemplateTypes()
      .then(setExistingTypes)
      .catch(() => setExistingTypes([]))
      .finally(() => setTiposCargados(true));
    // La ciudad de la plantilla más reciente que tenga una: casi siempre es la misma en toda la empresa.
    getContractTemplates()
      .then((ts) => {
        const conCiudad = ts
          .filter((t) => t.id !== (id ? +id : -1) && (t.ciudadFirma || '').trim())
          .sort((a, b) => b.id - a.id);
        setUltimaCiudad((conCiudad[0]?.ciudadFirma || '').trim());
      })
      .catch(() => setUltimaCiudad(''));
  }, []);

  // Lo que la plantilla tiene vacío se llena solo: la ciudad con la última usada y cada dato propio con su
  // valor habitual. Se marca para que se vea «Llenado automático — puedes editarlo»; nada se guarda hasta
  // pulsar un botón de guardar, como el resto de la pantalla.
  useEffect(() => {
    if (!plantillaCargada) return;
    if (ultimaCiudad && !ciudadFirma.trim()) {
      setCiudadFirma(ultimaCiudad);
      setAutoLlenados((prev) => new Set(prev).add(AUTO_CIUDAD));
    }
  }, [plantillaCargada, ultimaCiudad]);

  useEffect(() => {
    if (!plantillaCargada || !datosDefCargados) return;
    const nuevos: Record<string, string> = {};
    for (const d of datosDef) {
      // Cada dato se llena solo una vez: si la persona luego lo borra, no vuelve a aparecer.
      if (d.sistema || !d.activo || !d.valorHabitual || datosRevisados.current.has(d.key)) continue;
      datosRevisados.current.add(d.key);
      if (!(datosContrato[d.key] ?? '').trim()) nuevos[d.key] = d.valorHabitual;
    }
    const claves = Object.keys(nuevos);
    if (!claves.length) return;
    setDatosContrato((prev) => ({ ...prev, ...nuevos }));
    setAutoLlenados((prev) => { const s = new Set(prev); claves.forEach((k) => s.add(k)); return s; });
  }, [plantillaCargada, datosDefCargados, datosDef]);

  // Tras crear un dato desde la tabla, se lleva a la persona a escribir su valor.
  useEffect(() => {
    if (!datoPorEnfocar) return;
    const input = datoInputRefs.current[datoPorEnfocar];
    if (!input) return;
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input.focus({ preventScroll: true });
    setDatoPorEnfocar(null);
  }, [datoPorEnfocar, datosDef]);

  const quitarAuto = (clave: string) =>
    setAutoLlenados((prev) => {
      if (!prev.has(clave)) return prev;
      const s = new Set(prev);
      s.delete(clave);
      return s;
    });

  useEffect(() => { if (isEdit && id) loadTemplate(+id); }, [id]);

  // Si el tipo cargado (o el que se está escribiendo) no está en la lista de
  // tipos existentes, mostramos el campo de texto libre en vez del select.
  // Solo se decide cuando la lista ya llegó: antes, «Contrato» parecería nuevo.
  useEffect(() => {
    if (tiposCargados && type && !existingTypes.includes(type) && !addingNewType) {
      setAddingNewType(true);
    }
  }, [tiposCargados, existingTypes, type, addingNewType]);

  const loadTemplate = async (tid: number) => {
    try {
      const t = await getContractTemplate(tid);
      setName(t.name);
      setType(t.type);
      setDriveUrl(t.driveUrl || '');
      setCiudadFirma(t.ciudadFirma || '');
      setDatosContrato(t.datosContrato || {});
      // Una etiqueta que es el nombre crudo de la variable (ANIO, FECHA EN LETRAS) se muestra legible;
      // queda guardada al pulsar «Guardar plantilla».
      setFields((t.fields || []).map((f) => ({ ...f, label: etiquetaLegible(f.label, f.variableName) })));
      if (t.docxPath) setDocxCargado(true);
      // Una plantilla sin enlace pero con documento es de las que se subieron como archivo.
      if (t.docxPath && !t.driveUrl) setOrigen('archivo');
      if (t.driveUrl || t.docxPath) setStep(2);
      if (t.fields?.length) setStep(3);
      setPlantillaCargada(true);
    } catch {
      navigate('/rrhh/contracts');
    }
  };

  // Vacío = sin ciudad (el servidor lo guarda como vacío; no se manda null porque lo rechaza).
  const ciudadNormalizada = ciudadFirma.trim();

  const datosPropios = datosDef.filter((d) => !d.sistema && d.activo).sort((a, b) => a.order - b.order);
  // Solo se mandan los valores de datos propios que siguen existiendo. Si la lista de datos no cargo,
  // no se manda nada: así un fallo de carga nunca borra lo ya guardado.
  const datosParaEnviar = (): Record<string, string> | undefined => {
    if (!datosDefCargados) return undefined;
    const out: Record<string, string> = {};
    for (const d of datosPropios) {
      const v = (datosContrato[d.key] ?? '').trim();
      if (v) out[d.key] = v;
    }
    return out;
  };

  // Datos propios cuyo valor no encaja con su tipo (por ejemplo, se cambió el tipo después de escribirlo).
  const errorDeDato = (d: ContractDatoContrato) => errorValorDato(d.tipo, datosContrato[d.key] ?? '', d.opciones);
  const datosConError = datosPropios.filter((d) => errorDeDato(d));

  /** Antes de guardar: si un dato no encaja con su tipo, se avisa y se lleva a la persona a él. */
  const datosValidos = () => {
    const primero = datosConError[0];
    if (!primero) return true;
    setError(
      datosConError.length === 1
        ? `Corrige «${primero.label}» en «Datos del contrato»: ${errorDeDato(primero)}`
        : `Corrige ${datosConError.length} datos marcados en rojo en «Datos del contrato».`,
    );
    const el = datoInputRefs.current[primero.key];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  };

  const handleDownload = async () => {
    setError('');
    if (!name.trim()) { setError('Ponle un nombre a la plantilla.'); return; }
    if (!type.trim()) { setError('Elige o escribe el tipo de documento.'); return; }
    if (!datosValidos()) return;
    if (!driveUrl.trim() || !/(drive|docs)\.google\.com/.test(driveUrl)) {
      setError('Pega un link válido de Google Drive o de un Google Doc.');
      return;
    }
    setDownloading(true);
    try {
      let tid = isEdit ? +id! : null;
      if (!isEdit) {
        const created = await createContractTemplate({ name, type, driveUrl, ciudadFirma: ciudadNormalizada, datosContrato: datosParaEnviar() });
        tid = created.id;
      } else {
        await updateContractTemplate(+id!, { name, type, driveUrl, ciudadFirma: ciudadNormalizada, datosContrato: datosParaEnviar() });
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
    if (!datosValidos()) return;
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
        const created = await createContractTemplate({ name, type, ciudadFirma: ciudadNormalizada, datosContrato: datosParaEnviar() });
        tid = created.id;
      } else {
        await updateContractTemplate(+id!, { name, type, ciudadFirma: ciudadNormalizada, datosContrato: datosParaEnviar() });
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
        const label = etiquetaLegible(existing?.label, v) || etiquetaDeVariable(v);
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

  // «Crear como dato del contrato» desde el desplegable: crea el dato con el nombre del campo, lo deja
  // vinculado y lleva a escribir su valor en «Datos del contrato de esta plantilla».
  const crearDatoDesdeCampo = async (idx: number) => {
    const campo = fields[idx];
    if (!campo) return;
    const nombre = (campo.label || etiquetaDeVariable(campo.variableName)).trim();
    setError('');
    setCreandoDato(campo.variableName);
    try {
      const creado = await createContractDatoContrato(nombre);
      updateField(idx, { systemField: `CONTRATO:${creado.key}` });
      datosRevisados.current.add(creado.key);
      setDatosDef((prev) => [...prev, creado]);
      getContractSystemFields().then(setSystemFields).catch(() => {});
      setDatoPorEnfocar(creado.key);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo crear el dato del contrato. Inténtalo de nuevo.');
    } finally {
      setCreandoDato(null);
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
        : 'No encontré campos que se parezcan a datos conocidos; quedan en manual.',
    );
  };

  const handleSave = async () => {
    if (!id) return;
    if (!name.trim()) { setError('El nombre es requerido.'); return; }
    if (!type.trim()) { setError('Elige o escribe el tipo de documento.'); return; }
    if (!datosValidos()) return;
    setSaving(true);
    setError('');
    try {
      await updateContractTemplate(+id, { name, type, ciudadFirma: ciudadNormalizada, datosContrato: datosParaEnviar() });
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
        <div ref={errorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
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
                style={{ display: 'none' }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary" onClick={() => fileInputRef.current?.click()} disabled={subiendo}>
                  <Upload size={15} /> {docxCargado ? 'Cambiar archivo' : 'Elegir archivo'}
                </button>
                {(nombreArchivo || !docxCargado) && (
                  <span style={{ fontSize: '0.85rem', color: docxCargado ? '#2d3748' : '#718096', fontWeight: docxCargado ? 600 : 400, wordBreak: 'break-all' }}>
                    {docxCargado ? nombreArchivo : 'Ningún archivo elegido'}
                  </span>
                )}
              </div>
              <p style={{ fontSize: '0.75rem', color: '#718096', margin: '6px 0 0' }}>
                Word (.docx, .doc, .dotx, .docm), LibreOffice (.odt) o RTF, máximo {MAX_DOCX_MB} MB. Los que no son .docx se convierten solos a Word. Un PDF no sirve porque no se puede editar. Al elegirlo se sube de inmediato.
              </p>
              {subiendo && <p style={{ fontSize: '0.78rem', color: '#718096', margin: '6px 0 0' }}>Subiendo...</p>}
              {!subiendo && docxCargado && !driveUrl && (
                <p style={{ fontSize: '0.78rem', color: '#276749', margin: '6px 0 0', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <CheckCircle2 size={13} /> Archivo cargado. Para reemplazarlo, usa «Cambiar archivo».
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="admin-section" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
          <h3 style={{ margin: 0 }}>Datos del contrato de esta plantilla</h3>
          <button
            type="button"
            className="btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem' }}
            onClick={() => setConfigurandoDatos(true)}
          >
            <Settings2 size={14} /> Configurar datos del contrato
          </button>
        </div>
        <p style={{ fontSize: '0.8rem', color: '#718096', margin: '0 0 12px' }}>
          Valores fijos de esta plantilla. Se escriben solos en cada documento cuando enlazas una variable con ellos en «Autocompletar con → Datos del contrato».
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px 16px', alignItems: 'flex-start' }}>
          <div className="form-group" style={{ margin: 0, minWidth: 0 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Ciudad de firma</span>
              {autoLlenados.has(AUTO_CIUDAD) && chipAuto}
            </label>
            <input
              value={ciudadFirma}
              onChange={(e) => { setCiudadFirma(e.target.value); quitarAuto(AUTO_CIUDAD); }}
              placeholder="Ej: Guayaquil"
              maxLength={120}
            />
          </div>
          {datosPropios.map((d) => {
            const errorDato = errorDeDato(d);
            return (
              <div
                key={d.key}
                className="form-group"
                // Un texto largo ocupa las dos columnas para que se lea bien.
                style={{ margin: 0, minWidth: 0, ...(d.tipo === 'TEXTO_LARGO' ? { gridColumn: '1 / -1' } : {}) }}
              >
                <label htmlFor={`dato-${d.key}`} style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }} title={d.label}>{d.label}</span>
                  {d.tipo && d.tipo !== 'TEXTO' && (
                    <span style={{ fontSize: '0.7rem', fontWeight: 500, color: '#94a3b8', whiteSpace: 'nowrap' }}>{nombreTipoDato(d.tipo)}</span>
                  )}
                  {autoLlenados.has(d.key) && chipAuto}
                </label>
                <ValorDatoContratoInput
                  id={`dato-${d.key}`}
                  inputRef={(el) => { datoInputRefs.current[d.key] = el; }}
                  tipo={d.tipo}
                  opciones={d.opciones}
                  value={datosContrato[d.key] ?? ''}
                  onChange={(v) => { setDatosContrato((prev) => ({ ...prev, [d.key]: v })); quitarAuto(d.key); }}
                  invalido={!!errorDato}
                />
                {errorDato && <span style={{ display: 'block', marginTop: 4, fontSize: '0.72rem', color: '#c53030' }}>{errorDato}</span>}
              </div>
            );
          })}
        </div>
        {datosDefCargados && datosPropios.length === 0 && (
          <p style={{ fontSize: '0.78rem', color: '#718096', margin: '12px 0 0' }}>
            Aún no hay otros datos del contrato (por ejemplo, Jornada o Plazo). Créalos con «Configurar datos del contrato» y aquí escribirás su valor para esta plantilla.
          </p>
        )}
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
            Si un campo corresponde a un dato que el sistema ya conoce (del guardia, de la empresa o del propio contrato, como la fecha o la ciudad de firma), elígelo en "Autocompletar con" para que no haya que escribirlo a mano cada vez. Al generar el documento siempre podrás corregirlo.
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '0 0 12px' }}>
            <button type="button" className="btn-secondary" onClick={handleSugerir}>
              Sugerir autocompletado
            </button>
            <span style={{ fontSize: '0.78rem', color: '#718096' }}>
              Busca nombres parecidos entre las variables y los datos disponibles (guardia, empresa y contrato). Solo completa los que están en "Manual".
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
            <table className="tasks-table" style={{ tableLayout: 'fixed', width: '100%' }}>
              <colgroup>
                <col style={{ width: '24%' }} />
                <col style={{ width: '28%' }} />
                <col style={{ width: '38%' }} />
                <col style={{ width: '10%' }} />
              </colgroup>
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
                  <tr key={f.variableName} style={{ verticalAlign: 'middle' }}>
                    <td style={{ fontFamily: 'monospace', color: '#6b46c1', verticalAlign: 'middle', overflowWrap: 'anywhere' }}>[{f.variableName}]</td>
                    <td style={{ verticalAlign: 'middle' }}>
                      <input className="campo-tabla" value={f.label} onChange={(e) => updateField(i, { label: e.target.value })} />
                    </td>
                    <td style={{ verticalAlign: 'middle' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <select
                          className="campo-tabla"
                          style={{
                            flex: 1,
                            minWidth: 0,
                            ...(sugeridos.has(f.variableName) ? { borderColor: '#d69e2e', background: '#fffbeb' } : null),
                          }}
                          value={creandoDato === f.variableName ? OPCION_CREAR_DATO : (f.systemField || '')}
                          disabled={creandoDato === f.variableName}
                          onChange={(e) => {
                            if (e.target.value === OPCION_CREAR_DATO) { void crearDatoDesdeCampo(i); return; }
                            updateField(i, { systemField: e.target.value || null });
                          }}
                        >
                          <option value="">Manual (se llena al generar)</option>
                          {/* Un campo que no es del guardia ni del sistema (Jornada, Plazo…): se crea aquí mismo. */}
                          {(!f.systemField || creandoDato === f.variableName) && (
                            <option value={OPCION_CREAR_DATO}>
                              {creandoDato === f.variableName
                                ? 'Creando dato del contrato...'
                                : `+ Crear «${(f.label || etiquetaDeVariable(f.variableName)).trim()}» como dato del contrato`}
                            </option>
                          )}
                          {GRUPOS_AUTOCOMPLETAR.map((g) => {
                            const delGrupo = systemFields
                              .filter((sf) => (sf.grupo ?? 'PERSONAL') === g.clave)
                              // Fijos primero, personalizados después (sin marcarlos distinto).
                              .sort((x, y) => Number(!!x.personalizado) - Number(!!y.personalizado));
                            if (delGrupo.length === 0) return null;
                            return (
                              <optgroup key={g.clave} label={g.titulo}>
                                {delGrupo.map((sf) => <option key={sf.code} value={sf.code}>{sf.label}</option>)}
                              </optgroup>
                            );
                          })}
                          {/* El dato vinculado ya no se ofrece (se eliminó): se muestra para poder cambiarlo. */}
                          {f.systemField && systemFields.length > 0 && !systemFields.some((sf) => sf.code === f.systemField) && (
                            <option value={f.systemField}>{textoDatoAusente(f.systemField, datosDef)}</option>
                          )}
                        </select>
                        {sugeridos.size > 0 && (
                          <span style={{ flex: `0 0 ${ANCHO_AVISO_SUGERIDO}px`, textAlign: 'center' }}>
                            {sugeridos.has(f.variableName) && (
                              <span
                                title="El sistema eligió este dato por el parecido con el nombre de la variable. Revísalo antes de guardar."
                                style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, background: '#fef3c7', color: '#975a16', border: '1px solid #f6e05e', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                              >
                                Sugerido
                              </span>
                            )}
                          </span>
                        )}
                      </div>
                    </td>
                    <td style={{ textAlign: 'center', verticalAlign: 'middle' }}>
                      <input type="checkbox" checked={f.isRequired !== false} onChange={(e) => updateField(i, { isRequired: e.target.checked })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {configurandoDatos && (
        <DatosContratoConfigModal
          onClose={() => setConfigurandoDatos(false)}
          onChanged={cargarDatosContrato}
        />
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

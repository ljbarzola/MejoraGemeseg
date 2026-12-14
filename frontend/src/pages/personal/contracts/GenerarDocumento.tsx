import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Info, X } from 'lucide-react';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import {
  getContractTemplates,
  getContractAutofill,
  generateContract,
  resolveContractFileUrl,
  type ContractTemplate,
  type ContractAutofillField,
} from '../../../services/personal.service';
import EmpleadoSelect from '../../../components/custodias/EmpleadoSelect';
import { agruparCamposDocumento } from '../../../utils/agruparCamposDocumento';
import { etiquetaLegible } from '../../../utils/etiquetaVariable';
import {
  leerBorrador,
  guardarBorrador,
  borrarBorrador,
  leerRetornoPendiente,
  guardarRetornoPendiente,
  borrarRetornoPendiente,
} from '../../../utils/borradorDocumento';

// Ruta donde se abre la ficha del guardia: no tiene pantalla propia, es una ventana (GuardiaFichaModal)
// que se abre desde la lista de Guardias de RRHH.
const RUTA_GUARDIAS_RRHH = '/rrhh/guardias';

export default function GenerarDocumento() {
  const navigate = useNavigate();

  // Si la persona salió a completar la ficha del guardia, al volver se preselecciona la misma
  // plantilla y el mismo guardia (se lee una sola vez, al abrir la pantalla).
  const [retornoPendiente] = useState(() => leerRetornoPendiente());
  useEffect(() => {
    if (retornoPendiente) borrarRetornoPendiente();
  }, [retornoPendiente]);

  // Dos formas de generar el mismo documento:
  //  - 'GUARDIA': se elige a alguien del padron y sus datos se autocompletan.
  //  - 'MANUAL' : no se elige a nadie (el documento es para un tercero, o para
  //               un guardia que todavia no tiene ficha) y se escribe todo a
  //               mano. La cedula deja de ser obligatoria.
  const [modo, setModo] = useState<'GUARDIA' | 'MANUAL'>('GUARDIA');
  const [guardia, setGuardia] = useState(() =>
    retornoPendiente ? { nombre: retornoPendiente.nombre, cedula: retornoPendiente.cedula } : { nombre: '', cedula: '' },
  );
  const [nombreManual, setNombreManual] = useState('');
  const [templates, setTemplates] = useState<ContractTemplate[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(() => retornoPendiente?.templateId ?? null);
  const [loadingTemplates, setLoadingTemplates] = useState(true);
  const [loadingAutofill, setLoadingAutofill] = useState(false);
  const [fields, setFields] = useState<ContractAutofillField[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  // Lo que el sistema llenó solo (de la ficha, la empresa o el contrato). Mientras el valor
  // siga igual se avisa «Llenado automático»; si la persona lo corrige, el aviso desaparece.
  const [autoValues, setAutoValues] = useState<Record<string, string>>({});
  // Lo que devolvió el servidor, tal cual: sirve para saber qué campos corrigió la persona a mano
  // (los únicos que valen la pena guardar en el borrador).
  const [baseValues, setBaseValues] = useState<Record<string, string>>({});
  // Campos recuperados del borrador al cargar, y si el aviso «Recuperamos lo que tenías escrito» sigue a la vista.
  const [borradorKeys, setBorradorKeys] = useState<string[]>([]);
  const [avisoBorrador, setAvisoBorrador] = useState(false);
  // Grupos de campos desplegados. Se decide al cargar (abiertos los que tienen faltantes) y no
  // cambia mientras se escribe, para que un grupo no se cierre en la cara de quien lo está llenando.
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [generating, setGenerating] = useState(false);
  const [preguntarDestino, setPreguntarDestino] = useState(false);
  const [error, setError] = useState('');
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  // Qué pasó con la copia en Drive: el PDF siempre se genera, pero la subida
  // puede fallar sin que el servidor lo diga; aquí se le dice a quien generó.
  const [resultDrive, setResultDrive] = useState<{ ok: boolean; url: string | null; destino: 'general' | 'guardia' } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Set<string>>(new Set());
  const [templateError, setTemplateError] = useState(false);

  const templateSelectRef = useRef<HTMLSelectElement>(null);
  const fieldInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const errorRef = useRef<HTMLDivElement>(null);

  // El banner de error se pinta arriba; si la persona ya bajó a los campos, hay que llevarlo a la vista.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  useEffect(() => {
    setLoadingTemplates(true);
    getContractTemplates()
      .then((lista) => {
        setTemplates(lista);
        // Una plantilla preseleccionada al volver de la ficha puede haberse borrado entre tanto.
        setTemplateId((prev) => (prev && !lista.some((t) => t.id === prev) ? null : prev));
      })
      .catch(() => setTemplates([]))
      .finally(() => setLoadingTemplates(false));
  }, []);

  // En modo manual no hay cédula con la que buscar los datos del guardia, pero igual se piden
  // los campos de la plantilla: llegan llenos los del contrato y la empresa (fecha, ciudad,
  // representante…) y vacíos los demás, para llenarlos a mano.
  const cedulaAutofill = modo === 'GUARDIA' ? guardia.cedula : '';
  const listoParaCargarCampos = modo === 'GUARDIA' ? Boolean(guardia.cedula) : true;
  // El nombre escrito a mano no debe volver a pedir los campos en cada tecla (se perdería lo
  // que ya se corrigió): se lee en el momento de pedirlos.
  const nombreActualRef = useRef('');
  nombreActualRef.current = modo === 'GUARDIA' ? guardia.nombre : nombreManual;

  useEffect(() => {
    setFields([]);
    setValues({});
    setAutoValues({});
    setBaseValues({});
    setBorradorKeys([]);
    setAvisoBorrador(false);
    setAbiertos({});
    if (!listoParaCargarCampos || !templateId) return;
    let vigente = true;
    setLoadingAutofill(true);
    setError('');
    getContractAutofill(templateId, cedulaAutofill, nombreActualRef.current)
      .then((f) => {
        if (!vigente) return;
        const base: Record<string, string> = Object.fromEntries(f.map((x) => [x.variableName, x.value || '']));
        let valores = base;
        const restauradas: string[] = [];
        // Borrador (solo con un guardia elegido): se reaplica únicamente lo que la persona había
        // escrito distinto de lo automático. Lo que nunca tocó queda con el valor fresco del servidor.
        const borrador = cedulaAutofill ? leerBorrador(templateId, cedulaAutofill) : null;
        if (borrador) {
          const nombres = new Set(f.map((x) => x.variableName));
          valores = { ...base };
          for (const [k, v] of Object.entries(borrador.typed)) {
            if (nombres.has(k) && typeof v === 'string' && v !== base[k]) {
              valores[k] = v;
              restauradas.push(k);
            }
          }
        }
        setFields(f);
        setBaseValues(base);
        setValues(valores);
        setBorradorKeys(restauradas);
        setAvisoBorrador(restauradas.length > 0);
        setAutoValues(Object.fromEntries(
          f.filter((x) => x.systemField && (x.value || '').trim() !== '').map((x) => [x.variableName, x.value]),
        ));
        // Abiertos los grupos con algún dato obligatorio vacío; el resto queda recogido.
        const aperturas: Record<string, boolean> = {};
        for (const g of agruparCamposDocumento(f)) {
          aperturas[g.clave] = g.campos.some((c) => c.isRequired !== false && !(valores[c.variableName] || '').trim());
        }
        setAbiertos(aperturas);
      })
      .catch(() => {
        if (vigente) setError('No se pudieron cargar los datos del documento. Elige la plantilla otra vez o inténtalo en un momento.');
      })
      .finally(() => { if (vigente) setLoadingAutofill(false); });
    return () => { vigente = false; };
  }, [listoParaCargarCampos, cedulaAutofill, templateId]);

  // En «llenar a mano», lo que se escribe en «A nombre de» se copia a los campos vinculados a
  // «Nombre completo», salvo que la persona ya los haya corregido a mano.
  const nombreSincronizadoRef = useRef('');
  useEffect(() => {
    if (modo === 'GUARDIA') return;
    const anterior = nombreSincronizadoRef.current;
    nombreSincronizadoRef.current = nombreManual;
    const vinculados = fields.filter((f) => f.systemField === 'NOMBRE').map((f) => f.variableName);
    if (!vinculados.length) return;
    setValues((prev) => {
      const next = { ...prev };
      for (const v of vinculados) {
        if (!prev[v] || prev[v] === anterior) next[v] = nombreManual;
      }
      return next;
    });
  }, [modo, nombreManual, fields]);

  const selectedTemplate = templates.find((t) => t.id === templateId);
  const guardiaEscritaSinSeleccionar =
    modo === 'GUARDIA' && guardia.nombre.trim() !== '' && !guardia.cedula;
  const nombreDocumento = modo === 'GUARDIA' ? guardia.nombre : nombreManual;

  // Campos que la persona cambió respecto de lo que trajo el servidor (lo que vale la pena guardar).
  const camposEscritos = (): Record<string, string> => {
    const typed: Record<string, string> = {};
    for (const f of fields) {
      const v = values[f.variableName] ?? '';
      if (v !== (baseValues[f.variableName] ?? '')) typed[f.variableName] = v;
    }
    return typed;
  };

  // Autoguardado del borrador (con un guardia elegido): así, salir sin querer no pierde lo escrito.
  useEffect(() => {
    if (resultUrl || loadingAutofill || !templateId || !cedulaAutofill || fields.length === 0) return;
    const t = window.setTimeout(() => {
      const typed = camposEscritos();
      if (Object.keys(typed).length === 0) {
        borrarBorrador(templateId, cedulaAutofill);
        return;
      }
      guardarBorrador({
        templateId,
        templateName: templates.find((x) => x.id === templateId)?.name || '',
        cedula: cedulaAutofill,
        nombre: guardia.nombre,
        typed,
      });
    }, 500);
    return () => window.clearTimeout(t);
    // camposEscritos lee values/baseValues/fields, que ya están en las dependencias.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values, baseValues, fields, resultUrl, loadingAutofill, templateId, cedulaAutofill, guardia.nombre, templates]);

  const reset = () => {
    setModo('GUARDIA');
    setGuardia({ nombre: '', cedula: '' });
    setNombreManual('');
    setTemplateId(null);
    setFields([]);
    setValues({});
    setAutoValues({});
    setResultUrl(null);
    setResultDrive(null);
    setError('');
    setFieldErrors(new Set());
    setTemplateError(false);
  };

  const focusAndScroll = (el: HTMLElement | null) => {
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  };

  const generar = async (guardarEn: 'general' | 'guardia') => {
    if (!templateId) return;
    setGenerating(true);
    setError('');
    setPreguntarDestino(false);
    try {
      const trimmedValues = Object.fromEntries(
        Object.entries(values).map(([k, v]) => [k, (v ?? '').trim()]),
      );
      const contract = await generateContract({
        templateId,
        cedula: modo === 'GUARDIA' ? guardia.cedula : '',
        nombreGuardia: nombreDocumento.trim(),
        fieldValues: trimmedValues,
        guardarEn,
      });
      // Ya se generó: el borrador de esta plantilla + guardia deja de hacer falta.
      if (modo === 'GUARDIA' && guardia.cedula) borrarBorrador(templateId, guardia.cedula);
      setResultUrl(contract.generatedUrl);
      setResultDrive({ ok: Boolean(contract.driveFileId), url: contract.driveUrl || null, destino: guardarEn });
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo generar el documento.');
    } finally {
      setGenerating(false);
    }
  };

  const gruposCampos = agruparCamposDocumento(fields);

  // Datos obligatorios que siguen vacíos; se recalcula con cada tecla.
  const faltantes = fields.filter((f) => f.isRequired !== false && !(values[f.variableName] || '').trim());
  const faltanSet = new Set(faltantes.map((f) => f.variableName));
  // PUESTO y HORARIO ya no están en la ficha (salen del cargo y del turno del puesto): se escriben aquí mismo, no en la ficha.
  const faltanEnLaFicha = faltantes.some((f) => f.systemField !== 'PUESTO' && f.systemField !== 'HORARIO');

  // Despliega el grupo del campo (si estaba recogido) y lleva la vista y el cursor hasta él.
  const irAlCampo = (variableName: string) => {
    const g = gruposCampos.find((x) => x.campos.some((c) => c.variableName === variableName));
    if (g) setAbiertos((prev) => ({ ...prev, [g.clave]: true }));
    window.setTimeout(() => focusAndScroll(fieldInputRefs.current[variableName]), 60);
  };

  // «Completar en la ficha del guardia»: se guarda el borrador, se deja anotado a qué plantilla y
  // guardia volver y se abre la lista de Guardias de RRHH, donde está la ficha.
  const completarEnFicha = () => {
    if (!templateId || !guardia.cedula) return;
    guardarBorrador({
      templateId,
      templateName: selectedTemplate?.name || '',
      cedula: guardia.cedula,
      nombre: guardia.nombre,
      typed: camposEscritos(),
    });
    guardarRetornoPendiente({ templateId, cedula: guardia.cedula, nombre: guardia.nombre });
    navigate(RUTA_GUARDIAS_RRHH, {
      state: { abrirFicha: { name: guardia.nombre, cedula: guardia.cedula }, volverA: '/rrhh/contracts/generar' },
    });
  };

  const descartarBorrador = () => {
    if (templateId && cedulaAutofill) borrarBorrador(templateId, cedulaAutofill);
    // Los campos recuperados vuelven a lo que dice el servidor.
    setValues((prev) => ({ ...prev, ...Object.fromEntries(borradorKeys.map((k) => [k, baseValues[k] ?? ''])) }));
    setBorradorKeys([]);
    setAvisoBorrador(false);
  };

  const renderCampo = (f: ContractAutofillField) => {
    const falta = faltanSet.has(f.variableName);
    const conError = fieldErrors.has(f.variableName);
    const etiqueta = etiquetaLegible(f.label, f.variableName);
    // «Auto» en la etiqueta en vez de una línea de nota debajo de cada campo: así cada fila mide lo
    // mismo y la rejilla no se estira. Desaparece en cuanto la persona cambia el valor.
    const auto = f.variableName in autoValues && values[f.variableName] === autoValues[f.variableName] && !conError;
    return (
    <div className="form-group" key={f.variableName} style={{ margin: 0, minWidth: 0 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }} title={etiqueta}>
          {etiqueta}{f.isRequired !== false && <span style={{ color: '#c53030' }}> *</span>}
        </span>
        {falta && (
          <span style={{ flexShrink: 0, fontSize: '0.65rem', fontWeight: 700, color: '#744210', background: '#fefcbf', border: '1px solid #f6e05e', borderRadius: 999, padding: '0 7px', lineHeight: 1.5 }}>
            Falta
          </span>
        )}
        {auto && (
          <span
            title="Llenado automático — puedes editarlo"
            style={{ flexShrink: 0, fontSize: '0.65rem', fontWeight: 700, color: '#2b6cb0', background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 999, padding: '0 7px', lineHeight: 1.5 }}
          >
            Auto
          </span>
        )}
      </label>
      <input
        ref={(el) => { fieldInputRefs.current[f.variableName] = el; }}
        type="text"
        value={values[f.variableName] || ''}
        onChange={(e) => {
          setValues({ ...values, [f.variableName]: e.target.value });
          if (fieldErrors.has(f.variableName)) {
            setFieldErrors((prev) => {
              const next = new Set(prev);
              next.delete(f.variableName);
              return next;
            });
          }
        }}
        style={{
          padding: '8px 12px',
          ...(conError ? { borderColor: '#c53030' } : falta ? { borderColor: '#d69e2e', background: '#fffbeb' } : null),
        }}
      />
      {fieldErrors.has(f.variableName) && (
        <p style={{ fontSize: '0.75rem', color: '#c53030', margin: '4px 0 0' }}>Este campo es requerido.</p>
      )}
    </div>
    );
  };

  const handleGenerate = async () => {
    if (modo === 'GUARDIA' && !guardia.cedula) {
      setError('Selecciona un guardia de la lista, o cambia a "Llenar a mano" si no esta registrado.');
      return;
    }
    if (modo === 'MANUAL' && !nombreManual.trim()) {
      setError('Escribe a nombre de quien se genera el documento.');
      return;
    }
    if (!templateId) {
      setTemplateError(true);
      setError('Selecciona el tipo de documento a generar.');
      focusAndScroll(templateSelectRef.current);
      return;
    }
    const missing = faltantes;
    if (missing.length > 0) {
      setFieldErrors(new Set(missing.map((f) => f.variableName)));
      setError(`Completa los campos requeridos marcados en rojo: ${missing.map((f) => etiquetaLegible(f.label, f.variableName)).join(', ')}.`);
      irAlCampo(missing[0].variableName);
      return;
    }

    setFieldErrors(new Set());
    setTemplateError(false);
    setError('');
    if (modo === 'MANUAL') {
      await generar('general');
      return;
    }
    setPreguntarDestino(true);
  };

  return (
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
        <button className="cacao-back-btn" onClick={() => navigate('/rrhh/contracts')} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
        <RrhhPageHeader
          title="Generar Documento"
          description="Documentación: elige para quién es y el tipo de documento, completa los datos y obtén el PDF listo para imprimir."
        />
      </div>

      {error && (
        <div ref={errorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      {resultUrl ? (
        <div className="admin-section" style={{ textAlign: 'center', padding: '40px 20px' }}>
          <p style={{ color: '#276749', fontWeight: 700, fontSize: '1.05rem', marginBottom: 12 }}>✓ Documento generado correctamente para {nombreDocumento}.</p>
          {resultDrive && (resultDrive.ok ? (
            <p style={{ fontSize: '0.85rem', color: '#276749', margin: '0 0 20px' }}>
              Guardado también en Google Drive ({resultDrive.destino === 'guardia' ? `carpeta de ${nombreDocumento}` : 'carpeta general de documentos'}).{' '}
              {resultDrive.url && <a href={resultDrive.url} target="_blank" rel="noopener noreferrer">Ver en Drive</a>}
            </p>
          ) : (
            <div style={{ background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210', borderRadius: 8, padding: '10px 14px', margin: '0 auto 20px', maxWidth: 560, fontSize: '0.85rem', textAlign: 'left' }}>
              <strong>El PDF NO se guardó en Google Drive.</strong> El documento sí quedó generado y lo encuentras aquí y en "Documentos Generados", pero no está en la carpeta {resultDrive.destino === 'guardia' ? `de ${nombreDocumento}` : 'general'}. Avisa a Sistemas para revisarlo.
            </div>
          ))}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
            <a
              href={resolveContractFileUrl(resultUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="auth-btn"
              style={{ display: 'inline-block', textDecoration: 'none' }}
            >
              Abrir PDF para imprimir
            </a>
            <button className="btn-secondary" onClick={reset}>Generar otro documento</button>
          </div>
        </div>
      ) : (
        <>
          <div className="admin-section" style={{ marginBottom: 16 }}>
            <h3 style={{ marginBottom: 12 }}>1. Para quién y tipo de documento</h3>

            <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
              {([
                { key: 'GUARDIA', label: 'Elegir un guardia registrado' },
                { key: 'MANUAL', label: 'Llenar a mano' },
              ] as const).map((op) => (
                <button
                  key={op.key}
                  type="button"
                  onClick={() => { setModo(op.key); setError(''); }}
                  style={{
                    padding: '7px 14px',
                    borderRadius: 999,
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: `1px solid ${modo === op.key ? 'var(--azul-claro)' : '#e2e8f0'}`,
                    background: modo === op.key ? 'rgba(18, 55, 95, 0.08)' : '#fff',
                    color: modo === op.key ? 'var(--azul-claro)' : '#6b7280',
                  }}
                >
                  {op.label}
                </button>
              ))}
            </div>
            <p style={{ fontSize: '0.78rem', color: '#718096', margin: '0 0 14px' }}>
              {modo === 'GUARDIA'
                ? 'Sus datos (cédula, entidad, salario) se traen solos de su ficha, y el puesto y el horario salen de su cargo y de su puesto asignado, junto con los del contrato y la empresa (fecha, ciudad de firma, representante). Todo lo puedes corregir antes de generar.'
                : 'Para alguien que no está en el listado de guardias. Los datos del contrato y de la empresa (fecha, ciudad de firma, representante) se llenan solos; lo demás se escribe a mano. La cédula no es obligatoria.'}
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                {modo === 'GUARDIA' ? (
                  <>
                    <EmpleadoSelect label="Guardia" value={guardia} onChange={setGuardia} required source="RRHH" />
                    {guardiaEscritaSinSeleccionar && (
                      <p style={{ fontSize: '0.75rem', color: '#c53030', margin: '4px 0 0' }}>
                        Elige un guardia de la lista — "{guardia.nombre}" no coincide con ninguno registrado. Si no está registrado, usa "Llenar a mano".
                      </p>
                    )}
                  </>
                ) : (
                  <div className="form-group">
                    <label>A nombre de *</label>
                    <input
                      type="text"
                      value={nombreManual}
                      onChange={(e) => setNombreManual(e.target.value)}
                      placeholder="Apellidos y nombres"
                    />
                    <p style={{ fontSize: '0.75rem', color: '#718096', margin: '4px 0 0' }}>
                      Así aparecerá el documento en el listado de Documentos Generados.
                    </p>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label>Tipo de documento *</label>
                {loadingTemplates ? (
                  <div className="loading-state">Cargando plantillas...</div>
                ) : templates.length === 0 ? (
                  <p style={{ fontSize: '0.85rem', color: '#c53030' }}>
                    No hay plantillas configuradas. Ve a "Plantillas" para crear una.
                  </p>
                ) : (
                  <select
                    ref={templateSelectRef}
                    value={templateId || ''}
                    onChange={(e) => {
                      setTemplateId(e.target.value ? +e.target.value : null);
                      setTemplateError(false);
                    }}
                    style={templateError ? { borderColor: '#c53030' } : undefined}
                  >
                    <option value="">-- Seleccionar --</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id} disabled={!t.docxPath || !t.fields?.length}>
                        {t.name} ({t.type}){!t.docxPath || !t.fields?.length ? ' — sin configurar' : ''}
                      </option>
                    ))}
                  </select>
                )}
                {templateError && (
                  <p style={{ fontSize: '0.75rem', color: '#c53030', margin: '4px 0 0' }}>Selecciona un tipo de documento.</p>
                )}
              </div>
            </div>
          </div>

          {loadingAutofill && <div className="loading-state">Cargando datos del documento...</div>}

          {!loadingAutofill && listoParaCargarCampos && selectedTemplate && fields.length > 0 && (
            <div className="admin-section" style={{ marginBottom: 16 }}>
              <h3 style={{ marginBottom: 12 }}>2. Datos del documento</h3>

              {avisoBorrador && borradorKeys.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: '#ebf8ff', border: '1px solid #bee3f8', color: '#2c5282', borderRadius: 8, padding: '9px 14px', marginBottom: 12, fontSize: '0.82rem' }}>
                  <Info size={16} style={{ flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 200 }}>
                    <strong>Recuperamos lo que tenías escrito</strong> ({borradorKeys.length} {borradorKeys.length === 1 ? 'dato' : 'datos'}). Lo que ya estaba en la ficha se actualizó con lo más reciente.
                  </span>
                  <button type="button" className="btn-secondary" onClick={descartarBorrador} style={{ padding: '4px 12px', fontSize: '0.78rem' }}>
                    Descartar borrador
                  </button>
                  <button type="button" onClick={() => setAvisoBorrador(false)} aria-label="Ocultar aviso" title="Ocultar aviso" style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#2c5282', padding: 2, display: 'inline-flex' }}>
                    <X size={16} />
                  </button>
                </div>
              )}

              {faltantes.length > 0 ? (
                <div style={{ background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210', borderRadius: 8, padding: '10px 14px', marginBottom: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
                    <AlertTriangle size={17} style={{ flexShrink: 0 }} />
                    <strong>{faltantes.length === 1 ? 'Falta 1 dato' : `Faltan ${faltantes.length} datos`}</strong>
                    <span style={{ fontSize: '0.8rem' }}>— escríbelos aquí abajo para poder generar el PDF.</span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {faltantes.map((f) => (
                      <button
                        key={f.variableName}
                        type="button"
                        onClick={() => irAlCampo(f.variableName)}
                        title="Ir a este campo"
                        style={{ padding: '3px 11px', borderRadius: 999, fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer', border: '1px solid #d69e2e', background: '#fff', color: '#744210' }}
                      >
                        {etiquetaLegible(f.label, f.variableName)}
                      </button>
                    ))}
                  </div>
                  {modo === 'GUARDIA' && guardia.cedula && faltanEnLaFicha && (
                    <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <button type="button" className="btn-secondary" onClick={completarEnFicha} style={{ padding: '5px 14px', fontSize: '0.8rem' }}>
                        Completar en la ficha del guardia
                      </button>
                      <span style={{ fontSize: '0.75rem' }}>Guardamos lo que llevas escrito y, al volver, lo retomas donde quedaste.</span>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '9px 14px', marginBottom: 14, fontSize: '0.88rem', fontWeight: 600 }}>
                  <CheckCircle2 size={17} style={{ flexShrink: 0 }} />
                  Todos los datos están completos
                </div>
              )}

              <p style={{ fontSize: '0.8rem', color: '#718096', margin: '0 0 12px' }}>
                {modo === 'GUARDIA'
                  ? 'Los marcados con «Auto» se llenaron solos con la ficha del guardia, la empresa o el contrato. Revísalos y corrígelos si hace falta: el documento sale con lo que ves aquí.'
                  : 'Los marcados con «Auto» se llenaron solos con datos del contrato o de la empresa; revísalos. Escribe a mano todo lo demás que debe aparecer en el documento.'}
              </p>
              {gruposCampos.map((g) => {
                const faltanEnGrupo = g.campos.filter((c) => faltanSet.has(c.variableName)).length;
                // Un grupo con datos por llenar no se puede recoger; uno completo se abre o se cierra a gusto.
                const abierto = faltanEnGrupo > 0 || (abiertos[g.clave] ?? true);
                return (
                  <div key={g.clave} style={{ marginBottom: 14 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 8px', flexWrap: 'wrap' }}>
                      <h4 style={{ fontSize: '0.78rem', color: '#718096', textTransform: 'uppercase', letterSpacing: '0.04em', margin: 0 }}>
                        {g.titulo}
                      </h4>
                      {faltanEnGrupo > 0 && (
                        <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#744210', background: '#fefcbf', border: '1px solid #f6e05e', borderRadius: 999, padding: '0 8px', lineHeight: 1.6 }}>
                          {faltanEnGrupo === 1 ? 'Falta 1' : `Faltan ${faltanEnGrupo}`}
                        </span>
                      )}
                      {faltanEnGrupo === 0 && (
                        <button
                          type="button"
                          onClick={() => setAbiertos((prev) => ({ ...prev, [g.clave]: !abierto }))}
                          aria-expanded={abierto}
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 10px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', border: '1px solid #e2e8f0', background: '#fff', color: '#4a5568' }}
                        >
                          {abierto ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          {abierto ? 'Ocultar' : `Ver ${g.campos.length} ${g.campos.length === 1 ? 'dato completo' : 'datos completos'}`}
                        </button>
                      )}
                    </div>
                    {/* Hasta 4 por fila; baja a 3, 2 y 1 si la pantalla es estrecha. */}
                    {abierto && (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(max(200px, calc((100% - 42px) / 4)), 1fr))', gap: '10px 14px' }}>
                        {g.campos.map(renderCampo)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!loadingAutofill && listoParaCargarCampos && selectedTemplate && fields.length > 0 && (
            <div style={{ background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210', borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: '0.82rem' }}>
              <strong>Revisa los datos antes de generar.</strong>{' '}
              {modo === 'GUARDIA'
                ? 'Lo autocompletado sale de la ficha del guardia, la empresa y el contrato, y puede estar desactualizado o incompleto; el PDF saldrá exactamente con lo que ves arriba.'
                : 'El PDF saldrá exactamente con lo que ves arriba, incluido lo que se llenó solo.'}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button className="btn-secondary" onClick={() => navigate('/rrhh/contracts')}>Cancelar</button>
            <button
              className="auth-btn"
              onClick={handleGenerate}
              disabled={generating || loadingAutofill}
            >
              {generating ? 'Generando...' : 'Generar PDF'}
            </button>
          </div>
        </>
      )}

      {preguntarDestino && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setPreguntarDestino(false)}>
          <div className="modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>¿Dónde guardamos este documento?</h3>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, color: '#2d3748', lineHeight: 1.5 }}>
                Puedes dejarlo en la carpeta general de documentos, o en la carpeta de Drive de {guardia.nombre}.
              </p>
              <p style={{ margin: '10px 0 0', color: '#744210', fontSize: '0.82rem', lineHeight: 1.5 }}>
                ⚠ Antes de continuar, confirma que revisaste los datos: cédula, nombre, fechas y salario salen tal cual están en el formulario.
              </p>
            </div>
            <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={() => setPreguntarDestino(false)} disabled={generating}>
                Cancelar
              </button>
              <button className="btn-secondary" onClick={() => generar('general')} disabled={generating}>
                Carpeta general
              </button>
              <button className="auth-btn" onClick={() => generar('guardia')} disabled={generating}>
                Carpeta de {guardia.nombre}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

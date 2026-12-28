import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, FileSpreadsheet, Loader2, Sparkles, Upload, X } from 'lucide-react';
import {
  analizarImportacionGuardias, borradorImportacionGuardias, crearImportacionGuardias, getCargos, revisarImportacionGuardias,
  type AccionExiste, type AnalisisImportacion, type CampoImportacion, type CargoPersonal, type EstadoFilaImportacion,
  type FilaSaltadaImportacion, type FilaImportacion, type FilaImportacionRevisada, type HojaImportacion, type ResumenImportacion,
} from '../../../services/padron.service';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { usePermissions } from '../../../hooks/usePermissions';
import BorradorImportacion, { claveEntidad } from './BorradorImportacion';
import CrearEntidadModal from './CrearEntidadModal';
import EntidadesPendientesModal, { type EntidadPendiente } from './EntidadesPendientesModal';
import FilasSaltadas from './FilasSaltadas';
import './importar-guardias.css';

/**
 * Importar guardias desde cualquier Excel (RRHH, 2026-12-18). Cuatro pasos: 1) elegir el archivo, 2) revisar qué es cada columna
 * (la IA o los nombres de columna lo proponen; se puede cambiar), 3) borrador con el estado de cada fila (nuevo, ya existe,
 * duplicado, con errores) editable, y 4) «Crear fichas» en masa con un resumen. Nada de esto toca Drive.
 */

const PASOS = ['Archivo', 'Columnas', 'Borrador', 'Resultado'] as const;

/** Columnas del borrador que se ven siempre (el resto aparece solo si el archivo las trae). */
const COLUMNAS_BASE = ['cedula', 'apellidos', 'nombres'];
const ORDEN_COLUMNAS = ['cedula', 'apellidos', 'nombres', 'grupo', 'cargo', 'bachiller', 'nivelI', 'nivelIFecha', 'nivelII', 'nivelIIFecha', 'ultimoEntrenamiento', 'fechaIngreso', 'telefono', 'correo', 'sexo', 'estadoCivil', 'lugarResidencia'];

export default function ImportarGuardiasModal({ onClose, onTerminado }: { onClose: () => void; onTerminado: () => void }) {
  const [paso, setPaso] = useState(0);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [analisis, setAnalisis] = useState<AnalisisImportacion | null>(null);
  const [hojas, setHojas] = useState<HojaImportacion[]>([]);
  const [hojaActiva, setHojaActiva] = useState(0);
  const [filas, setFilas] = useState<FilaImportacionRevisada[]>([]);
  const [cargos, setCargos] = useState<CargoPersonal[]>([]);
  const [entidades, setEntidades] = useState<string[]>([]);
  const [entidadNueva, setEntidadNueva] = useState<string | null>(null);
  const [avisoEntidad, setAvisoEntidad] = useState('');
  /** Lo que se muestra antes de cargar si hay entidades que no existen (null = cerrado). */
  const [pendientes, setPendientes] = useState<Omit<EntidadPendiente, 'creada'>[] | null>(null);
  // El mismo permiso que exige el servidor para crear una entidad.
  const { canWrite } = usePermissions();
  const puedeCrearEntidad = canWrite('CONTRATACION_PUBLICA') || canWrite('OPERACIONES');
  const [resumen, setResumen] = useState<ResumenImportacion | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [error, setError] = useState('');
  const [arrastrando, setArrastrando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const turnoRevision = useRef(0);

  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ocupado && (paso === 0 || paso === 3)) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, ocupado, paso]);

  const campos = useMemo(() => {
    const todos: CampoImportacion[] = analisis ? [...analisis.campos.fijos, ...analisis.campos.personalizados] : [];
    return new Map(todos.map((c) => [c.clave, c]));
  }, [analisis]);

  // ───────────── Paso 1: elegir y leer el archivo ─────────────
  async function elegir(f: File | null) {
    if (!f) return;
    setError('');
    if (!/\.(xlsx|xlsm|csv)$/i.test(f.name)) {
      setError(/\.xls$/i.test(f.name) ? 'Ese formato es muy antiguo. Ábrelo en Excel y guárdalo como .xlsx.' : 'Ese tipo de archivo no se puede leer. Sube un Excel (.xlsx) o un .csv.');
      return;
    }
    if (f.size === 0) { setError('El archivo está vacío.'); return; }
    if (f.size > 5 * 1024 * 1024) { setError('El archivo pesa más de 5 MB. Divídelo en partes.'); return; }
    setArchivo(f);
    setOcupado('Leyendo el archivo…');
    try {
      const [a, c] = await Promise.all([analizarImportacionGuardias(f), getCargos().catch(() => [] as CargoPersonal[])]);
      setAnalisis(a);
      setHojas(a.hojas);
      setHojaActiva(Math.max(0, a.hojas.findIndex((h) => h.usar)));
      setCargos(Array.isArray(c) ? c : []);
      setPaso(1);
    } catch (err) {
      setArchivo(null);
      setError(mensajeDeError(err, 'No se pudo leer el archivo. Comprueba que sea un Excel (.xlsx) o un .csv sin contraseña.'));
    } finally {
      setOcupado('');
    }
  }

  // ───────────── Paso 2: columnas ─────────────
  const cambiarCampo = (hoja: number, col: number, campo: string) =>
    setHojas((hs) => hs.map((h, i) => (i === hoja ? { ...h, mapa: h.mapa.map((m, c) => (c === col ? (campo || null) : m)) } : h)));
  const alternarHoja = (i: number) => setHojas((hs) => hs.map((h, k) => (k === i ? { ...h, usar: !h.usar } : h)));

  /** «Es una persona»: la fila vuelve a la lista. Si era el título de un grupo, las que venían debajo pasan al grupo anterior. */
  const rescatar = (hoja: number, s: FilaSaltadaImportacion) =>
    setHojas((hs) => hs.map((h, i) => {
      if (i !== hoja) return h;
      const eraTitulo = s.tipo === 'GRUPO';
      const titulo = s.texto;
      const siguiente = h.saltadas.find((x) => x.tipo === 'GRUPO' && x.fila > s.fila)?.fila ?? Infinity;
      const filas = h.filas.map((f) => (eraTitulo && f.fila > s.fila && f.fila < siguiente && f.grupo && titulo.endsWith(f.grupo) ? { ...f, grupo: s.grupo } : f));
      return {
        ...h,
        usar: true,
        filas: [...filas, { fila: s.fila, celdas: s.celdas, grupo: s.grupo }].sort((a, b) => a.fila - b.fila),
        saltadas: h.saltadas.filter((x) => x.fila !== s.fila),
      };
    }));

  const hojasUsadas = hojas.filter((h) => h.usar);
  const faltaIdentidad = (h: HojaImportacion) => {
    const m = new Set(h.mapa.filter(Boolean));
    const nombre = (m.has('apellidos') && m.has('nombres')) || m.has('apellidosNombres') || m.has('nombresApellidos');
    return !m.has('cedula') || !nombre;
  };
  const problemaHojas = hojasUsadas.length === 0 ? 'Marca al menos una hoja para importar.' : hojasUsadas.some(faltaIdentidad) ? 'Cada hoja necesita la cédula y los nombres (apellidos y nombres, o juntos).' : '';
  const totalFilasHojas = hojasUsadas.reduce((s, h) => s + h.filas.length, 0);

  async function armarBorrador() {
    setError('');
    setOcupado('Armando el borrador…');
    try {
      const r = await borradorImportacionGuardias(hojasUsadas.map((h) => ({ nombre: h.nombre, mapa: h.mapa, filas: h.filas })));
      setFilas(r.filas);
      setEntidades(r.entidades ?? []);
      setPaso(2);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo armar el borrador. Revisa las columnas e inténtalo de nuevo.'));
    } finally {
      setOcupado('');
    }
  }

  // ───────────── Paso 3: borrador ─────────────
  const aEntrada = (f: FilaImportacionRevisada): FilaImportacion => ({ n: f.n, fila: f.fila, hoja: f.hoja, valores: f.valores, incluir: f.incluir, accion: f.accion });

  async function revisar(siguientes: FilaImportacionRevisada[]) {
    setFilas(siguientes);
    setError('');
    const turno = ++turnoRevision.current;
    try {
      const r = await revisarImportacionGuardias(siguientes.map(aEntrada));
      // Si mientras tanto se cambió otra cosa, manda la revisión más nueva.
      if (turno === turnoRevision.current) setFilas(r.filas);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo volver a revisar el borrador. Inténtalo de nuevo.'));
    }
  }
  const editarCelda = (n: number, clave: string, valor: string) =>
    setFilas((fs) => fs.map((f) => (f.n === n ? { ...f, valores: { ...f.valores, [clave]: valor } } : f)));
  const confirmarCelda = () => { void revisar(filas); };
  const cambiarAccion = (n: number, accion: AccionExiste) => revisar(filas.map((f) => (f.n === n ? { ...f, accion } : f)));
  const accionParaTodas = (accion: AccionExiste) => revisar(filas.map((f) => (f.estado === 'EXISTE' ? { ...f, accion } : f)));

  /** Las filas que traían ese nombre quedan con la entidad recién creada. */
  function entidadCreada(nombre: string, aviso: string) {
    const clave = claveEntidad(entidadNueva ?? '');
    setEntidadNueva(null);
    setAvisoEntidad(aviso);
    setEntidades((l) => [...l, nombre].sort((a, b) => a.localeCompare(b, 'es')));
    void revisar(filas.map((f) => (!f.entidad && f.valores.grupo && claveEntidad(f.valores.grupo) === clave ? { ...f, valores: { ...f.valores, grupo: nombre }, entidad: nombre } : f)));
  }

  const conteo = useMemo(() => {
    const c: Record<EstadoFilaImportacion, number> = { NUEVO: 0, EXISTE: 0, DUPLICADO_ARCHIVO: 0, ERROR: 0, EXCLUIDA: 0 };
    for (const f of filas) c[f.estado]++;
    return c;
  }, [filas]);
  const aActualizar = filas.filter((f) => f.estado === 'EXISTE' && f.accion !== 'SALTAR').length;
  const aCrear = conteo.NUEVO;
  const aCargar = aCrear + aActualizar;
  const noSeCargan = filas.length - aCargar;

  /** Columnas de datos del borrador: las tres de identidad + las que el archivo trae, en un orden fijo; después los campos personalizados. */
  const columnasDatos = useMemo(() => {
    const usadas = new Set<string>(COLUMNAS_BASE);
    if (hojasUsadas.some((h) => h.filas.some((f) => f.grupo))) usadas.add('grupo');
    for (const h of hojasUsadas) for (const m of h.mapa) {
      if (!m) continue;
      if (m === 'apellidosNombres' || m === 'nombresApellidos') { usadas.add('apellidos'); usadas.add('nombres'); } else usadas.add(m);
    }
    const fijas = ORDEN_COLUMNAS.filter((k) => usadas.has(k));
    const personalizadas = [...usadas].filter((k) => k.startsWith('campo:'));
    return [...fijas, ...personalizadas];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hojas]);

  /** Antes de cargar: si a alguien marcado no se le encontró la entidad, se avisa. */
  function pedirCarga() {
    const porNombre = new Map<string, Omit<EntidadPendiente, 'creada'>>();
    for (const f of filas) {
      const seCarga = f.estado === 'NUEVO' || (f.estado === 'EXISTE' && f.accion !== 'SALTAR');
      if (!seCarga || !f.valores.grupo || f.entidad) continue;
      const clave = claveEntidad(f.valores.grupo);
      const e = porNombre.get(clave) ?? { clave, nombre: f.valores.grupo, filas: [], personas: 0 };
      e.filas.push(f.n);
      e.personas++;
      porNombre.set(clave, e);
    }
    if (porNombre.size) setPendientes([...porNombre.values()]);
    else void crear();
  }

  async function crear() {
    setPendientes(null);
    setError('');
    setOcupado('Cargando las personas…');
    try {
      const r = await crearImportacionGuardias(filas.map(aEntrada));
      setResumen(r);
      setPaso(3);
      onTerminado();
    } catch (err) {
      setError(mensajeDeError(err, 'No llegó la respuesta del servidor. Mira el listado de Guardias antes de reintentar: puede que ya se hayan creado algunas fichas. Si vuelves a subir el archivo, las que ya están salen como «Ya existe».'));
    } finally {
      setOcupado('');
    }
  }

  const reiniciar = () => { setPaso(0); setArchivo(null); setAnalisis(null); setHojas([]); setFilas([]); setResumen(null); setError(''); };

  // ───────────── Pintar ─────────────
  const cargosActivos = cargos.filter((c) => c.activo).map((c) => c.nombre);

  // Con columnas o borrador a medias no se cierra por un clic fuera ni con Escape: se perdería lo corregido.
  return (
    <>
    <div className="modal-overlay" onClick={() => { if (!ocupado && (paso === 0 || paso === 3)) onClose(); }}>
      <div className="modal modal-ventas-xl imp-modal" role="dialog" aria-modal="true" aria-labelledby="imp-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header imp-header">
          <div className="imp-titulo">
            <FileSpreadsheet size={20} aria-hidden />
            <div>
              <h3 id="imp-titulo">Importar guardias desde Excel</h3>
              <p>{archivo ? archivo.name : 'Sube cualquier lista de guardias; las columnas pueden venir en cualquier orden.'}</p>
            </div>
          </div>
          <ol className="imp-pasos" aria-label="Pasos">
            {PASOS.map((p, i) => (
              <li key={p} className={i === paso ? 'activo' : i < paso ? 'hecho' : ''} aria-current={i === paso ? 'step' : undefined}>
                <span>{i < paso ? <Check size={12} aria-hidden /> : i + 1}</span>{p}
              </li>
            ))}
          </ol>
          <button type="button" className="modal-close" onClick={onClose} disabled={!!ocupado} aria-label="Cerrar"><X size={16} /></button>
        </div>

        <div className="modal-body imp-cuerpo">
          {error && <div ref={errorRef} className="form-error" role="alert">{error}</div>}

          {/* ─────────────── 1. Archivo ─────────────── */}
          {paso === 0 && (
            <div
              className={`imp-soltar${arrastrando ? ' imp-soltar--sobre' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
              onDragLeave={() => setArrastrando(false)}
              onDrop={(e) => { e.preventDefault(); setArrastrando(false); void elegir(e.dataTransfer.files?.[0] ?? null); }}
            >
              <input ref={entrada} type="file" accept=".xlsx,.xlsm,.csv" style={{ display: 'none' }} data-testid="imp-archivo" onChange={(e) => { void elegir(e.target.files?.[0] ?? null); e.target.value = ''; }} />
              {ocupado ? (
                <><Loader2 size={30} className="spin" aria-hidden /><strong>{ocupado}</strong></>
              ) : (
                <>
                  <Upload size={30} aria-hidden />
                  <strong>Arrastra aquí tu Excel o elígelo</strong>
                  <span>Archivos .xlsx o .csv, hasta 5 MB y 2000 filas. Puede traer varias hojas, títulos arriba o columnas desordenadas.</span>
                  <button type="button" className="auth-btn" onClick={() => entrada.current?.click()}>Elegir archivo</button>
                </>
              )}
              <ul className="imp-notas">
                <li>Antes de crear nada verás un borrador con lo que se detectó, los errores y las personas que ya existen.</li>
                <li>Se pueden traer: cédula, nombres, teléfono, correo, cargo, fechas, bachiller, niveles, reentrenamiento y tus campos de la ficha.</li>
              </ul>
            </div>
          )}

          {/* ─────────────── 2. Columnas ─────────────── */}
          {paso === 1 && analisis && (
            <>
              <p className="imp-ia" role="status">
                <Sparkles size={13} aria-hidden />
                {analisis.ia === 'usada' ? 'La IA identificó las columnas. Revisa y corrige lo que haga falta.'
                  : analisis.ia === 'fallo' ? 'La IA no respondió en este momento: las columnas se emparejaron por su nombre. Revisa y corrige lo que haga falta.'
                    : 'Las columnas se emparejaron por su nombre y por el tipo de dato, sin ayuda de la IA. Revisa y corrige lo que haga falta.'}
              </p>
              {hojas.length > 1 && (
                <div className="imp-hojas" role="tablist" aria-label="Hojas del archivo">
                  {hojas.map((h, i) => (
                    <div key={h.nombre} className={`imp-hoja${i === hojaActiva ? ' activa' : ''}`}>
                      <input type="checkbox" checked={h.usar} onChange={() => alternarHoja(i)} aria-label={`Importar la hoja ${h.nombre}`} />
                      <button type="button" role="tab" aria-selected={i === hojaActiva} onClick={() => setHojaActiva(i)}>
                        {h.nombre} <small>{h.filas.length} {h.filas.length === 1 ? 'fila' : 'filas'}</small>
                      </button>
                    </div>
                  ))}
                </div>
              )}
              {hojas[hojaActiva] && (() => {
                const h = hojas[hojaActiva];
                const usados = h.mapa.filter((m): m is string => !!m && m !== 'apellidos' && m !== 'nombres');
                const repetido = (m: string | null) => !!m && m !== 'apellidos' && m !== 'nombres' && usados.filter((u) => u === m).length > 1;
                return (
                  <div className="imp-tabla-envoltura" data-tablas-vivas="off">
                    {!h.usar && <p className="imp-nota">Esta hoja no se importa. Márcala arriba si quieres usarla.</p>}
                    <table className="imp-columnas">
                      <thead><tr><th>Columna del archivo</th><th>Ejemplos</th><th>Se usa como</th></tr></thead>
                      <tbody>
                        {h.encabezados.map((enc, c) => {
                          const ejemplos = h.filas.map((f) => f.celdas[c]).filter((x) => x && x.trim()).slice(0, 3);
                          return (
                            <tr key={c} className={h.mapa[c] ? '' : 'imp-sin-uso'}>
                              <td><strong>{enc}</strong></td>
                              <td><div className="imp-ejemplos">{ejemplos.length ? ejemplos.map((e, i) => <span key={i}>{e.length > 28 ? `${e.slice(0, 27)}…` : e}</span>) : <em>vacía</em>}</div></td>
                              <td>
                                <select value={h.mapa[c] ?? ''} onChange={(e) => cambiarCampo(hojaActiva, c, e.target.value)} aria-label={`Campo para la columna ${enc}`} className={repetido(h.mapa[c]) ? 'imp-celda--aviso' : ''}>
                                  <option value="">No usar esta columna</option>
                                  <optgroup label="Nombre, cédula y entidad">
                                    {['cedula', 'apellidos', 'nombres', 'grupo'].map((k) => <option key={k} value={k}>{campos.get(k)?.etiqueta}</option>)}
                                    {analisis.campos.nombreJunto.map((k) => <option key={k.clave} value={k.clave}>{k.etiqueta}</option>)}
                                  </optgroup>
                                  <optgroup label="Contacto y trabajo">
                                    {['telefono', 'correo', 'cargo', 'fechaIngreso', 'sexo', 'estadoCivil', 'lugarResidencia'].map((k) => <option key={k} value={k}>{campos.get(k)?.etiqueta}</option>)}
                                  </optgroup>
                                  <optgroup label="Formación">
                                    {['bachiller', 'nivelI', 'nivelIFecha', 'nivelII', 'nivelIIFecha', 'ultimoEntrenamiento'].map((k) => <option key={k} value={k}>{campos.get(k)?.etiqueta}</option>)}
                                  </optgroup>
                                  {analisis.campos.personalizados.length > 0 && (
                                    <optgroup label="Campos de la ficha">
                                      {analisis.campos.personalizados.map((k) => <option key={k.clave} value={k.clave}>{k.etiqueta}</option>)}
                                    </optgroup>
                                  )}
                                </select>
                                {repetido(h.mapa[c]) && <small className="imp-repetido">Ya se usa en otra columna: solo cuenta la primera.</small>}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })()}
              {hojas[hojaActiva] && <FilasSaltadas hoja={hojas[hojaActiva]} onRescatar={(s) => rescatar(hojaActiva, s)} />}
              {problemaHojas && <p className="imp-nota imp-nota--aviso"><AlertTriangle size={14} aria-hidden /> {problemaHojas}</p>}
            </>
          )}

          {/* ─────────────── 3. Borrador ─────────────── */}
          {paso === 2 && avisoEntidad && <p className="imp-nota imp-nota--aviso" role="status"><AlertTriangle size={14} aria-hidden /> {avisoEntidad}</p>}
          {paso === 2 && (
            <BorradorImportacion
              onCrearEntidad={puedeCrearEntidad ? setEntidadNueva : undefined}
              filas={filas}
              columnas={columnasDatos}
              campos={campos}
              cargos={cargosActivos}
              variasHojas={hojasUsadas.length > 1}
              entidades={entidades}
              onEditar={editarCelda}
              onConfirmar={confirmarCelda}
              onElegir={(n, clave, valor) => revisar(filas.map((x) => (x.n === n ? { ...x, valores: { ...x.valores, [clave]: valor }, ...(clave === 'grupo' ? { entidad: valor || null } : {}) } : x)))}
              onIncluir={(ns, incluir) => { const cuales = new Set(ns); void revisar(filas.map((f) => (cuales.has(f.n) ? { ...f, incluir } : f))); }}
              onAccion={cambiarAccion}
              onAccionTodas={accionParaTodas}
            />
          )}

          {/* ─────────────── 4. Resultado ─────────────── */}
          {paso === 3 && resumen && (
            <div className="imp-resultado">
              <div className="imp-cifras">
                <div className="imp-cifra imp-cifra--ok"><b>{resumen.creadas}</b><span>{resumen.creadas === 1 ? 'ficha creada' : 'fichas creadas'}</span></div>
                <div className="imp-cifra imp-cifra--info"><b>{resumen.actualizadas}</b><span>{resumen.actualizadas === 1 ? 'actualizada' : 'actualizadas'}</span></div>
                <div className="imp-cifra"><b>{resumen.saltadas + resumen.sinCambios}</b><span>saltadas o sin cambios</span></div>
                <div className={`imp-cifra${resumen.conErrores.length + resumen.fallidas.length ? ' imp-cifra--error' : ''}`}><b>{resumen.conErrores.length + resumen.fallidas.length}</b><span>con errores</span></div>
              </div>
              {resumen.excluidas > 0 && <p className="imp-nota">{resumen.excluidas} {resumen.excluidas === 1 ? 'fila se excluyó' : 'filas se excluyeron'} a mano.</p>}
              {resumen.saltadas > 0 && <p className="imp-nota">{resumen.saltadas} {resumen.saltadas === 1 ? 'fila se saltó' : 'filas se saltaron'}: repetidas dentro del archivo o marcadas con «No cambiar».</p>}
              {resumen.sinCambios > 0 && <p className="imp-nota">{resumen.sinCambios} de las que ya existían no tenían nada nuevo que completar.</p>}
              {[...resumen.conErrores, ...resumen.fallidas].length > 0 && (
                <div className="imp-tabla-envoltura" data-tablas-vivas="off">
                  <table className="imp-columnas">
                    <thead><tr><th>Hoja</th><th>Fila</th><th>Persona</th><th>Qué pasó</th></tr></thead>
                    <tbody>
                      {[...resumen.conErrores, ...resumen.fallidas].map((e) => (
                        <tr key={`${e.n}`}><td>{e.hoja}</td><td>{e.fila}</td><td>{e.nombre}</td><td style={{ color: '#c53030' }}>{e.mensaje}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="imp-nota">Las fichas ya están en Guardias o en Administrativo, según el cargo de cada persona. Nada se escribió en Drive.</p>
              {filas.some((f) => f.valores.grupo) && <p className="imp-nota">La entidad quedó anotada en las notas de la ficha. En el listado aparece en «Entidad actual» cuando se le asigne un puesto desde la ficha.</p>}
            </div>
          )}
        </div>

        <div className="modal-actions imp-pie">
          {paso === 1 && (
            <>
              <span className="imp-pie-info">{hojasUsadas.length} {hojasUsadas.length === 1 ? 'hoja' : 'hojas'} · {totalFilasHojas} {totalFilasHojas === 1 ? 'persona' : 'personas'}</span>
              <button type="button" className="btn-secondary" onClick={reiniciar} disabled={!!ocupado}><ArrowLeft size={14} aria-hidden /> Otro archivo</button>
              <button type="button" className="auth-btn" onClick={armarBorrador} disabled={!!ocupado || !!problemaHojas}>
                {ocupado ? <Loader2 size={14} className="spin" aria-hidden /> : null} Ver borrador <ArrowRight size={14} aria-hidden />
              </button>
            </>
          )}
          {paso === 2 && (
            <>
              <span className="imp-pie-info">
                {aCrear} {aCrear === 1 ? 'ficha nueva' : 'fichas nuevas'} · {aActualizar} {aActualizar === 1 ? 'se actualiza' : 'se actualizan'}
                {noSeCargan > 0 ? ` · ${noSeCargan} no se ${noSeCargan === 1 ? 'carga' : 'cargan'}${conteo.ERROR > 0 ? ` (${conteo.ERROR} con errores)` : ''}` : ''}
              </span>
              <button type="button" className="btn-secondary" onClick={() => setPaso(1)} disabled={!!ocupado}><ArrowLeft size={14} aria-hidden /> Columnas</button>
              <button type="button" className="auth-btn" onClick={pedirCarga} disabled={!!ocupado || aCargar === 0}>
                {ocupado ? <Loader2 size={14} className="spin" aria-hidden /> : null} {ocupado ? 'Cargando…' : `Cargar ${aCargar} ${aCargar === 1 ? 'persona' : 'personas'}`}
              </button>
            </>
          )}
          {paso === 3 && (
            <>
              <button type="button" className="btn-secondary" onClick={reiniciar}>Importar otro archivo</button>
              <button type="button" className="auth-btn" onClick={onClose}>Cerrar</button>
            </>
          )}
          {paso === 0 && <button type="button" className="btn-secondary" onClick={onClose} disabled={!!ocupado}>Cancelar</button>}
        </div>
      </div>
    </div>
    {pendientes && (
      <EntidadesPendientesModal
        entidades={pendientes.map((p) => ({ ...p, creada: p.filas.every((n) => !!filas.find((f) => f.n === n)?.entidad) }))}
        aCargar={aCargar}
        onCrear={puedeCrearEntidad ? setEntidadNueva : undefined}
        onCargar={() => void crear()}
        onClose={() => setPendientes(null)}
      />
    )}
    {entidadNueva !== null && <CrearEntidadModal nombreInicial={entidadNueva} onClose={() => setEntidadNueva(null)} onCreada={entidadCreada} />}
    </>
  );
}

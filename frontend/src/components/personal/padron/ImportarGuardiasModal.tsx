import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, FileSpreadsheet, Loader2, Sparkles, Upload, X } from 'lucide-react';
import {
  analizarImportacionGuardias, borradorImportacionGuardias, crearImportacionGuardias, getCargos, revisarImportacionGuardias,
  type AccionExiste, type AnalisisImportacion, type CampoImportacion, type CargoPersonal, type EstadoFilaImportacion,
  type FilaImportacion, type FilaImportacionRevisada, type HojaImportacion, type ResumenImportacion,
} from '../../../services/padron.service';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { diaLegible } from './fechas';
import './importar-guardias.css';

/**
 * Importar guardias desde cualquier Excel (RRHH, 2026-12-18). Cuatro pasos: 1) elegir el archivo, 2) revisar qué es cada columna
 * (la IA o los nombres de columna lo proponen; se puede cambiar), 3) borrador con el estado de cada fila (nuevo, ya existe,
 * duplicado, con errores) editable, y 4) «Crear fichas» en masa con un resumen. Nada de esto toca Drive.
 */

const PASOS = ['Archivo', 'Columnas', 'Borrador', 'Resultado'] as const;

const ESTADO: Record<EstadoFilaImportacion, { texto: string; bg: string; fg: string }> = {
  NUEVO: { texto: 'Nuevo', bg: '#c6f6d5', fg: '#276749' },
  EXISTE: { texto: 'Ya existe', bg: '#bfdbfe', fg: '#1d4ed8' },
  DUPLICADO_ARCHIVO: { texto: 'Duplicado en el archivo', bg: '#fefcbf', fg: '#975a16' },
  ERROR: { texto: 'Con errores', bg: '#fed7d7', fg: '#c53030' },
  EXCLUIDA: { texto: 'Excluida', bg: '#edf2f7', fg: '#718096' },
};

const ACCIONES: { valor: AccionExiste; texto: string }[] = [
  { valor: 'ACTUALIZAR_VACIOS', texto: 'Actualizar datos vacíos' },
  { valor: 'SALTAR', texto: 'Saltar' },
  { valor: 'ACTUALIZAR_TODO', texto: 'Actualizar todo' },
];

/** Columnas del borrador que se ven siempre (el resto aparece solo si el archivo las trae). */
const COLUMNAS_BASE = ['cedula', 'apellidos', 'nombres'];
const ORDEN_COLUMNAS = ['cedula', 'apellidos', 'nombres', 'cargo', 'bachiller', 'nivelI', 'nivelIFecha', 'nivelII', 'nivelIIFecha', 'ultimoEntrenamiento', 'fechaIngreso', 'telefono', 'correo', 'sexo', 'estadoCivil', 'lugarResidencia'];
const ANCHO_COLUMNA: Record<string, number> = { cedula: 112, apellidos: 190, nombres: 130, cargo: 152, bachiller: 84, nivelI: 92, nivelII: 92, nivelIFecha: 112, nivelIIFecha: 112, ultimoEntrenamiento: 124, fechaIngreso: 112, sexo: 112, estadoCivil: 128, telefono: 112, correo: 170, lugarResidencia: 130 };

const esIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
const mostrar = (v: string, tipo: string) => (tipo === 'fecha' && esIso(v) ? diaLegible(v) : v);

export default function ImportarGuardiasModal({ onClose, onTerminado }: { onClose: () => void; onTerminado: () => void }) {
  const [paso, setPaso] = useState(0);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [analisis, setAnalisis] = useState<AnalisisImportacion | null>(null);
  const [hojas, setHojas] = useState<HojaImportacion[]>([]);
  const [hojaActiva, setHojaActiva] = useState(0);
  const [filas, setFilas] = useState<FilaImportacionRevisada[]>([]);
  const [cargos, setCargos] = useState<CargoPersonal[]>([]);
  const [filtro, setFiltro] = useState<EstadoFilaImportacion | 'TODAS'>('TODAS');
  const [resumen, setResumen] = useState<ResumenImportacion | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [error, setError] = useState('');
  const [arrastrando, setArrastrando] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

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
      setFiltro('TODAS');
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
    try {
      const r = await revisarImportacionGuardias(siguientes.map(aEntrada));
      setFilas(r.filas);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo volver a revisar el borrador. Inténtalo de nuevo.'));
    }
  }
  const editarCelda = (n: number, clave: string, valor: string) =>
    setFilas((fs) => fs.map((f) => (f.n === n ? { ...f, valores: { ...f.valores, [clave]: valor } } : f)));
  const confirmarCelda = () => { void revisar(filas); };
  const alternarIncluir = (n: number) => revisar(filas.map((f) => (f.n === n ? { ...f, incluir: !f.incluir } : f)));
  const cambiarAccion = (n: number, accion: AccionExiste) => revisar(filas.map((f) => (f.n === n ? { ...f, accion } : f)));
  const accionParaTodas = (accion: AccionExiste) => revisar(filas.map((f) => (f.estado === 'EXISTE' ? { ...f, accion } : f)));

  const conteo = useMemo(() => {
    const c: Record<EstadoFilaImportacion, number> = { NUEVO: 0, EXISTE: 0, DUPLICADO_ARCHIVO: 0, ERROR: 0, EXCLUIDA: 0 };
    for (const f of filas) c[f.estado]++;
    return c;
  }, [filas]);
  const aActualizar = filas.filter((f) => f.estado === 'EXISTE' && f.accion !== 'SALTAR').length;
  const aCrear = conteo.NUEVO;
  const visibles = filtro === 'TODAS' ? filas : filas.filter((f) => f.estado === filtro);

  /** Columnas de datos del borrador: las tres de identidad + las que el archivo trae, en un orden fijo; después los campos personalizados. */
  const columnasDatos = useMemo(() => {
    const usadas = new Set<string>(COLUMNAS_BASE);
    for (const h of hojasUsadas) for (const m of h.mapa) {
      if (!m) continue;
      if (m === 'apellidosNombres' || m === 'nombresApellidos') { usadas.add('apellidos'); usadas.add('nombres'); } else usadas.add(m);
    }
    const fijas = ORDEN_COLUMNAS.filter((k) => usadas.has(k));
    const personalizadas = [...usadas].filter((k) => k.startsWith('campo:'));
    return [...fijas, ...personalizadas];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hojas]);

  async function crear() {
    setError('');
    setOcupado('Creando las fichas…');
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
  const cargosSeguridad = cargos.filter((c) => c.activo && c.area === 'SEGURIDAD');

  const celda = (f: FilaImportacionRevisada, clave: string) => {
    const def = campos.get(clave);
    const tipo = def?.tipo ?? 'texto';
    const valor = f.valores[clave] ?? '';
    const err = f.errores.find((e) => e.campo === clave);
    const aviso = f.avisos.find((a) => a.campo === clave);
    const bloqueada = !f.incluir;
    const comun = {
      className: `imp-celda${err ? ' imp-celda--error' : aviso ? ' imp-celda--aviso' : ''}`,
      title: err?.mensaje ?? aviso?.mensaje,
      disabled: bloqueada,
      'aria-label': def?.etiqueta ?? clave,
      'aria-invalid': !!err,
    } as const;
    if (tipo === 'sino' || tipo === 'sexo' || tipo === 'estadoCivil' || tipo === 'lista' || tipo === 'cargo') {
      const opciones = tipo === 'sino' ? ['Sí', 'No'] : tipo === 'sexo' ? ['Masculino', 'Femenino'] : tipo === 'estadoCivil' ? ['Soltero/a', 'Casado/a', 'Unión de hecho', 'Divorciado/a', 'Viudo/a']
        : tipo === 'cargo' ? cargosSeguridad.map((c) => c.nombre) : (def?.opciones ?? []);
      const extra = valor && !opciones.includes(valor) ? [valor] : [];
      return (
        <select {...comun} value={valor} onChange={(e) => revisar(filas.map((x) => (x.n === f.n ? { ...x, valores: { ...x.valores, [clave]: e.target.value } } : x)))}>
          <option value="">{tipo === 'cargo' ? 'Guardia (por defecto)' : '—'}</option>
          {[...opciones, ...extra].map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      );
    }
    return (
      <input
        {...comun}
        type="text"
        value={mostrar(valor, tipo)}
        placeholder={tipo === 'fecha' ? 'dd/mm/aaaa' : undefined}
        autoComplete="off"
        onChange={(e) => editarCelda(f.n, clave, e.target.value)}
        onBlur={confirmarCelda}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
    );
  };

  const etiquetaColumna = (k: string) => campos.get(k)?.etiqueta.replace(' (Sí/No)', '').replace('Reentrenamiento: última fecha', 'Reentrenamiento') ?? k;

  // Con columnas o borrador a medias no se cierra por un clic fuera ni con Escape: se perdería lo corregido.
  return (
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
                                  <optgroup label="Nombre y cédula">
                                    {['cedula', 'apellidos', 'nombres'].map((k) => <option key={k} value={k}>{campos.get(k)?.etiqueta}</option>)}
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
              {problemaHojas && <p className="imp-nota imp-nota--aviso"><AlertTriangle size={14} aria-hidden /> {problemaHojas}</p>}
            </>
          )}

          {/* ─────────────── 3. Borrador ─────────────── */}
          {paso === 2 && (
            <>
              <div className="imp-resumen" role="group" aria-label="Resumen del borrador">
                {(['TODAS', 'NUEVO', 'EXISTE', 'DUPLICADO_ARCHIVO', 'ERROR', 'EXCLUIDA'] as const).map((k) => {
                  const n = k === 'TODAS' ? filas.length : conteo[k];
                  const e = k === 'TODAS' ? null : ESTADO[k];
                  return (
                    <button key={k} type="button" className={`imp-chip${filtro === k ? ' activo' : ''}`} onClick={() => setFiltro(k)} aria-pressed={filtro === k} disabled={k !== 'TODAS' && n === 0 && filtro !== k}>
                      {e && <i style={{ background: e.fg }} aria-hidden />}
                      <b>{n}</b> {k === 'TODAS' ? 'Todas' : e!.texto}
                    </button>
                  );
                })}
                {conteo.EXISTE > 0 && (
                  <label className="imp-masiva">
                    Las que ya existen:
                    <select defaultValue="" onChange={(e) => { if (e.target.value) { void accionParaTodas(e.target.value as AccionExiste); e.target.value = ''; } }} aria-label="Acción para todas las que ya existen">
                      <option value="">Elegir para todas…</option>
                      {ACCIONES.map((a) => <option key={a.valor} value={a.valor}>{a.texto}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="imp-tabla-envoltura imp-tabla-envoltura--borrador" data-tablas-vivas="off">
                <table className="imp-borrador">
                  <thead>
                    <tr>
                      <th className="imp-c-inc"><span className="visually-hidden">Incluir</span></th>
                      <th className="imp-c-fila">Fila</th>
                      <th className="imp-c-estado">Estado</th>
                      {columnasDatos.map((k) => <th key={k} style={{ minWidth: ANCHO_COLUMNA[k] ?? 100 }}>{etiquetaColumna(k)}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.length === 0 && <tr><td colSpan={3 + columnasDatos.length} className="imp-vacio">No hay filas en este estado.</td></tr>}
                    {visibles.map((f) => {
                      const est = ESTADO[f.estado];
                      const conNota = f.errores.length > 0 || f.avisos.length > 0 || !!f.duplicadaDe || (f.estado === 'EXISTE' && !!f.existe);
                      return (
                        <Fragment key={f.n}>
                          <tr data-fila={f.fila} className={`imp-fila${f.incluir ? '' : ' imp-excluida'}${conNota ? ' imp-fila--con-nota' : ''}`}>
                            <td className="imp-c-inc"><input type="checkbox" checked={f.incluir} onChange={() => alternarIncluir(f.n)} aria-label={`Incluir la fila ${f.fila}`} /></td>
                            <td className="imp-c-fila" title={f.hoja}>{f.fila}</td>
                            <td className="imp-c-estado"><span className="status-badge" style={{ background: est.bg, color: est.fg }}>{est.texto}</span></td>
                            {columnasDatos.map((k) => <td key={k}>{celda(f, k)}</td>)}
                          </tr>
                          {conNota && (
                            <tr className={`imp-nota-fila${f.incluir ? '' : ' imp-excluida'}`}>
                              <td colSpan={3} />
                              <td colSpan={columnasDatos.length}>
                                <div className="imp-nota-caja">
                                {f.errores.map((e, i) => <span key={`e${i}`} className="imp-err">{e.mensaje}</span>)}
                                {f.duplicadaDe && <span className="imp-av">Misma cédula que la fila {filas.find((x) => x.n === f.duplicadaDe)?.fila ?? f.duplicadaDe}: se salta.</span>}
                                {f.avisos.map((a, i) => <span key={`a${i}`} className="imp-av">{a.mensaje}</span>)}
                                {f.estado === 'EXISTE' && f.existe && (
                                  <span className="imp-existe">
                                    Ya está en el listado como <b title={f.existe.nombre}>{f.existe.nombre}</b>:
                                    <select value={f.accion ?? 'ACTUALIZAR_VACIOS'} onChange={(e) => cambiarAccion(f.n, e.target.value as AccionExiste)} disabled={!f.incluir} aria-label={`Qué hacer con ${f.existe.nombre}`}>
                                      {ACCIONES.map((a) => <option key={a.valor} value={a.valor}>{a.texto}</option>)}
                                    </select>
                                  </span>
                                )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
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
              {resumen.saltadas > 0 && <p className="imp-nota">{resumen.saltadas} {resumen.saltadas === 1 ? 'fila se saltó' : 'filas se saltaron'}: repetidas dentro del archivo o marcadas con «Saltar».</p>}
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
              <p className="imp-nota">Las fichas ya están en el listado de Guardias. Nada se escribió en Drive.</p>
            </div>
          )}
        </div>

        <div className="modal-actions imp-pie">
          {paso === 1 && (
            <>
              <span className="imp-pie-info">{hojasUsadas.length} {hojasUsadas.length === 1 ? 'hoja' : 'hojas'} · {totalFilasHojas} filas</span>
              <button type="button" className="btn-secondary" onClick={reiniciar} disabled={!!ocupado}><ArrowLeft size={14} aria-hidden /> Otro archivo</button>
              <button type="button" className="auth-btn" onClick={armarBorrador} disabled={!!ocupado || !!problemaHojas}>
                {ocupado ? <Loader2 size={14} className="spin" aria-hidden /> : null} Ver borrador <ArrowRight size={14} aria-hidden />
              </button>
            </>
          )}
          {paso === 2 && (
            <>
              <span className="imp-pie-info">{aCrear} se crearán · {aActualizar} se actualizarán{conteo.ERROR > 0 ? ` · ${conteo.ERROR} con errores quedan fuera` : ''}</span>
              <button type="button" className="btn-secondary" onClick={() => setPaso(1)} disabled={!!ocupado}><ArrowLeft size={14} aria-hidden /> Columnas</button>
              <button type="button" className="auth-btn" onClick={crear} disabled={!!ocupado || aCrear + aActualizar === 0}>
                {ocupado ? <Loader2 size={14} className="spin" aria-hidden /> : null} {ocupado ? 'Creando…' : `Crear fichas (${aCrear + aActualizar})`}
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
  );
}

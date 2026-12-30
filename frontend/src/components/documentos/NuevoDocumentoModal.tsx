import { RegistroFechasContext, useFechasInvalidas } from '../common/fechasInvalidas';
import { useEffect, useId, useMemo, useState } from 'react';
import { FilePlus, Repeat, Save, Send, Trash2, X } from 'lucide-react';
import BuscadorSelect, { type OpcionBuscador } from '../common/BuscadorSelect';
import DateInput from '../common/DateInput';
import ErrorBanner from '../common/ErrorBanner';
import FaltaLista, { type FaltaFormulario } from '../common/FaltaLista';
import { createPedido } from '../../services/contratacion-publica.service';
import { crearDocumento, getArmasDocumento, getEntidadesDocumento, getResponsablesDocumento } from '../../services/documentos.service';
import { useSinHistoricas } from '../entidades/useSinHistoricas';
import type { AlcanceDocumento, ArmaOpcion, EntidadOpcion, ResponsableDocumento, TipoDocumento } from '../../types/documentos';
import { ALCANCE_LABEL } from '../../types/documentos';
import { getUser } from '../../services/auth.service';
import { PROVINCIAS } from '../../utils/entidadClasificacion';
import ArchivoInput from './biblioteca/ArchivoInput';
import TipoDocumentoModal from './biblioteca/TipoDocumentoModal';
import { formatoFecha, mensajeError, restarDias } from './biblioteca/documentosUi';
import './biblioteca/documentos.css';

const ALCANCES: AlcanceDocumento[] = ['GENERAL', 'PROVINCIA', 'ENTIDAD', 'ARMA'];
type Modo = 'guardo' | 'pido';
/** «Repetir»: '' = no se repite; 'otro' = Personalizado (cada N meses). */
type Repetir = '' | '1' | '3' | '12' | 'otro';
const REPETIR: { v: Repetir; t: string }[] = [
  { v: '', t: 'No se repite' }, { v: '1', t: 'Cada mes' }, { v: '3', t: 'Cada 3 meses' }, { v: '12', t: 'Cada año' }, { v: 'otro', t: 'Personalizado' },
];

export interface PresetNuevo {
  modo?: Modo;
  alcance?: AlcanceDocumento;
  entidadId?: number;
  provincia?: string;
  /** «Renovar» (2026-12-21): el mismo «Pedir documento», ya lleno con el documento que se renueva. */
  renovarDocumentoId?: number;
  tipoId?: number;
  titulo?: string;
  armaId?: number;
  personas?: number[];
}

export interface ResultadoNuevo {
  modo: Modo;
  aviso: string;
  /** Se guardó como borrador: quien llama ofrece «Enviar ahora». */
  borradorSolicitudId?: number;
}

/** Otro documento del mismo pedido («+ Agregar otro documento», 2026-12-21): tipo, qué documento y, si cambia, su fecha.
 *  «A quién» es del pedido entero (Leidy, 2026-12-21): todos los documentos llevan las mismas personas. */
interface OtroDoc { key: number; tipoId: number | ''; nombre: string; fechaLimite: string }
let sigOtro = 1;

const textoCada = (n: number) => (n === 1 ? 'cada mes' : n === 12 ? 'cada año' : n % 12 === 0 ? `cada ${n / 12} años` : `cada ${n} meses`);
const diaDe = (iso: string) => Number(iso.slice(8, 10));

/**
 * «Pedir documento» y «Subir documento» (2026-12-21, Leidy): el botón ya dice qué se hace, sin la pregunta «¿Ya lo tienes?».
 * Formulario libre (tipo con «+ Tipo nuevo», a qué aplica, título, vence con «Renovar desde», repetir). «Subir» crea el
 * documento; «Pedir» crea el pedido (y, si se repite, la regla que lo vuelve a pedir cada período).
 */
export default function NuevoDocumentoModal({
  tipos,
  puedeGuardar,
  puedeEntidad,
  preset,
  onClose,
  onCreado,
  onTipoCreado,
}: {
  tipos: TipoDocumento[];
  /** Puede guardar documentos en la biblioteca (escribe en Documentos). Si no, solo puede pedir. */
  puedeGuardar: boolean;
  /** Puede pedir para una entidad (personal de Contratación Pública). */
  puedeEntidad: boolean;
  preset?: PresetNuevo;
  onClose: () => void;
  onCreado: (r: ResultadoNuevo) => void;
  onTipoCreado: (t: TipoDocumento) => void;
}) {
  const fechasMalas = useFechasInvalidas();
  const tituloId = useId();
  // Quien no puede guardar en Documentos solo pide, aunque le llegue «guardo».
  const modo: Modo = puedeGuardar ? (preset?.modo ?? 'pido') : 'pido';
  const renovarId = preset?.renovarDocumentoId ?? null;
  const [tipoId, setTipoId] = useState<number | ''>(preset?.tipoId ?? '');
  const [alcance, setAlcance] = useState<AlcanceDocumento>(preset?.alcance ?? (preset?.entidadId ? 'ENTIDAD' : 'GENERAL'));
  const [provincia, setProvincia] = useState(preset?.provincia ?? '');
  const [entidadId, setEntidadId] = useState<number | ''>(preset?.entidadId ?? '');
  const [armaId, setArmaId] = useState<number | ''>(preset?.armaId ?? '');
  const [titulo, setTitulo] = useState(preset?.titulo ?? '');
  const [venceEl, setVenceEl] = useState('');
  const [renovarDesde, setRenovarDesde] = useState('');
  const [desdeTocado, setDesdeTocado] = useState(false);
  const [repetir, setRepetir] = useState<Repetir>('');
  const [cadaOtro, setCadaOtro] = useState('2');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [enlace, setEnlace] = useState('');
  const [responsableId, setResponsableId] = useState<number | string | ''>('');
  const [personas, setPersonas] = useState<number[]>(() => (preset?.personas ?? []).filter((id) => id !== getUser()?.id));
  const [fechaLimite, setFechaLimite] = useState('');
  const [nota, setNota] = useState('');
  const [otros, setOtros] = useState<OtroDoc[]>([]);
  const cambiarOtro = (key: number, cambio: Partial<OtroDoc>) => setOtros((l) => l.map((o) => (o.key === key ? { ...o, ...cambio } : o)));
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [entidades, setEntidades] = useState<EntidadOpcion[]>([]);
  const { visibles: entidadesVisibles, casilla: casillaInactivas } = useSinHistoricas(entidades, entidadId);
  const [armas, setArmas] = useState<ArmaOpcion[]>([]);
  const [usuarios, setUsuarios] = useState<ResponsableDocumento[]>([]);
  const [creandoTipo, setCreandoTipo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getEntidadesDocumento().then(setEntidades).catch((err) => console.error(err));
    getArmasDocumento().then(setArmas).catch((err) => console.error(err));
    getResponsablesDocumento().then(setUsuarios).catch((err) => console.error(err));
  }, []);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving && !creandoTipo) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, saving, creandoTipo]);

  const tipo = tipos.find((t) => t.id === tipoId) ?? null;
  const cadaMeses = repetir === '' ? null : repetir === 'otro' ? Number(cadaOtro) || null : Number(repetir);
  // «Renovar desde» se propone con los días del tipo; si la persona lo cambió, se respeta.
  const desdeSugerido = venceEl && tipo ? restarDias(venceEl, tipo.diasRenovar) : venceEl ? restarDias(venceEl, 30) : '';
  const desde = desdeTocado ? renovarDesde : desdeSugerido;

  const elegirTipo = (id: number | string | '') => {
    const t = tipos.find((x) => x.id === id) ?? null;
    setTipoId(id === '' ? '' : Number(id));
    if (t && !preset?.entidadId && !preset?.alcance) setAlcance(t.alcance);
    if (t && (!titulo.trim() || tipos.some((x) => x.nombre === titulo))) setTitulo(t.nombre);
    if (t?.vigenciaMeses === 1 && repetir === '') setRepetir('1');
  };

  const opcionesTipo = useMemo<OpcionBuscador[]>(() => tipos.filter((t) => t.activo !== false).map((t) => ({ value: t.id, label: t.nombre, detalle: ALCANCE_LABEL[t.alcance] })), [tipos]);
  const opcionesProvincia = useMemo<OpcionBuscador[]>(() => PROVINCIAS.map((p) => ({ value: p, label: p })), []);
  const opcionesEntidad = useMemo<OpcionBuscador[]>(() => entidadesVisibles.map((e) => ({ value: e.id, label: e.nombre, detalle: e.ruc ? `RUC ${e.ruc}` : 'Sin RUC' })), [entidadesVisibles]);
  const opcionesArma = useMemo<OpcionBuscador[]>(() => armas.map((a) => ({ value: a.id, label: `Serie ${a.serie}`, detalle: [a.clase, a.marca, a.modelo].filter(Boolean).join(', ') || undefined })), [armas]);
  const miId = getUser()?.id;
  const opcionPersona = (u: ResponsableDocumento): OpcionBuscador => ({ value: u.id, label: u.fullName, detalle: u.documentNumber ? `CI ${u.documentNumber}` : u.email });
  const opcionesResponsable = useMemo(() => usuarios.map(opcionPersona), [usuarios]);
  // Nadie se pide un documento a sí mismo, y quien ya está elegido no se repite.
  const opcionesPedir = useMemo(() => usuarios.filter((u) => u.id !== miId && !personas.includes(u.id)).map(opcionPersona), [usuarios, personas, miId]);

  const exigeArchivo = modo === 'guardo' && !!tipo?.exigeArchivo;
  const faltan: FaltaFormulario[] = [
    ...(!tipoId ? [{ id: 'nuevo-tipo', etiqueta: 'Tipo' }] : []),
    ...(alcance === 'PROVINCIA' && !provincia ? [{ id: 'nuevo-provincia', etiqueta: 'Provincia' }] : []),
    ...(alcance === 'ENTIDAD' && !entidadId ? [{ id: 'nuevo-entidad', etiqueta: 'Entidad' }] : []),
    ...(alcance === 'ARMA' && !armaId ? [{ id: 'nuevo-arma', etiqueta: 'Arma' }] : []),
    ...(!titulo.trim() ? [{ id: 'nuevo-titulo', etiqueta: 'Título' }] : []),
    ...(repetir === 'otro' && !cadaMeses ? [{ id: 'nuevo-cada', etiqueta: 'Cada cuántos meses' }] : []),
    ...(fechaInvalida ? [{ id: modo === 'guardo' ? 'nuevo-vence' : 'nuevo-limite', etiqueta: 'Revisar las fechas' }] : []),
    ...(modo === 'guardo' && exigeArchivo && !archivo && !enlace.trim() ? [{ id: 'nuevo-archivo', etiqueta: 'Archivo o enlace' }] : []),
    ...(modo === 'guardo' && cadaMeses && !venceEl ? [{ id: 'nuevo-vence', etiqueta: 'Vence (para repetir)' }] : []),
    ...(modo === 'guardo' && cadaMeses && !responsableId ? [{ id: 'nuevo-responsable', etiqueta: 'Responsable (para repetir)' }] : []),
    ...(modo === 'pido' && personas.length === 0 ? [{ id: 'nuevo-personas', etiqueta: 'A quién se lo pides' }] : []),
    ...(modo === 'pido' && !fechaLimite && !fechaInvalida ? [{ id: 'nuevo-limite', etiqueta: 'Fecha límite' }] : []),
    ...(modo === 'pido' ? otros.flatMap((o, i) => [
      ...(!o.nombre.trim() ? [{ id: `otro-nombre-${o.key}`, etiqueta: `Documento ${i + 2}: nombre` }] : []),
    ]) : []),
  ];
  // «Guardar como borrador»: Contratación Pública, en cualquier «A qué aplica», sin repetir (una regla crea pedidos ya enviados).
  const puedeBorrador = modo === 'pido' && puedeEntidad && !cadaMeses;

  const guardar = async (borrador = false) => {
    if (faltan.length || saving) return;
    setSaving(true);
    setError('');
    try {
      if (modo === 'guardo') {
        await crearDocumento({
          tipoId: tipoId === '' ? undefined : tipoId,
          alcance,
          nombre: titulo.trim(),
          provincia: alcance === 'PROVINCIA' ? provincia : '',
          entidadId: alcance === 'ENTIDAD' && entidadId !== '' ? String(entidadId) : '',
          armaId: alcance === 'ARMA' && armaId !== '' ? String(armaId) : '',
          numero: '',
          emisor: '',
          emitidoEl: '',
          venceEl,
          responsableId: responsableId === '' ? '' : String(responsableId),
          notas: '',
          enlace: enlace.trim(),
          renovarDesde: venceEl && desde ? desde : '',
          repetirCadaMeses: cadaMeses && venceEl ? String(cadaMeses) : '',
        }, archivo);
        onCreado({ modo, aviso: 'Documento guardado.' });
      } else {
        const creado = await createPedido({
          nombre: titulo.trim(),
          descripcion: nota.trim() || undefined,
          fechaLimite,
          responsableIds: personas,
          ...(tipoId ? { tipoId } : {}),
          alcance,
          ...(alcance === 'PROVINCIA' && provincia ? { provincia } : {}),
          ...(alcance === 'ENTIDAD' && entidadId !== '' ? { entidadId } : {}),
          ...(alcance === 'ARMA' && armaId !== '' ? { armaId } : {}),
          ...(cadaMeses ? { repetirCadaMeses: cadaMeses } : {}),
          ...(borrador ? { borrador: true } : {}),
          ...(renovarId ? { documentoId: renovarId } : {}),
          ...(otros.length ? { otros: otros.map((o) => ({ nombre: o.nombre.trim(), responsableIds: personas, ...(o.tipoId ? { tipoId: o.tipoId } : {}), ...(o.fechaLimite ? { fechaLimite: o.fechaLimite } : {}) })) } : {}),
        });
        const nombres = usuarios.filter((u) => personas.includes(u.id)).map((u) => u.fullName).join(', ');
        const cuantos = otros.length ? `Los ${otros.length + 1} documentos` : 'El pedido';
        onCreado({ modo, ...(borrador ? { borradorSolicitudId: creado.solicitudId } : {}), aviso: borrador
          ? `Borrador guardado: todavía no le llega a nadie.`
          : `${cuantos} se ${otros.length ? 'enviaron' : 'envió'} a ${nombres || 'las personas elegidas'}.${cadaMeses ? ` Se pedirá de nuevo ${textoCada(cadaMeses)}.` : ''}` });
      }
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, modo === 'guardo' ? 'No se pudo guardar el documento. Inténtalo de nuevo.' : borrador ? 'No se pudo guardar el borrador. Inténtalo de nuevo.' : 'No se pudo enviar el pedido. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  };

  const notaRepite = (): string | null => {
    if (!cadaMeses) return null;
    if (modo === 'guardo') {
      return venceEl
        ? `Desde el ${formatoFecha(desde || venceEl)} avisamos al responsable; y ${textoCada(cadaMeses)} se le pide la renovación ese mismo día.`
        : 'Escribe cuándo vence: la renovación se pide al llegar «Renovar desde».';
    }
    return fechaLimite
      ? `El pedido se crea solo ${textoCada(cadaMeses)}, el día 1, con fecha límite el día ${diaDe(fechaLimite)}.`
      : `El pedido se crea solo ${textoCada(cadaMeses)}, el día 1. Elige la primera fecha límite.`;
  };

  const persona = (id: number) => usuarios.find((u) => u.id === id);

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <>
      <div className="modal-overlay" onClick={() => { if (!saving) onClose(); }}>
        <div className="modal modal-ventas-lg doc-nuevo" role="dialog" aria-modal="true" aria-labelledby={tituloId} onClick={(e) => e.stopPropagation()}>
          <form onSubmit={(e) => { e.preventDefault(); guardar(); }} noValidate>
            <div className="modal-header">
              <div>
                <h3 id={tituloId}>{modo === 'guardo' ? 'Subir documento' : renovarId ? 'Pedir la renovación' : 'Pedir documento'}</h3>
                <span className="doc-paso">{modo === 'guardo' ? 'Ya lo tienes: queda en Documentos y, si vence, avisamos antes al responsable.' : 'Le llega el aviso a quien elijas; si se atrasa, les avisamos a los dos.'}</span>
              </div>
              <button type="button" className="modal-close" onClick={onClose} disabled={saving} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body">
              <ErrorBanner mensaje={error} />
                <div className="doc-grid">
                  <div className="form-group">
                    <label htmlFor="nuevo-tipo">Tipo *<button type="button" className="doc-link-label" onClick={() => setCreandoTipo(true)}>+ Tipo nuevo</button></label>
                    <BuscadorSelect id="nuevo-tipo" value={tipoId} options={opcionesTipo} onChange={elegirTipo} placeholder="Elige un tipo…" sinOpciones="No hay tipos: crea uno con «+ Tipo nuevo»" />
                  </div>
                  <div className="form-group">
                    <span className="doc-etiqueta" id="nuevo-alcance-l">A qué aplica *</span>
                    <div className="doc-seg" role="group" aria-labelledby="nuevo-alcance-l">
                      {ALCANCES.map((a) => {
                        const bloqueado = a === 'ENTIDAD' && modo === 'pido' && !puedeEntidad;
                        return (
                          <button key={a} type="button" aria-pressed={alcance === a} disabled={bloqueado} title={bloqueado ? 'Solo Contratación Pública pide documentos para una entidad' : undefined} onClick={() => setAlcance(a)}>{ALCANCE_LABEL[a]}</button>
                        );
                      })}
                    </div>
                  </div>

                  {alcance === 'PROVINCIA' && (
                    <div className="form-group">
                      <label htmlFor="nuevo-provincia">Provincia *</label>
                      <BuscadorSelect id="nuevo-provincia" value={provincia} options={opcionesProvincia} onChange={(v) => setProvincia(String(v))} placeholder="Elige la provincia…" />
                    </div>
                  )}
                  {alcance === 'ENTIDAD' && (
                    <div className="form-group">
                      <label htmlFor="nuevo-entidad">Entidad *</label>
                      <BuscadorSelect id="nuevo-entidad" value={entidadId} options={opcionesEntidad} onChange={(v) => setEntidadId(v === '' ? '' : Number(v))} placeholder="Busca por nombre o RUC…" sinOpciones="No hay entidades" />
                {casillaInactivas}
                    </div>
                  )}
                  {alcance === 'ARMA' && (
                    <div className="form-group">
                      <label htmlFor="nuevo-arma">Arma *</label>
                      <BuscadorSelect id="nuevo-arma" value={armaId} options={opcionesArma} onChange={(v) => setArmaId(v === '' ? '' : Number(v))} placeholder="Busca por serie, tipo o marca…" sinOpciones="No hay armas en el inventario" />
                    </div>
                  )}
                  <div className={`form-group${alcance === 'GENERAL' ? ' doc-ancho' : ''}`}>
                    <label htmlFor="nuevo-titulo">Título *</label>
                    <input id="nuevo-titulo" type="text" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160} placeholder="Ej.: Póliza de responsabilidad civil 2027" />
                  </div>

                  {modo === 'guardo' ? (
                    <div className="doc-tres doc-ancho">
                      <div className="form-group">
                        <label htmlFor="nuevo-vence">Vence</label>
                        <DateInput id="nuevo-vence" value={venceEl} onChange={setVenceEl} onInvalidoChange={setFechaInvalida} />
                      </div>
                      <div className="form-group">
                        <label htmlFor="nuevo-desde">Renovar desde</label>
                        {venceEl
                          ? <DateInput id="nuevo-desde" value={desde} onChange={(v) => { setDesdeTocado(true); setRenovarDesde(v); }} onInvalidoChange={setFechaInvalida} />
                          : <input id="nuevo-desde" type="text" value="" placeholder="Primero, cuándo vence" disabled readOnly />}
                      </div>
                      <CampoRepetir repetir={repetir} setRepetir={setRepetir} cadaOtro={cadaOtro} setCadaOtro={setCadaOtro} />
                    </div>
                  ) : (
                    <>
                      <div className="form-group">
                        <label htmlFor="nuevo-vence-p">Vence</label>
                        <input id="nuevo-vence-p" type="text" value="" placeholder="Se escribe al aprobarlo" disabled readOnly />
                        <small className="doc-nota-campo">Si el documento vence, la fecha se pone al revisarlo.</small>
                      </div>
                      <CampoRepetir repetir={repetir} setRepetir={setRepetir} cadaOtro={cadaOtro} setCadaOtro={setCadaOtro} />
                    </>
                  )}
                  {notaRepite() && <div className="doc-repite-nota doc-ancho"><Repeat size={15} aria-hidden /><span>{notaRepite()}</span></div>}

                  {modo === 'guardo' ? (
                    <>
                      <div className="form-group">
                        <label htmlFor="nuevo-archivo">Archivo{exigeArchivo ? ' o enlace *' : ''}</label>
                        <ArchivoInput id="nuevo-archivo" archivo={archivo} onChange={setArchivo} onError={setError} />
                        <input id="nuevo-enlace" type="url" value={enlace} onChange={(e) => setEnlace(e.target.value)} maxLength={2000} placeholder="o pega un enlace https://… (opcional)" aria-label="Enlace" style={{ marginTop: 6 }} />
                      </div>
                      <div className="form-group">
                        <label htmlFor="nuevo-responsable">Responsable de renovarlo{cadaMeses ? ' *' : ''}</label>
                        <BuscadorSelect id="nuevo-responsable" value={responsableId} options={opcionesResponsable} onChange={setResponsableId} placeholder="Busca por nombre o cédula…" vacio="Sin asignar" sinOpciones="No hay personas disponibles" />
                        <small className="doc-nota-campo">Le llegan los avisos para renovarlo.</small>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="form-group doc-ancho">
                        <label htmlFor="nuevo-personas">Se lo pides a *</label>
                        <div className="doc-chips">
                          {personas.map((id) => {
                            const u = persona(id);
                            return (
                              <span key={id} className="doc-persona">
                                {u?.fullName ?? 'Persona'}{u?.documentNumber ? `, CI ${u.documentNumber}` : ''}
                                <button type="button" onClick={() => setPersonas((p) => p.filter((x) => x !== id))} aria-label={`Quitar a ${u?.fullName ?? 'la persona'}`}><X size={12} /></button>
                              </span>
                            );
                          })}
                          <div className="doc-chips-buscar">
                            <BuscadorSelect id="nuevo-personas" value="" options={opcionesPedir} onChange={(v) => { if (v !== '') setPersonas((p) => [...p, Number(v)]); }} placeholder={personas.length ? 'Añadir otra persona…' : 'Busca por nombre o cédula…'} sinOpciones="No hay más personas" />
                          </div>
                        </div>
                      </div>
                      <div className="form-group">
                        <label htmlFor="nuevo-limite">{cadaMeses ? 'Primera fecha límite *' : 'Fecha límite *'}</label>
                        <DateInput id="nuevo-limite" value={fechaLimite} onChange={setFechaLimite} onInvalidoChange={setFechaInvalida} />
                        {cadaMeses && fechaLimite && <small className="doc-nota-campo">Después, el día {diaDe(fechaLimite)} {cadaMeses === 1 ? 'de cada mes' : `cada ${cadaMeses} meses`}.</small>}
                      </div>
                      <div className="form-group">
                        <label htmlFor="nuevo-nota">Nota para quien lo entrega</label>
                        <input id="nuevo-nota" type="text" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} placeholder="Opcional. Ej.: PDF con sello, del mes anterior." />
                      </div>
                      {personas.length > 1 && <small className="doc-nota-campo doc-ancho" style={{ marginTop: -6 }}>Cualquiera de estas personas puede entregar cada documento.</small>}
                      {otros.map((o, i) => (
                        <div key={o.key} className="doc-otro doc-ancho">
                          <div className="doc-otro-cab">
                            <b>Documento {i + 2}</b>
                            <button type="button" className="btn-secondary icon-btn" onClick={() => setOtros((l) => l.filter((x) => x.key !== o.key))} title="Quitar este documento" aria-label={`Quitar el documento ${i + 2}`}><Trash2 size={15} /></button>
                          </div>
                          <div className="doc-otro-grid">
                            <div className="form-group">
                              <label htmlFor={`otro-tipo-${o.key}`}>Tipo</label>
                              <BuscadorSelect id={`otro-tipo-${o.key}`} value={o.tipoId} options={opcionesTipo} vacio="Sin tipo" onChange={(v) => { const t = tipos.find((x) => x.id === v); cambiarOtro(o.key, { tipoId: v === '' ? '' : Number(v), ...(t && !o.nombre.trim() ? { nombre: t.nombre } : {}) }); }} placeholder="Opcional…" sinOpciones="No hay tipos" />
                            </div>
                            <div className="form-group">
                              <label htmlFor={`otro-nombre-${o.key}`}>Qué documento *</label>
                              <input id={`otro-nombre-${o.key}`} type="text" value={o.nombre} onChange={(e) => cambiarOtro(o.key, { nombre: e.target.value })} maxLength={200} placeholder="Ej.: Extracto del SUT" />
                            </div>
                            <div className="form-group">
                              <label htmlFor={`otro-limite-${o.key}`}>Fecha límite</label>
                              <DateInput id={`otro-limite-${o.key}`} value={o.fechaLimite} onChange={(v) => cambiarOtro(o.key, { fechaLimite: v })} />
                              {!o.fechaLimite && <small className="doc-nota-campo">Vacía: la del pedido.</small>}
                            </div>
                          </div>
                        </div>
                      ))}
                      {!renovarId && <div className="doc-ancho">
                        <button type="button" className="btn-secondary" onClick={() => setOtros((l) => [...l, { key: sigOtro++, tipoId: '', nombre: '', fechaLimite: '' }])}><FilePlus size={15} aria-hidden /> Agregar otro documento</button>
                        <small className="doc-nota-campo" style={{ marginLeft: 10 }}>Mismo pedido: a qué aplica, las mismas personas y la fecha límite (salvo que cambies la de una fila); cada documento se entrega y aprueba por separado.</small>
                      </div>}
                    </>
                  )}
                </div>
            </div>
            <div className="modal-actions">
              <FaltaLista faltan={faltan} />
                <>
                  <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>Cancelar</button>
                  {puedeBorrador && (
                    <button type="button" className="btn-secondary" onClick={() => guardar(true)} disabled={fechasMalas.hay || saving || faltan.length > 0} title="Se guarda sin avisar a nadie; lo envías cuando esté listo"><Save size={16} aria-hidden /> Guardar como borrador</button>
                  )}
                  <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || saving || faltan.length > 0}>
                    {modo === 'guardo' ? <Save size={16} aria-hidden /> : <Send size={16} aria-hidden />} {saving ? 'Guardando…' : modo === 'guardo' ? 'Guardar documento' : 'Enviar'}
                  </button>
                </>
            </div>
          </form>
        </div>
      </div>

      {creandoTipo && (
        <TipoDocumentoModal
          tipo={null}
          tipos={tipos}
          onClose={() => setCreandoTipo(false)}
          onGuardado={(t) => { setCreandoTipo(false); onTipoCreado(t); setTipoId(t.id); if (!preset?.entidadId) setAlcance(t.alcance); if (!titulo.trim()) setTitulo(t.nombre); }}
          onUsarExistente={(t) => { setCreandoTipo(false); elegirTipo(t.id); }}
        />
      )}
    </>
    </RegistroFechasContext.Provider>
  );
}

function CampoRepetir({ repetir, setRepetir, cadaOtro, setCadaOtro }: { repetir: Repetir; setRepetir: (r: Repetir) => void; cadaOtro: string; setCadaOtro: (v: string) => void }) {
  return (
    <div className="form-group">
      <label htmlFor="nuevo-repetir">Repetir</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <select className="sel-propio" id="nuevo-repetir" value={repetir} onChange={(e) => setRepetir(e.target.value as Repetir)} style={{ flex: 1, minWidth: 0 }}>
          {REPETIR.map((r) => <option key={r.v} value={r.v}>{r.t}</option>)}
        </select>
        {repetir === 'otro' && (
          <input id="nuevo-cada" type="number" min={1} max={36} value={cadaOtro} onChange={(e) => setCadaOtro(e.target.value)} aria-label="Cada cuántos meses" title="Cada cuántos meses" style={{ width: 88, paddingRight: 6 }} />
        )}
      </div>
      {repetir === 'otro' && <small className="doc-nota-campo">Cada {cadaOtro || '…'} meses.</small>}
    </div>
  );
}

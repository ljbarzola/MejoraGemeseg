import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle, BookOpen, Camera, CheckCircle2, ClipboardList, Clock, Cloud, CloudOff, Flag, ListChecks, Menu, MapPin, MessageSquarePlus, PenLine, Phone, Plus, Send, UploadCloud,
} from 'lucide-react';
import type {
  EstadoViaje, FotoPedida, MomentoFoto, OperacionCarga, PuntoCampo, TipoNovedad, ViajeCampo, CambioGuia,
} from '../../types/custodiaCampo';
import { NOVEDADES, etiquetaNovedad } from '../../types/custodiaCampo';
import { etiquetaEstadoViaje, useAhoraMinuto } from '../../utils/estadoViaje';
import type { GuiaCustodia } from '../../types/custodiaGuia';
import { camposFaltantes, cargaFaltante, gruposDeCarga, gruposDeDatos, type GrupoCampos } from '../../utils/guiaCampo';
import { fechaHoraEC, horaEC, telefonoLlamable } from '../../utils/formatoCampo';
import { type FotoElegida } from './BotonFoto';
import { FotoEnHoja, useFotoLocal } from './FotoEnHoja';
import DatosGuia from './DatosGuia';
import FirmaPad from './FirmaPad';
import FotosSlot from './FotosSlot';
import Hoja from './Hoja';
import Procedimientos from './Procedimientos';
import HojaLlegada from './HojaLlegada';
import { HojaContenedor, HojaHacienda, HojaSello, TarjetaCarga, type HojaCarga } from './CargaSellos';
import Campo, { Req } from './Campo';
import { AvisoBorrador, ViajeBorrador, guardarHojaAbierta, leerHojaAbierta, useBorrador } from './borrador';
import { irAlCampo, useErrores } from './errores';
import CampoTextoDictado from './Dictado';
import { CompartirAlGuardar, ProveedorCompartir, useCompartir } from './Compartir';
import AvisoMarcacion, { AlarmaMarcacion, PreparacionSalida } from './AvisoMarcacion';
import HojaMarcacion from './HojaMarcacion';
import HojaParada from './HojaParada';
import type { SeguimientoVista } from './useSeguimientoCampo';
import { HojaMisViajes, TarjetaSiguienteViaje, siguienteViaje, type MisViajesDatos } from './MisViajes';

/** Una foto lista para guardar: comprimida, con su hora y de dónde salió (cámara o galería). */
export type FotoTomada = FotoElegida;

export interface FotoVista {
  uuid: string;
  momento: MomentoFoto;
  etiqueta?: string | null;
  puntoId?: number | null;
  /** Miniatura local (solo la hay de las fotos tomadas en este celular desde que se abrió la pantalla). */
  url: string | null;
  tomadaEn: string;
  pendiente: boolean;
}

export interface VistaViaje {
  viaje: ViajeCampo;
  /** Estado que se ve en pantalla: el del servidor más lo que está en la cola sin enviar. */
  estado: EstadoViaje;
  guia: GuiaCustodia;
  grupos: GrupoCampos[];
  horaSalida: string | null;
  horaLlegada: string | null;
  puntos: (PuntoCampo & { marcado: string | null; pendiente: boolean })[];
  puntosLibres: { clientUuid?: string; texto: string; ocurridoEn: string }[];
  novedades: { clientUuid: string; novedadTipo: TipoNovedad; texto?: string | null; ocurridoEn: string; pendiente: boolean }[];
  /** Lo que el custodio ya avisó sobre los datos del viaje (las que aún no subieron llevan `pendiente`). */
  observaciones: { clientUuid: string; texto: string; ocurridoEn: string; autorNombre?: string | null; pendiente: boolean }[];
  fotos: FotoVista[];
  /** `momento`: SALIDA o LLEGADA (el cliente) o `EQUIPO:<rol>` (chofer o custodio del viaje). */
  firmas: { momento: string; nombre: string; cargo?: string; firmadaEn: string; pendiente: boolean }[];
}

export interface AccionesViaje {
  /** Una o varias fotos para un pedido («Carga», «Sellos»…): se guardan juntas. */
  onFotoSlot: (momento: MomentoFoto, etiqueta: string, fotos: FotoTomada[]) => Promise<void>;
  onSalida: (texto?: string) => Promise<void>;
  /** «Llegamos»: la firma (si se firmó en la hoja), la llegada con el lugar que escribió el custodio y, si faltaron fotos, el motivo. */
  onLlegada: (datos: { texto?: string; direccion?: string; ciudad?: string; firma?: { png: string; nombre: string; cedula: string; cargo: string }; sinFirmaMotivo?: string }) => Promise<void>;
  onPunto: (dato: { puntoId?: number; texto?: string }, foto: FotoTomada | null) => Promise<void>;
  onNovedad: (dato: { tipo: TipoNovedad; texto: string }, foto: FotoTomada | null) => Promise<void>;
  onFotoLibre: (foto: FotoTomada, comentario: string) => Promise<void>;
  onFirma: (momento: 'SALIDA' | 'LLEGADA', f: { png: string; nombre: string; cedula: string; cargo: string }) => Promise<void>;
  /** Firma del custodio a cargo (puede ser el chofer), al salir o al llegar: el servidor pone su nombre y su cédula. */
  onFirmaEquipo: (cuando: 'SALIDA' | 'LLEGADA', png: string) => Promise<void>;
  /** Contenedores, haciendas y sellos que llena el custodio. Con `foto`, la foto de un sello (va a la cola ANTES que las operaciones). */
  onCarga: (operaciones: OperacionCarga[], foto?: { foto: FotoTomada; uuid: string; etiqueta: string } | null) => Promise<void>;
  onDatos: (cambios: CambioGuia[]) => Promise<void>;
  /** El custodio avisa que algo de los datos del viaje está mal o distinto. */
  onObservacion: (texto: string) => Promise<void>;
  /** Marcación periódica (Fase C): si la carga se ve intacta, un comentario y una foto. */
  onMarcacion: (dato: { intacta: boolean; texto: string }, foto: FotoTomada | null) => Promise<void>;
  /** Parada: motivo, si Operaciones la autorizó, detalle y foto. Se manda como novedad de tipo PARADA. */
  onParada: (dato: { motivo: string; autorizada: boolean; texto: string }, foto: FotoTomada | null) => Promise<void>;
}

export interface Senal {
  tipo: 'ok' | 'pendiente' | 'sin';
  pendientes: number;
  onReintentar: () => void;
}

const claseEstado = (e: EstadoViaje) => (e === 'EN_CAMINO' ? ' cp-estado--camino' : e === 'LLEGO' ? ' cp-estado--llego' : '');

function Dato({ etiqueta, valor }: { etiqueta: string; valor?: ReactNode }) {
  if (valor === null || valor === undefined || valor === '') return null;
  return <div className="cp-dato"><small>{etiqueta}</small><span>{valor}</span></div>;
}

function BloqueFirma({ momento, titulo, firma, obligatoria, error, onAbrir }: {
  momento: 'SALIDA' | 'LLEGADA';
  titulo: string;
  firma: VistaViaje['firmas'][number] | undefined;
  obligatoria: boolean;
  error?: string;
  onAbrir: (m: 'SALIDA' | 'LLEGADA') => void;
}) {
  return (
    <div id={`firma-${momento}`} tabIndex={-1} className={error ? 'cp-campo cp-campo--error' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
      <h3>{titulo}{obligatoria && <Req />}</h3>
      {firma ? (
        <div className="cp-firma-ok"><CheckCircle2 size={22} /> Firmó {firma.nombre} a las {horaEC(firma.firmadaEn)}{firma.pendiente ? ' · por subir' : ''}</div>
      ) : (
        <p className="cp-texto">{obligatoria ? 'Es obligatoria para continuar.' : 'Pídele al cliente que firme con el dedo.'}</p>
      )}
      {error && <span className="cp-campo-error" role="alert">{error}</span>}
      <button type="button" className={`cp-btn${firma ? ' cp-btn--suave' : ' cp-btn--primario'}`} onClick={() => onAbrir(momento)}>
        <PenLine size={22} /> {firma ? 'Firmar de nuevo' : 'Pedir firma'}
      </button>
    </div>
  );
}

function HojaPunto({ punto, onClose, onGuardar, onError }: {
  punto: PuntoCampo;
  onClose: () => void;
  onGuardar: (foto: FotoTomada | null) => Promise<unknown>;
  onError: (m: string) => void;
}) {
  const { foto, poner } = useFotoLocal();
  const [guardando, setGuardando] = useState(false);
  return (
    <Hoja titulo={`Punto ${punto.orden}: ${punto.nombre}`} onClose={onClose} bloqueada={guardando}>
      <p className="cp-texto">Se guarda la hora de ahora. La foto es opcional.</p>
      <FotoEnHoja foto={foto} onFoto={poner} onError={onError} texto="Foto del punto (opcional)" />
      <button type="button" className="cp-btn cp-btn--ok" disabled={guardando} onClick={async () => { setGuardando(true); try { await onGuardar(foto); } finally { setGuardando(false); } }}>
        <MapPin size={24} /> {guardando ? 'Guardando...' : 'Marcar ahora'}
      </button>
    </Hoja>
  );
}

function HojaPuntoLibre({ onClose, onGuardar }: { onClose: () => void; onGuardar: (texto: string) => Promise<boolean> }) {
  const control = useBorrador('punto-libre', { texto: '' });
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  return (
    <Hoja titulo="Punto no previsto" onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="punto-libre" etiqueta="¿Dónde están?" obligatorio error={errores['punto-libre']}>
        <CampoTextoDictado id="punto-libre" value={control.valor.texto} onChange={(t) => { control.poner({ texto: t }); limpiar('punto-libre'); }} maxLength={160} placeholder="Ej: Gasolinera km 52" invalido={!!errores['punto-libre']} />
      </Campo>
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={async () => {
        if (!control.valor.texto.trim()) { fallar([{ id: 'punto-libre', mensaje: 'Escribe dónde están.' }]); return; }
        setGuardando(true);
        try { if (await onGuardar(control.valor.texto.trim())) control.terminar(); } finally { setGuardando(false); }
      }}>{guardando ? 'Guardando...' : 'Guardar punto'}</button>
    </Hoja>
  );
}

function HojaNovedad({ onClose, onGuardar, onError }: {
  onClose: () => void;
  onGuardar: (dato: { tipo: TipoNovedad; texto: string }, foto: FotoTomada | null) => Promise<boolean>;
  onError: (m: string) => void;
}) {
  const control = useBorrador<{ tipo: TipoNovedad | ''; texto: string }>('novedad', { tipo: '', texto: '' });
  const { tipo, texto } = control.valor;
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  const { foto, poner } = useFotoLocal();
  const comp = useCompartir();
  return (
    <Hoja titulo="Incidente en ruta" onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="novedad-tipo" etiqueta="Tipo de incidente" obligatorio error={errores['novedad-tipo']}>
        <div className="cp-opciones" role="group" aria-label="Tipo de incidente" id="novedad-tipo" tabIndex={-1}>
          {NOVEDADES.map((n) => (
            <button key={n.valor} type="button" className="cp-opcion" aria-pressed={tipo === n.valor} onClick={() => { control.poner({ tipo: n.valor }); limpiar('novedad-tipo'); }}>{n.etiqueta}</button>
          ))}
        </div>
      </Campo>
      <Campo id="novedad-texto" etiqueta="¿Qué pasó?" obligatorio={tipo === 'OTRO'} error={errores['novedad-texto']}>
        <CampoTextoDictado id="novedad-texto" multiline value={texto} onChange={(t) => { control.poner({ texto: t }); limpiar('novedad-texto'); }} maxLength={500} placeholder="Ej: Retén de la policía en el km 40, nos detuvieron 15 minutos" invalido={!!errores['novedad-texto']} />
      </Campo>
      <FotoEnHoja foto={foto} onFoto={poner} onError={onError} texto="Foto (opcional)" />
      <CompartirAlGuardar control={comp} />
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={async () => {
        const fallos = [];
        if (!tipo) fallos.push({ id: 'novedad-tipo', mensaje: 'Elige qué tipo de incidente es.' });
        if (tipo === 'OTRO' && !texto.trim()) fallos.push({ id: 'novedad-texto', mensaje: 'Describe qué pasó.' });
        if (fallos.length || !tipo) { fallar(fallos); return; }
        // Se comparte en este mismo toque (el navegador no deja después de un «await»); el guardado sigue su camino.
        comp.compartir({ titulo: 'Incidente', hora: new Date().toISOString(), resumen: etiquetaNovedad(tipo), detalles: [{ etiqueta: 'Detalle', valor: texto }], foto: foto?.foto });
        setGuardando(true);
        try { if (await onGuardar({ tipo, texto: texto.trim() }, foto)) control.terminar(); } finally { setGuardando(false); }
      }}><Send size={22} /> {guardando ? 'Enviando...' : 'Enviar incidente'}</button>
    </Hoja>
  );
}

function HojaFotoLibre({ onClose, onGuardar, onError }: {
  onClose: () => void;
  onGuardar: (foto: FotoTomada, comentario: string) => Promise<boolean>;
  onError: (m: string) => void;
}) {
  const control = useBorrador('foto', { comentario: '' });
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  const { foto, poner } = useFotoLocal();
  const comp = useCompartir();
  return (
    <Hoja titulo="Foto" onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <FotoEnHoja id="foto-libre-foto" etiqueta="Foto" obligatoria foto={foto} onFoto={(f) => { poner(f); limpiar('foto-libre-foto'); }} onError={onError} error={errores['foto-libre-foto']} />
      <Campo id="foto-comentario" etiqueta="Comentario (opcional)">
        <CampoTextoDictado id="foto-comentario" value={control.valor.comentario} onChange={(t) => control.poner({ comentario: t })} maxLength={200} placeholder="Ej: Así se ve el sello al llegar" />
      </Campo>
      <CompartirAlGuardar control={comp} />
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={async () => {
        if (!foto) { fallar([{ id: 'foto-libre-foto', mensaje: 'Toma la foto primero.' }]); return; }
        comp.compartir({ titulo: 'Foto', hora: new Date().toISOString(), detalles: [{ etiqueta: 'Comentario', valor: control.valor.comentario }], foto: foto.foto });
        setGuardando(true);
        try { if (await onGuardar(foto, control.valor.comentario.trim())) control.terminar(); } finally { setGuardando(false); }
      }}>{guardando ? 'Guardando...' : 'Guardar foto'}</button>
    </Hoja>
  );
}

/** El custodio le avisa a Operaciones que algo de los datos del viaje está mal o distinto. */
function HojaObservacion({ onClose, onGuardar }: { onClose: () => void; onGuardar: (texto: string) => Promise<boolean> }) {
  const control = useBorrador('observacion', { texto: '' });
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  return (
    <Hoja titulo="Agregar observación" onClose={onClose} bloqueada={guardando}>
      <p className="cp-texto">Indica qué dato del viaje es incorrecto o distinto; Operaciones lo revisará. Ejemplo: «Fueron 3 contenedores, no 2».</p>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="obs-texto" etiqueta="¿Qué está mal o distinto?" obligatorio error={errores['obs-texto']}>
        <CampoTextoDictado id="obs-texto" multiline value={control.valor.texto} onChange={(t) => { control.poner({ texto: t }); limpiar('obs-texto'); }} maxLength={500} placeholder="Ej: Fueron 3 contenedores, no 2" invalido={!!errores['obs-texto']} />
      </Campo>
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={async () => {
        if (!control.valor.texto.trim()) { fallar([{ id: 'obs-texto', mensaje: 'Escribe la observación.' }]); return; }
        setGuardando(true);
        try { if (await onGuardar(control.valor.texto.trim())) control.terminar(); } finally { setGuardando(false); }
      }}><Send size={22} /> {guardando ? 'Enviando...' : 'Enviar observación'}</button>
    </Hoja>
  );
}

/**
 * Destino del viaje (2026-12-07): muchas veces ni Operaciones ni el custodio saben a dónde van; se sabe siguiendo a los
 * camiones. La tarjeta lo muestra («Por definir» si falta) y deja anotarlo o cambiarlo en cualquier momento del viaje.
 */
function TarjetaDestino({ llegada, ocupado, onAbrir }: {
  llegada: { ciudad: string | null; direccion: string | null };
  ocupado: boolean;
  onAbrir: () => void;
}) {
  const hay = !!(llegada.ciudad || llegada.direccion);
  return (
    <section className="cp-card" id="destino-viaje">
      <h2>Destino</h2>
      {hay
        ? <div className="cp-dato"><small>A dónde van</small><span>{[llegada.ciudad, llegada.direccion].filter(Boolean).join(' · ')}</span></div>
        : <p className="cp-texto">Por definir. Cuando sepas a dónde van (siguiendo a los camiones), anótalo aquí: Operaciones lo ve al instante.</p>}
      <button type="button" className="cp-btn" disabled={ocupado} onClick={onAbrir}>
        <MapPin size={22} /> {hay ? 'Cambiar destino' : 'Anotar destino'}
      </button>
    </section>
  );
}

function HojaDestino({ llegada, onClose, onGuardar }: {
  llegada: { ciudad: string | null; direccion: string | null };
  onClose: () => void;
  onGuardar: (d: { ciudad: string; direccion: string }) => Promise<boolean>;
}) {
  const control = useBorrador('destino', { ciudad: llegada.ciudad ?? '', direccion: llegada.direccion ?? '' });
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  const { ciudad, direccion } = control.valor;
  return (
    <Hoja titulo="Destino" onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Llena al menos uno de los dos. Lo que escribas reemplaza al destino que tenía el viaje.</p>
      <AvisoBorrador control={control} />
      <Campo id="destino-ciudad" etiqueta="Ciudad" error={errores['destino-ciudad']}>
        <CampoTextoDictado id="destino-ciudad" value={ciudad} onChange={(t) => { control.poner({ ciudad: t }); limpiar('destino-ciudad'); }} maxLength={100} placeholder="Ej: Machala" invalido={!!errores['destino-ciudad']} />
      </Campo>
      <Campo id="destino-direccion" etiqueta="Dirección o lugar" ayuda="Ej: la bodega, el puerto o la hacienda.">
        <CampoTextoDictado id="destino-direccion" value={direccion} onChange={(t) => { control.poner({ direccion: t }); limpiar('destino-ciudad'); }} maxLength={200} placeholder="Ej: Puerto Bolívar, muelle 3" />
      </Campo>
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={async () => {
        if (!ciudad.trim() && !direccion.trim()) { fallar([{ id: 'destino-ciudad', mensaje: 'Escribe la ciudad o el lugar a donde van.' }]); return; }
        setGuardando(true);
        try { if (await onGuardar({ ciudad: ciudad.trim(), direccion: direccion.trim() })) control.terminar(); } finally { setGuardando(false); }
      }}><MapPin size={22} /> {guardando ? 'Guardando...' : 'Guardar destino'}</button>
    </Hoja>
  );
}

/** El viaje se creó sin lugar de salida: se elige una dirección del cliente con un toque, o se escribe. */
function HojaLugarSalida({ direcciones, onClose, onGuardar, onSaltar }: {
  direcciones: NonNullable<ViajeCampo['direccionesSalida']>;
  onClose: () => void;
  onGuardar: (direccionId: number | null, direccion: string) => Promise<boolean>;
  /** Solo al tocar «Salimos»: seguir sin anotarlo. */
  onSaltar?: () => void;
}) {
  const [otra, setOtra] = useState(direcciones.length === 0);
  const [texto, setTexto] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const guardar = async (id: number | null, direccion: string) => {
    setGuardando(true);
    try { await onGuardar(id, direccion); } finally { setGuardando(false); }
  };
  return (
    <Hoja titulo="¿De dónde salen?" onClose={onClose} bloqueada={guardando}>
      {direcciones.map((d) => (
        <button key={d.id} type="button" className="cp-btn" style={{ flexDirection: 'column', gap: 2 }} disabled={guardando} onClick={() => { void guardar(d.id, d.direccion); }}>
          <span>{d.nombre}</span>
          <small style={{ fontWeight: 500 }}>{d.direccion}</small>
        </button>
      ))}
      {!otra ? (
        <button type="button" className="cp-btn cp-btn--suave" disabled={guardando} onClick={() => setOtra(true)}>Escribir otra dirección</button>
      ) : (
        <>
          <Campo id="lugar-salida" etiqueta="Dirección o lugar de salida" error={error}>
            <CampoTextoDictado id="lugar-salida" value={texto} onChange={(t) => { setTexto(t); setError(''); }} maxLength={200} placeholder="Ej: bodega en el km 5 vía a Daule" invalido={!!error} />
          </Campo>
          <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={() => {
            if (!texto.trim()) { setError('Escribe de dónde salen.'); return; }
            void guardar(null, texto.trim());
          }}><MapPin size={22} /> {guardando ? 'Guardando...' : 'Guardar'}</button>
        </>
      )}
      {onSaltar && <button type="button" className="cp-btn cp-btn--suave" disabled={guardando} onClick={onSaltar}>Salir sin anotarlo</button>}
    </Hoja>
  );
}

/** «Faltan fotos» al salir: el botón no se bloquea, pero hay que escribir por qué (queda anotado en el viaje). */
function HojaFaltanFotos({ faltan, boton, onClose, onConfirmar }: {
  faltan: string[];
  boton: string;
  onClose: () => void;
  onConfirmar: (motivo: string) => Promise<void>;
}) {
  const control = useBorrador('faltan-salida', { motivo: '' });
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  return (
    <Hoja titulo="Faltan fotos" onClose={onClose} bloqueada={guardando}>
      <div className="cp-msg cp-msg--aviso">No tomaste: {faltan.join(', ')}.</div>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="motivo-fotos" etiqueta="¿Por qué no las tomaste?" obligatorio error={errores['motivo-fotos']}>
        <CampoTextoDictado id="motivo-fotos" multiline value={control.valor.motivo} onChange={(t) => { control.poner({ motivo: t }); limpiar('motivo-fotos'); }} maxLength={300} placeholder="Ej: La cámara del celular no funcionaba" invalido={!!errores['motivo-fotos']} />
      </Campo>
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando} onClick={async () => {
        if (!control.valor.motivo.trim()) { fallar([{ id: 'motivo-fotos', mensaje: 'Escribe el motivo para poder continuar.' }]); return; }
        setGuardando(true);
        try { await onConfirmar(control.valor.motivo.trim()); control.terminar(); } finally { setGuardando(false); }
      }}>{guardando ? 'Guardando...' : boton}</button>
      <button type="button" className="cp-btn cp-btn--suave" onClick={onClose} disabled={guardando}>Volver a tomar las fotos</button>
    </Hoja>
  );
}

/** «Salimos» pide confirmación si falta más que esto para la hora programada. */
const MINUTOS_SALIDA_TEMPRANA = 30;

type HojaAbierta =
  | { tipo: 'punto'; punto: PuntoCampo }
  | { tipo: 'libre' }
  | { tipo: 'novedad' }
  | { tipo: 'foto' }
  | { tipo: 'datos' }
  | { tipo: 'observacion' }
  | { tipo: 'destino' }
  | { tipo: 'marcacion' }
  | { tipo: 'parada' }
  | { tipo: 'llegada' }
  | { tipo: 'firma'; momento: 'SALIDA' }
  | { tipo: 'firma-acargo' }
  | { tipo: 'faltan'; momento: 'SALIDA'; faltan: string[] }
  | { tipo: 'carga'; carga: HojaCarga }
  | { tipo: 'menu' };

/** Lo que se recuerda de la hoja abierta para volver a abrirla si la página se recarga (el contenido va en los borradores). */
type HojaGuardada = { tipo: Exclude<HojaAbierta['tipo'], 'menu'>; puntoId?: number; carga?: HojaCarga };

export default function PantallaViaje(props: Parameters<typeof PantallaViajeInterna>[0]) {
  // Los borradores de los formularios se guardan por viaje.
  return <ViajeBorrador viajeId={props.vista.viaje.id}><PantallaViajeInterna {...props} /></ViajeBorrador>;
}

function PantallaViajeInterna({
  vista, acciones, senal, seguimiento, nombreUsuario, onSalir, onError, alertas, misViajes,
}: {
  vista: VistaViaje;
  acciones: AccionesViaje;
  senal: Senal;
  /** Marcaciones, alarma, ubicación y parada (viene de `useSeguimientoCampo`, que vive en CampoPage). */
  seguimiento: SeguimientoVista;
  nombreUsuario: string;
  onSalir: () => void;
  onError: (m: string) => void;
  alertas: ReactNode;
  /** «Mis viajes de hoy»: la lista de viajes de la persona y cómo pasar a otro (null si no se conoce). */
  misViajes?: MisViajesDatos | null;
}) {
  const { viaje } = vista;
  const [mensaje, setMensaje] = useState('');
  // Confirmación de lo último que se guardó (2026-12-22): el custodio ve «✓ Foto de salida guardada» y no duda si se envió.
  const [confirmacion, setConfirmacion] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [errorFirmaSalida, setErrorFirmaSalida] = useState('');
  const [verDatos, setVerDatos] = useState(false);
  const [verProcedimientos, setVerProcedimientos] = useState(false);
  const [verMisViajes, setVerMisViajes] = useState(false);
  // «Salimos» mucho antes de la hora programada: se pide confirmar (puede ser un toque por error o el viaje equivocado).
  const [confirmaTemprano, setConfirmaTemprano] = useState(false);
  const mensajeRef = useRef<HTMLDivElement>(null);
  // Aviso corto que no es un error (por ejemplo: «adjunta la foto a mano» después de compartir por WhatsApp).
  const [aviso, setAviso] = useState('');
  useEffect(() => {
    if (!aviso) return undefined;
    const t = window.setTimeout(() => setAviso(''), 15_000);
    return () => window.clearTimeout(t);
  }, [aviso]);
  const encabezadoCompartir = [viaje.numeroGuia, viaje.cliente?.nombre].filter(Boolean).join(' · ');
  const contextoCompartir = useMemo(() => ({ encabezado: encabezadoCompartir, avisar: setAviso }), [encabezadoCompartir]);

  const terminado = vista.estado === 'LLEGO' || viaje.soloLectura;
  // Las fotos que se piden salen de la configuración (por tipo de servicio); la pantalla no las trae escritas.
  const pedidasSalida = viaje.fotosPedidas?.SALIDA ?? [];
  const pedidasLlegada = viaje.fotosPedidas?.LLEGADA ?? [];
  const fotosDe = (momento: MomentoFoto, etiqueta: string) =>
    vista.fotos.filter((f) => f.momento === momento && f.etiqueta === etiqueta);
  // Un pedido está hecho con al menos una foto; solo se pide explicar los OBLIGATORIOS que faltan.
  const faltanDe = (momento: 'SALIDA' | 'LLEGADA', lista: FotoPedida[]) =>
    lista.filter((p) => p.obligatoria && fotosDe(momento, p.nombre).length === 0).map((p) => p.nombre);
  const firmaDe = (m: 'SALIDA' | 'LLEGADA') => vista.firmas.find((f) => f.momento === m);
  const pideFirmaSalida = viaje.firmaMomento === 'SALIDA' || viaje.firmaMomento === 'AMBOS';
  // Quien va a cargo firma en los mismos momentos que el cliente y nunca es obligatorio.
  const personaACargo = (viaje.personal ?? []).find((p) => p.rol === viaje.aCargo) ?? null;
  const firmaACargoSalida = vista.firmas.find((f) => f.momento === 'EQUIPO:SALIDA');
  const pideFirmaLlegada = viaje.firmaMomento === 'LLEGADA' || viaje.firmaMomento === 'AMBOS';
  const faltanDatos = camposFaltantes(gruposDeDatos(vista.grupos));
  const faltaCargaYHacienda = [...cargaFaltante(vista.guia, viaje.tipo), ...camposFaltantes(gruposDeCarga(vista.grupos))];
  // Las fotos de los sellos se ven en su propia tarjeta, no entre las fotos del recorrido.
  const fotosLibres = vista.fotos.filter((f) => f.momento !== 'SALIDA' && f.momento !== 'LLEGADA' && f.momento !== 'SELLO');

  // Si la pantalla se cerró o se recargó con una hoja abierta (la cámara, una alarma, otra aplicación), se vuelve a
  // abrir; lo escrito vuelve de los borradores. Solo si esa hoja todavía tiene sentido con el estado del viaje.
  const restaurarHoja = (): HojaAbierta | null => {
    const g = leerHojaAbierta<HojaGuardada>(viaje.id);
    if (!g) return null;
    const listo = vista.estado === 'LISTO_PARA_CUSTODIAR' && !viaje.soloLectura;
    const camino = vista.estado === 'EN_CAMINO' && !viaje.soloLectura;
    switch (g.tipo) {
      case 'observacion': return { tipo: 'observacion' };
      case 'datos': return listo || camino ? { tipo: 'datos' } : null;
      case 'destino': return listo || camino ? { tipo: 'destino' } : null;
      case 'carga': return (listo || camino) && g.carga ? { tipo: 'carga', carga: g.carga } : null;
      case 'novedad': case 'foto': case 'libre': case 'llegada': case 'marcacion': case 'parada': return camino ? { tipo: g.tipo } : null;
      case 'punto': {
        const punto = vista.puntos.find((x) => x.id === g.puntoId && !x.marcado);
        return camino && punto ? { tipo: 'punto', punto } : null;
      }
      case 'firma': return listo && pideFirmaSalida && !firmaDe('SALIDA') ? { tipo: 'firma', momento: 'SALIDA' } : null;
      case 'faltan': {
        const faltan = faltanDe('SALIDA', pedidasSalida);
        return listo && faltan.length ? { tipo: 'faltan', momento: 'SALIDA', faltan } : null;
      }
      default: return null;
    }
  };
  const [hoja, setHoja] = useState<HojaAbierta | null>(restaurarHoja);
  // La etiqueta del viaje se recalcula cada minuto: pasa sola de «Programado» a «Listo para salir».
  const ahoraMin = useAhoraMinuto();
  const etiquetaViaje = etiquetaEstadoViaje(vista.estado, viaje.fechaHoraSalida, ahoraMin);

  useEffect(() => {
    if (!hoja || hoja.tipo === 'menu') { guardarHojaAbierta(viaje.id, null); return; }
    const g: HojaGuardada = hoja.tipo === 'punto' ? { tipo: 'punto', puntoId: hoja.punto.id }
      : hoja.tipo === 'carga' ? { tipo: 'carga', carga: hoja.carga }
        : { tipo: hoja.tipo };
    guardarHojaAbierta(viaje.id, g);
  }, [hoja, viaje.id]);

  useEffect(() => { if (mensaje) mensajeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [mensaje]);
  useEffect(() => {
    if (!confirmacion) return;
    const t = window.setTimeout(() => setConfirmacion(''), 3500);
    return () => window.clearTimeout(t);
  }, [confirmacion]);

  // Mientras se llena la marcación la alarma no suena (si se cierra sin enviar, vuelve a sonar a los 30 s).
  const { pausarAlarma } = seguimiento;
  const llenandoMarcacion = hoja?.tipo === 'marcacion';
  useEffect(() => { pausarAlarma(llenandoMarcacion); }, [llenandoMarcacion, pausarAlarma]);

  // Los errores de foto y de acciones se muestran en el cuerpo (lo ve quien ya bajó) y no se pierden.
  const avisar = (m: string) => { setMensaje(m); onError(m); };
  const cerrar = () => setHoja(null);
  // Guardar desde una hoja: la hoja se cierra siempre; devuelve si salió bien (si no, el borrador queda y el aviso se ve en el cuerpo).
  const seguro = async (f: () => Promise<void>, hecho?: string): Promise<boolean> => {
    let ok = true;
    try { await f(); if (hecho) setConfirmacion(hecho); } catch (err) { console.error(err); ok = false; setMensaje('No se pudo guardar en el celular. Inténtalo de nuevo.'); }
    cerrar();
    return ok;
  };
  const hacer = async (f: () => Promise<void>, hecho?: string) => {
    setMensaje('');
    setOcupado(true);
    try { await f(); if (hecho) setConfirmacion(hecho); } catch (err) { console.error(err); setMensaje('No se pudo guardar en el celular. Inténtalo de nuevo.'); } finally { setOcupado(false); }
  };

  // Viaje sin lugar de salida: se ofrece en una tarjeta y se pregunta una vez al tocar «Salimos».
  const sinLugarSalida = !terminado && !(viaje.salida.direccion ?? '').trim();
  const [lugarSalida, setLugarSalida] = useState<'cerrado' | 'tarjeta' | 'alSalir'>('cerrado');
  const lugarPreguntado = useRef<number | null>(null);

  const salimos = (yaConfirmado = false) => {
    if (sinLugarSalida && lugarPreguntado.current !== viaje.id) {
      lugarPreguntado.current = viaje.id;
      setLugarSalida('alSalir');
      return;
    }
    // Más de 30 min antes de la hora programada: primero se confirma.
    const salidaProgramada = viaje.fechaHoraSalida ? new Date(viaje.fechaHoraSalida).getTime() : NaN;
    if (!yaConfirmado && Number.isFinite(salidaProgramada) && salidaProgramada - Date.now() > MINUTOS_SALIDA_TEMPRANA * 60_000) {
      setConfirmaTemprano(true);
      return;
    }
    // El toque de «Salimos» es el permiso que el navegador exige para poder sonar la alarma después.
    void seguimiento.activarAlarma();
    setMensaje('');
    setErrorFirmaSalida('');
    if (pideFirmaSalida && viaje.firmaObligatoria && !firmaDe('SALIDA')) {
      // El aviso queda en el bloque de la firma y la vista va hasta él.
      setErrorFirmaSalida('Falta la firma de entrega en origen. Toca «Pedir firma».');
      window.setTimeout(() => irAlCampo('firma-SALIDA'), 30);
      return;
    }
    const faltan = faltanDe('SALIDA', pedidasSalida);
    if (faltan.length) { setHoja({ tipo: 'faltan', momento: 'SALIDA', faltan }); return; }
    void hacer(() => acciones.onSalida(), 'Salida registrada. La oficina ya sabe que salieron.');
  };

  /** Guarda contenedores, haciendas o sellos (con la foto del sello, si la hay): la hoja se cierra y avisa si salió bien. */
  const guardarCarga = (operaciones: OperacionCarga[], foto: { foto: FotoTomada; uuid: string; etiqueta: string } | null) =>
    seguro(() => acciones.onCarga(operaciones, foto));
  const guardarConCampos = (operaciones: OperacionCarga[], cambios: CambioGuia[]) =>
    seguro(async () => {
      await acciones.onCarga(operaciones, null);
      if (cambios.length) await acciones.onDatos(cambios);
    });
  const tarjetaCarga = (
    <TarjetaCarga
      vista={vista} ocupado={ocupado}
      onAbrir={(carga) => { setMensaje(''); setHoja({ tipo: 'carga', carga }); }}
    />
  );

  const tarjetaDestino = (
    <TarjetaDestino llegada={viaje.llegada} ocupado={ocupado} onAbrir={() => { setMensaje(''); setHoja({ tipo: 'destino' }); }} />
  );
  // Un viaje listo con la salida programada en el futuro: se avisa que no hará ruido hasta «Salimos».
  const programadoPara = etiquetaViaje.clave === 'PROGRAMADO' ? viaje.fechaHoraSalida : null;

  const botonDatos = gruposDeDatos(vista.grupos).length > 0 && (
    <button type="button" className="cp-btn" onClick={() => setHoja({ tipo: 'datos' })}>
      <ClipboardList size={22} /> Completar datos{faltanDatos.length ? ` (${faltanDatos.length} por llenar)` : ''}
    </button>
  );

  const filasFotos = (momento: 'SALIDA' | 'LLEGADA', lista: FotoPedida[]) =>
    lista.map((pedido) => (
      <FotosSlot
        key={pedido.nombre} pedido={pedido} fotos={fotosDe(momento, pedido.nombre)}
        deshabilitada={ocupado} viajeCreadoEn={viaje.creadoEn} onError={avisar}
        onFotos={(fs) => { void hacer(() => acciones.onFotoSlot(momento, pedido.nombre, fs), `${fs.length > 1 ? 'Fotos guardadas' : 'Foto guardada'}: ${pedido.nombre}.`); }}
      />
    ));

  return (
    <ProveedorCompartir value={contextoCompartir}>
      <header className="cp-cabecera">
        <div className="cp-cabecera-fila">
          <div style={{ minWidth: 0 }}>
            <div className="cp-cabecera-guia">
              {viaje.numeroGuia}{' '}
              {/* Una sola etiqueta calculada: «Programado» (con «sale HH:MM» debajo) hasta la hora de salida y «Listo para salir» desde entonces. */}
              <span
                className={`cp-estado${claseEstado(vista.estado)}`}
                style={etiquetaViaje.clave === 'PROGRAMADO' ? { background: etiquetaViaje.fondo, color: etiquetaViaje.color, display: 'inline-flex', alignItems: 'center', gap: 4 } : undefined}
              >
                {etiquetaViaje.clave === 'PROGRAMADO' && <Clock size={14} aria-hidden />}
                {etiquetaViaje.corto}
              </span>
            </div>
            {etiquetaViaje.detalle && (
              <div style={{ fontSize: 12, lineHeight: 1.3, color: 'rgba(255,255,255,0.75)' }}>{etiquetaViaje.detalle}</div>
            )}
            <div className="cp-cabecera-cliente">{viaje.cliente?.nombre || 'Sin cliente'}</div>
          </div>
          <div className="cp-cabecera-acciones">
            {viaje.telefonoOperaciones && (
              <a className="cp-icono-btn cp-icono-btn--llamar" href={`tel:${telefonoLlamable(viaje.telefonoOperaciones)}`} aria-label="Llamar a Operaciones" title="Llamar a Operaciones">
                <Phone size={22} />
              </a>
            )}
            <button type="button" className="cp-icono-btn" onClick={() => setVerProcedimientos(true)} aria-label="Procedimientos" title="Procedimientos"><BookOpen size={22} /></button>
            <button type="button" className="cp-icono-btn" onClick={() => setHoja({ tipo: 'menu' })} aria-label="Menú"><Menu size={24} /></button>
          </div>
        </div>
        <div className={`cp-senal cp-senal--${senal.tipo}`} role="status">
          {senal.tipo === 'sin' ? <CloudOff size={20} /> : senal.tipo === 'pendiente' ? <UploadCloud size={20} /> : <Cloud size={20} />}
          <span>
            {senal.tipo === 'sin' ? `Sin señal${senal.pendientes ? ` · ${senal.pendientes} por subir` : ''}` : senal.tipo === 'pendiente' ? `${senal.pendientes} por subir` : 'Todo enviado'}
          </span>
          {senal.tipo !== 'ok' && <button type="button" onClick={senal.onReintentar}>Reintentar</button>}
        </div>
        <AlarmaMarcacion s={seguimiento} onMarcar={() => { setMensaje(''); setHoja({ tipo: 'marcacion' }); }} />
      </header>

      <main className="cp-cuerpo">
        {alertas}
        {mensaje && <div className="cp-msg cp-msg--error" role="alert" ref={mensajeRef}>{mensaje}</div>}
        {/* Cinta fija bajo la cabecera, sin captura de toques (no bloquea ningún botón y no tapa los de abajo): se ve aunque la persona haya bajado la pantalla. */}
        {confirmacion && !hoja && <div className="cp-confirmacion" role="status" aria-live="polite">✓ {confirmacion}</div>}
        {aviso && <div className="cp-msg cp-msg--aviso" role="status">{aviso}</div>}

        {misViajes && misViajes.viajes.length > 1 && (
          <button type="button" className="cp-btn cp-btn--suave" onClick={() => setVerMisViajes(true)}>
            <ListChecks size={22} /> Mis viajes de hoy ({misViajes.viajes.length})
          </button>
        )}

        {/* Datos del viaje (solo lectura, plegable) */}
        <section className="cp-card">
          <button type="button" className="cp-btn cp-btn--suave" onClick={() => setVerDatos((v) => !v)} aria-expanded={verDatos}>
            {verDatos ? 'Ocultar datos del viaje' : 'Ver datos del viaje'}
          </button>
          {verDatos && (
            <>
              <Dato etiqueta="Salida" valor={[viaje.salida.ciudad, viaje.salida.direccion].filter(Boolean).join(' · ')} />
              <Dato etiqueta="Llegada" valor={[viaje.llegada.ciudad, viaje.llegada.direccion].filter(Boolean).join(' · ')} />
              {viaje.contactoSitio && (viaje.contactoSitio.nombre || viaje.contactoSitio.telefono) && (
                <Dato etiqueta="Contacto en sitio" valor={
                  <>
                    {viaje.contactoSitio.nombre}
                    {viaje.contactoSitio.telefono && <> · <a href={`tel:${telefonoLlamable(viaje.contactoSitio.telefono)}`}>{viaje.contactoSitio.telefono}</a></>}
                  </>
                } />
              )}
              <Dato etiqueta="Patrulla" valor={viaje.patrulla} />
              <Dato etiqueta="Placa" valor={viaje.placa} />
              {viaje.personal.map((p) => <Dato key={`${p.rol}${p.nombre}`} etiqueta={p.etiqueta ?? p.rol} valor={p.nombre} />)}
              {(vista.guia.contenedores ?? []).map((c, i) => <Dato key={`c${i}`} etiqueta={`Contenedor ${i + 1}`} valor={[c.numero, c.guia && `Guía ${c.guia}`].filter(Boolean).join(' · ')} />)}
              {(vista.guia.haciendas ?? []).map((h, i) => <Dato key={`h${i}`} etiqueta={`Hacienda ${i + 1}`} valor={[h.nombre, h.sacos ? `${h.sacos} sacos` : ''].filter(Boolean).join(' · ')} />)}
              {vista.observaciones.length > 0 && (
                <div>
                  <h3 style={{ marginBottom: 6 }}>Observaciones enviadas</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {vista.observaciones.map((o) => (
                      <div key={o.clientUuid} className="cp-obs">
                        <small>{horaEC(o.ocurridoEn)}{o.autorNombre ? ` · ${o.autorNombre}` : ''}{o.pendiente ? ' · por subir' : ''}</small>
                        <span style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{o.texto}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <button type="button" className="cp-btn" disabled={ocupado} onClick={() => setHoja({ tipo: 'observacion' })}>
                <MessageSquarePlus size={22} /> Agregar observación
              </button>
            </>
          )}
        </section>

        {/* Terminado: resumen de solo lectura */}
        {terminado && (
          <section className="cp-card cp-card--lectura">
            <h2>Viaje terminado</h2>
            <div className="cp-resumen">
              <div className="cp-resumen-fila"><b>{horaEC(vista.horaSalida)}</b><span>Salida</span></div>
              {vista.puntos.filter((p) => p.marcado).map((p) => (
                <div key={p.id} className="cp-resumen-fila"><b>{horaEC(p.marcado)}</b><span>{p.nombre}</span></div>
              ))}
              {vista.puntosLibres.map((p, i) => <div key={i} className="cp-resumen-fila"><b>{horaEC(p.ocurridoEn)}</b><span>{p.texto}</span></div>)}
              {vista.novedades.map((n) => (
                <div key={n.clientUuid} className="cp-resumen-fila"><b>{horaEC(n.ocurridoEn)}</b><span>Incidente: {etiquetaNovedad(n.novedadTipo)}{n.texto ? ` — ${n.texto}` : ''}</span></div>
              ))}
              <div className="cp-resumen-fila"><b>{horaEC(vista.horaLlegada)}</b><span>Llegada</span></div>
            </div>
            {viaje.cerradoSinFirmaMotivo && (
              <div className="cp-msg cp-msg--aviso" role="status">
                <strong>Se cerró sin la firma del cliente.</strong>
                <div>Motivo: {viaje.cerradoSinFirmaMotivo}</div>
              </div>
            )}
            {(viaje.seguimiento?.marcaciones ?? []).length > 0 && (
              <div>
                <h3 style={{ marginBottom: 4 }}>Marcaciones enviadas ({viaje.seguimiento?.marcaciones.length})</h3>
                <div className="cp-resumen">
                  {(viaje.seguimiento?.marcaciones ?? []).map((m) => (
                    <div key={m.clientUuid} className="cp-resumen-fila"><b>{horaEC(m.ocurridoEn)}</b><span>{m.intacta ? 'Carga y sellos intactos' : 'Se encontró algo en la carga'}{m.texto ? ` — ${m.texto}` : ''}</span></div>
                  ))}
                </div>
              </div>
            )}
            <Dato etiqueta="Fotos" valor={String(vista.fotos.length)} />
            {/* Los sellos van agrupados por contenedor; los viejos sin contenedor (varios contenedores) salen aparte. */}
            {(() => {
              const sellos = vista.guia.sellos ?? [];
              const conts = vista.guia.contenedores ?? [];
              const texto = (s: { tipo: string; numero: string }) => (s.numero ? `${s.tipo} ${s.numero}` : `${s.tipo} (sin número)`);
              if (!conts.length) return sellos.map((s) => <Dato key={s.id} etiqueta="Sello" valor={texto(s)} />);
              const sueltos = sellos.filter((s) => s.contenedor === null || s.contenedor === undefined || s.contenedor >= conts.length);
              return (
                <>
                  {conts.map((c, i) => {
                    const suyos = sellos.filter((s) => s.contenedor === i);
                    return suyos.length ? <Dato key={`c${i}`} etiqueta={`Sellos del contenedor ${i + 1}${c.numero ? ` · ${c.numero}` : ''}`} valor={suyos.map(texto).join(' · ')} /> : null;
                  })}
                  {sueltos.length > 0 && <Dato etiqueta="Sellos sin contenedor asignado" valor={sueltos.map(texto).join(' · ')} />}
                </>
              );
            })()}
            {vista.firmas.map((f) => (
              <Dato key={f.momento} etiqueta={f.momento === 'SALIDA' ? 'Firma en origen' : f.momento === 'LLEGADA' ? 'Firma en destino' : f.momento === 'EQUIPO:SALIDA' ? 'Custodio a cargo, al salir' : 'Custodio a cargo, al llegar'} valor={`${f.nombre}${f.cargo ? ` (${f.cargo})` : ''} · ${horaEC(f.firmadaEn)}`} />
            ))}
          </section>
        )}

        {/* El que sigue: el custodio con dos viajes en el día pasa de uno al otro desde aquí. */}
        {terminado && misViajes && (() => {
          const sig = siguienteViaje(misViajes.viajes, viaje.id);
          return sig ? <TarjetaSiguienteViaje datos={misViajes} siguiente={sig} /> : null;
        })()}

        {sinLugarSalida && (
          <section className="cp-card">
            <h2>Lugar de salida</h2>
            <p className="cp-texto">Este viaje no tiene anotado de dónde salen.</p>
            <button type="button" className="cp-btn" disabled={ocupado} onClick={() => setLugarSalida('tarjeta')}><MapPin size={22} /> Elegir lugar de salida</button>
          </section>
        )}

        {/* 1. Salida */}
        {!terminado && vista.estado === 'LISTO_PARA_CUSTODIAR' && (
          <section className="cp-card">
            <h2>1. Salida</h2>
            {programadoPara && (
              <div className="cp-msg cp-msg--aviso" role="status">
                <strong>Viaje programado para el {fechaHoraEC(programadoPara)}.</strong>
                <div style={{ fontWeight: 600 }}>No suena ninguna alarma ni se envía la ubicación hasta que toques «Salimos», cuando el viaje empiece de verdad.</div>
              </div>
            )}
            {pedidasSalida.length > 0 && (
              <>
                <h3>Fotos de salida</h3>
                <div>{filasFotos('SALIDA', pedidasSalida)}</div>
              </>
            )}
            {pideFirmaSalida && (
              <BloqueFirma momento="SALIDA" titulo="Firma de entrega en origen" firma={firmaDe('SALIDA')} obligatoria={viaje.firmaObligatoria} error={errorFirmaSalida} onAbrir={() => { setErrorFirmaSalida(''); setHoja({ tipo: 'firma', momento: 'SALIDA' }); }} />
            )}
            {pideFirmaSalida && personaACargo && (
              <div id="firma-acargo-SALIDA" style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
                <h3>Firma del {viaje.aCargo === 'chofer' ? 'chofer' : 'custodio'} a cargo (opcional)</h3>
                {firmaACargoSalida ? (
                  <div className="cp-firma-ok"><CheckCircle2 size={22} /> Firmó {firmaACargoSalida.nombre} a las {horaEC(firmaACargoSalida.firmadaEn)}{firmaACargoSalida.pendiente ? ' · por subir' : ''}</div>
                ) : (
                  <p className="cp-texto">{personaACargo.nombre} va a cargo del viaje. Su firma sale en el documento que recibe el cliente.</p>
                )}
                <button type="button" className={`cp-btn${firmaACargoSalida ? ' cp-btn--suave' : ''}`} onClick={() => setHoja({ tipo: 'firma-acargo' })}>
                  <PenLine size={22} /> {firmaACargoSalida ? 'Firmar de nuevo' : 'Firmar'}
                </button>
              </div>
            )}
            {botonDatos}
            <PreparacionSalida s={seguimiento} />
            <button type="button" className="cp-btn cp-btn--ok" disabled={ocupado} onClick={() => salimos()}><Flag size={26} /> Salimos</button>
          </section>
        )}
        {!terminado && vista.estado === 'LISTO_PARA_CUSTODIAR' && tarjetaCarga}
        {!terminado && vista.estado === 'LISTO_PARA_CUSTODIAR' && tarjetaDestino}

        {/* 2. En ruta + 3. Llegada */}
        {!terminado && vista.estado === 'EN_CAMINO' && (
          <>
            <AvisoMarcacion
              s={seguimiento} ocupado={ocupado}
              onMarcar={() => { setMensaje(''); setHoja({ tipo: 'marcacion' }); }}
              onParada={() => { setMensaje(''); setHoja({ tipo: 'parada' }); }}
            />
            <section className="cp-card">
              <h2>En ruta</h2>
              <p className="cp-texto">Salimos a las {horaEC(vista.horaSalida)}</p>

              {vista.viaje.ruta && vista.puntos.length > 0 && (
                <div>
                  <h3 style={{ marginBottom: 4 }}>Ruta: {vista.viaje.ruta.nombre}</h3>
                  {vista.puntos.map((p) => (
                    <div key={p.id} className={`cp-punto${p.marcado ? ' cp-punto--marcado' : ''}`}>
                      <div className="cp-punto-num">{p.marcado ? '✓' : p.orden}</div>
                      <div className="cp-punto-info">
                        <strong>{p.nombre}</strong>
                        <small className={p.marcado ? 'cp-hecho' : undefined}>
                          {p.marcado ? `Marcado a las ${horaEC(p.marcado)}${p.pendiente ? ' · por subir' : ''}` : p.minutosDesdeAnterior ? `${p.minutosDesdeAnterior} min desde el anterior` : 'Sin marcar'}
                        </small>
                      </div>
                      {!p.marcado && (
                        <button type="button" className="cp-btn cp-btn--chico" disabled={ocupado} onClick={() => setHoja({ tipo: 'punto', punto: p })}>Marcar</button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {vista.puntosLibres.length > 0 && (
                <div>
                  <h3 style={{ marginBottom: 4 }}>Puntos no previstos</h3>
                  {vista.puntosLibres.map((p, i) => <div key={i} className="cp-resumen-fila"><b>{horaEC(p.ocurridoEn)}</b><span>{p.texto}</span></div>)}
                </div>
              )}

              <button type="button" className="cp-btn" disabled={ocupado} onClick={() => setHoja({ tipo: 'libre' })}><Plus size={22} /> Punto no previsto</button>
              <div className="cp-fila-botones">
                <button type="button" className="cp-btn cp-btn--peligro" disabled={ocupado} onClick={() => setHoja({ tipo: 'novedad' })}><AlertTriangle size={22} /> Incidente</button>
                <button type="button" className="cp-btn" disabled={ocupado} onClick={() => setHoja({ tipo: 'foto' })}><Camera size={22} /> Foto</button>
              </div>
              {botonDatos}

              {vista.novedades.length > 0 && (
                <div>
                  <h3 style={{ marginBottom: 4 }}>Incidentes enviados</h3>
                  {vista.novedades.map((n) => (
                    <div key={n.clientUuid} className="cp-resumen-fila"><b>{horaEC(n.ocurridoEn)}</b><span>{etiquetaNovedad(n.novedadTipo)}{n.texto ? ` — ${n.texto}` : ''}{n.pendiente ? ' · por subir' : ''}</span></div>
                  ))}
                </div>
              )}
              {fotosLibres.length > 0 && (
                <div>
                  <h3 style={{ marginBottom: 6 }}>Fotos del recorrido ({fotosLibres.length})</h3>
                  <div className="cp-tira">
                    {fotosLibres.map((f) => (f.url ? <img key={f.uuid} src={f.url} alt="Foto del recorrido" /> : <div key={f.uuid} className="cp-miniatura-vacia"><CheckCircle2 size={22} color="#15803d" /></div>))}
                  </div>
                </div>
              )}
            </section>

            {tarjetaCarga}
            {tarjetaDestino}

            <section className="cp-card">
              <h2>Llegada</h2>
              <p className="cp-texto">
                Al tocar «Llegamos» se pide: dónde llegaron
                {pedidasLlegada.length > 0 ? ', las fotos de llegada' : ''}
                {faltaCargaYHacienda.length > 0 ? `, ${viaje.tipo === 'PUERTO' ? 'el número del contenedor y sus datos' : 'la hacienda, sus sacos y sus datos'} (los anotas en «${viaje.tipo === 'PUERTO' ? 'Contenedores y sellos' : 'Haciendas y sellos'}»)` : ''}
                {faltanDatos.length > 0 ? ', los datos que faltan' : ''}
                {pideFirmaLlegada && personaACargo ? `, la firma del ${viaje.aCargo === 'chofer' ? 'chofer' : 'custodio'} a cargo` : ''}
                {pideFirmaLlegada ? ' y la firma del cliente' : ''}. Al final confirmas.
              </p>
              <button type="button" className="cp-btn cp-btn--ok" disabled={ocupado} onClick={() => { setMensaje(''); setHoja({ tipo: 'llegada' }); }}><Flag size={26} /> Llegamos</button>
            </section>
          </>
        )}
      </main>

      {hoja?.tipo === 'punto' && (
        <HojaPunto
          punto={hoja.punto} onClose={cerrar} onError={avisar}
          onGuardar={(foto) => seguro(() => acciones.onPunto({ puntoId: hoja.punto.id }, foto), `Punto «${hoja.punto.nombre}» marcado${foto ? ' con foto' : ''}.`)}
        />
      )}
      {hoja?.tipo === 'libre' && <HojaPuntoLibre onClose={cerrar} onGuardar={(texto) => seguro(() => acciones.onPunto({ texto }, null), 'Punto no previsto guardado.')} />}
      {hoja?.tipo === 'llegada' && <HojaLlegada vista={vista} acciones={acciones} onClose={cerrar} onError={avisar} alertas={alertas} />}
      {hoja?.tipo === 'novedad' && (
        <HojaNovedad onClose={cerrar} onError={avisar} onGuardar={(dato, foto) => seguro(() => acciones.onNovedad(dato, foto), `Incidente enviado${foto ? ' con foto' : ''}.`)} />
      )}
      {hoja?.tipo === 'foto' && (
        <HojaFotoLibre onClose={cerrar} onError={avisar} onGuardar={(foto, c) => seguro(() => acciones.onFotoLibre(foto, c), 'Foto del recorrido guardada.')} />
      )}
      {hoja?.tipo === 'marcacion' && (
        <HojaMarcacion onClose={cerrar} onError={avisar} onGuardar={(dato, foto) => seguro(() => acciones.onMarcacion(dato, foto), `Marcación enviada${foto ? ' con foto' : ''}. La oficina ya la ve.`)} />
      )}
      {hoja?.tipo === 'parada' && (
        <HojaParada motivos={seguimiento.paradaMotivos} onClose={cerrar} onError={avisar} onGuardar={(dato, foto) => seguro(() => acciones.onParada(dato, foto), 'Parada avisada a la oficina.')} />
      )}
      {hoja?.tipo === 'destino' && (
        <HojaDestino llegada={viaje.llegada} onClose={cerrar} onGuardar={(d) => seguro(() => acciones.onCarga([{ op: 'DESTINO', ciudad: d.ciudad, direccion: d.direccion }], null))} />
      )}
      {hoja?.tipo === 'observacion' && (
        <HojaObservacion onClose={cerrar} onGuardar={(texto) => seguro(() => acciones.onObservacion(texto), 'Observación enviada a la oficina.')} />
      )}
      {hoja?.tipo === 'carga' && hoja.carga.tipo === 'sello' && (
        <HojaSello vista={vista} id={hoja.carga.id} contenedorInicial={hoja.carga.contenedor} onClose={cerrar} onError={avisar} onGuardar={guardarCarga} />
      )}
      {hoja?.tipo === 'carga' && hoja.carga.tipo === 'contenedor' && (
        <HojaContenedor vista={vista} indice={hoja.carga.indice} onClose={cerrar} onGuardar={guardarConCampos} />
      )}
      {hoja?.tipo === 'carga' && hoja.carga.tipo === 'hacienda' && (
        <HojaHacienda vista={vista} indice={hoja.carga.indice} onClose={cerrar} onGuardar={guardarConCampos} />
      )}
      {hoja?.tipo === 'datos' && (
        <DatosGuia grupos={gruposDeDatos(vista.grupos)} onClose={cerrar} onGuardar={(cambios) => { cerrar(); if (cambios.length) void hacer(() => acciones.onDatos(cambios), 'Datos del viaje guardados.'); }} />
      )}
      {hoja?.tipo === 'firma' && (
        <FirmaPad
          titulo={hoja.momento === 'SALIDA' ? 'Firma de entrega en origen' : 'Firma de recepción en destino'}
          formulario="firma-salida"
          onClose={cerrar}
          onGuardar={(f) => { const m = hoja.momento; cerrar(); void hacer(() => acciones.onFirma(m, f), 'Firma guardada.'); }}
        />
      )}
      {hoja?.tipo === 'firma-acargo' && personaACargo && (
        <FirmaPad
          titulo={`Firma de ${personaACargo.nombre}`}
          formulario="firma-acargo-salida"
          nombreFijo={personaACargo.nombre}
          onClose={cerrar}
          onGuardar={(f) => { cerrar(); void hacer(() => acciones.onFirmaEquipo('SALIDA', f.png), 'Firma del custodio guardada.'); }}
        />
      )}
      {lugarSalida !== 'cerrado' && (
        <HojaLugarSalida
          direcciones={viaje.direccionesSalida ?? []}
          onClose={() => setLugarSalida('cerrado')}
          onGuardar={async (direccionId, direccion) => {
            const ok = await seguro(() => acciones.onCarga([{ op: 'SALIDA_LUGAR', direccionId, direccion }], null), 'Lugar de salida anotado.');
            setLugarSalida('cerrado');
            // Venía de tocar «Salimos»: con el lugar anotado, la salida sigue sola.
            if (ok && lugarSalida === 'alSalir') salimos();
            return ok;
          }}
          onSaltar={lugarSalida === 'alSalir' ? () => { setLugarSalida('cerrado'); salimos(); } : undefined}
        />
      )}
      {hoja?.tipo === 'faltan' && (
        <HojaFaltanFotos
          faltan={hoja.faltan}
          boton="Salimos igual"
          onClose={cerrar}
          onConfirmar={async (motivo) => {
            void seguimiento.activarAlarma();
            const texto = `Sin fotos (${hoja.faltan.join(', ')}). Motivo: ${motivo}`;
            cerrar();
            await hacer(() => acciones.onSalida(texto));
          }}
        />
      )}
      {verProcedimientos && <Procedimientos onClose={() => setVerProcedimientos(false)} />}
      {verMisViajes && misViajes && (
        <HojaMisViajes datos={{ ...misViajes, onCambiar: (id) => { misViajes.onCambiar(id); } }} onClose={() => setVerMisViajes(false)} />
      )}
      {confirmaTemprano && (
        <Hoja titulo="¿Ya salieron?" onClose={() => setConfirmaTemprano(false)}>
          <div className="cp-msg cp-msg--aviso" role="status">
            Este viaje está programado para el {fechaHoraEC(viaje.fechaHoraSalida)}. Faltan más de {MINUTOS_SALIDA_TEMPRANA} minutos.
          </div>
          <p className="cp-texto">Si tocas «Sí, salimos ahora», la oficina verá que el viaje ya está en camino y empezarán las marcaciones.</p>
          <button type="button" className="cp-btn cp-btn--ok" onClick={() => { setConfirmaTemprano(false); salimos(true); }}><Flag size={24} /> Sí, salimos ahora</button>
          <button type="button" className="cp-btn cp-btn--suave" onClick={() => setConfirmaTemprano(false)}>Todavía no</button>
        </Hoja>
      )}
      {hoja?.tipo === 'menu' && (
        <Hoja titulo="Menú" onClose={cerrar}>
          <p className="cp-texto">Sesión de <strong>{nombreUsuario}</strong></p>
          {senal.pendientes > 0 && (
            <div className="cp-msg cp-msg--aviso">Hay {senal.pendientes} por subir. Si sales ahora, se enviarán cuando vuelvas a entrar con señal.</div>
          )}
          <button type="button" className="cp-btn cp-btn--peligro" onClick={() => { cerrar(); onSalir(); }}>Salir</button>
          <button type="button" className="cp-btn cp-btn--suave" onClick={cerrar}>Cancelar</button>
        </Hoja>
      )}
    </ProveedorCompartir>
  );
}

import { useRef, useState } from 'react';
import { Building2, Check, CheckCheck, Loader2, Plus, QrCode, ScanLine, ShieldCheck } from 'lucide-react';
import {
  CATEGORIA_NOVEDAD_LABEL, ESTADO_ITEM_LABEL, type AmbitoItemEntrega, type CategoriaNovedad, type ConsignaGuardia, type EstadoItemEntrega,
  type ItemChecklist, type ItemRelevo, type PuntoRondaGuardia,
} from '../../types/guardia';
import { codigoDePuntoGuardia } from '../../utils/qrGuardia';
import { Campo, Hoja } from './Hoja';
import TextoDictado from './TextoDictado';
import FotoOpcional from './FotoOpcional';
import EscanerQr from './EscanerQr';
import './relevo.css';

/** Lo que devuelve cada formulario a la página; la página arma el registro y lo pone en la cola. */
type Guardar<T> = (datos: T) => Promise<void>;

function BotonGuardar({ texto, guardando, onClick, testId }: { texto: string; guardando: boolean; onClick: () => void; testId: string }) {
  return (
    <button type="button" className="gd-btn gd-btn--primario" data-testid={testId} onClick={onClick} disabled={guardando}>
      {guardando ? <Loader2 size={24} className="gd-gira" /> : <Check size={26} />}
      {guardando ? 'Guardando…' : texto}
    </button>
  );
}

/** Corre `fn` mostrando «Guardando…»; si falla el guardado local, muestra un mensaje corto. */
function useGuardar(onCerrar: () => void) {
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  async function correr(fn: () => Promise<void>) {
    setGuardando(true);
    try {
      await fn();
      onCerrar();
    } catch {
      setError('No se pudo guardar en el celular. Inténtalo otra vez.');
    } finally {
      setGuardando(false);
    }
  }
  return { guardando, error, setError, correr };
}

// ───────────────────────────── Novedad ─────────────────────────────

const CATEGORIAS = Object.keys(CATEGORIA_NOVEDAD_LABEL) as CategoriaNovedad[];

export function HojaNovedad({ onCerrar, onGuardar }: {
  onCerrar: () => void;
  onGuardar: Guardar<{ categoria: CategoriaNovedad; texto: string; foto: Blob | null }>;
}) {
  const [categoria, setCategoria] = useState<CategoriaNovedad | null>(null);
  const [texto, setTexto] = useState('');
  const [foto, setFoto] = useState<Blob | null>(null);
  const g = useGuardar(onCerrar);

  function guardar() {
    if (!categoria) { g.setError('Elige de qué se trata la novedad.'); return; }
    if (categoria !== 'SIN_NOVEDAD' && !texto.trim()) { g.setError('Escribe o dicta qué pasó.'); return; }
    g.setError('');
    void g.correr(() => onGuardar({ categoria, texto: texto.trim(), foto }));
  }

  return (
    <Hoja titulo="Nueva novedad" onCerrar={onCerrar} error={g.error} pie={<BotonGuardar texto="Guardar novedad" guardando={g.guardando} onClick={guardar} testId="novedad-guardar" />}>
      <div className="gd-chips" role="radiogroup" aria-label="Categoría">
        {CATEGORIAS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={categoria === c} data-testid={`novedad-cat-${c}`}
            className={`gd-chip${categoria === c ? ' gd-chip--on' : ''}`} onClick={() => setCategoria(c)}>
            {CATEGORIA_NOVEDAD_LABEL[c]}
          </button>
        ))}
      </div>
      <Campo id="novedad-texto" etiqueta="Qué pasó" opcional={categoria === 'SIN_NOVEDAD'}>
        <TextoDictado id="novedad-texto" testId="novedad-texto" value={texto} onChange={setTexto} placeholder="Escribe o toca el micrófono" />
      </Campo>
      <FotoOpcional foto={foto} onFoto={setFoto} onError={g.setError} />
    </Hoja>
  );
}

// ───────────────────────────── Ronda ─────────────────────────────

export function HojaRonda({ puntos, onCerrar, onGuardar }: {
  puntos: PuntoRondaGuardia[];
  onCerrar: () => void;
  onGuardar: Guardar<{ codigoPunto: string; texto: string; foto: Blob | null }>;
}) {
  const [escaneando, setEscaneando] = useState(false);
  const [avisoCamara, setAvisoCamara] = useState('');
  const [codigo, setCodigo] = useState('');
  const [leido, setLeido] = useState(false);
  const [texto, setTexto] = useState('');
  const [foto, setFoto] = useState<Blob | null>(null);
  const g = useGuardar(onCerrar);

  function guardar() {
    const c = codigoDePuntoGuardia(codigo);
    if (!c) { g.setError('Escanea el QR del punto o escribe el código impreso debajo.'); return; }
    g.setError('');
    void g.correr(() => onGuardar({ codigoPunto: c, texto: texto.trim(), foto }));
  }

  return (
    <Hoja titulo="Ronda" onCerrar={onCerrar} error={g.error} pie={<BotonGuardar texto="Marcar punto" guardando={g.guardando} onClick={guardar} testId="ronda-guardar" />}>
      {puntos.length > 0 && (
        <ul className="gd-puntos" aria-label="Puntos de ronda">
          {puntos.map((p) => (
            <li key={p.id}>
              <span>{p.nombre}</span>
              <span className={p.ultimaHora ? 'gd-hora' : 'gd-hora gd-hora--nada'}>{p.ultimaHora ?? 'Sin marcar'}</span>
            </li>
          ))}
        </ul>
      )}
      {escaneando ? (
        <>
          <EscanerQr
            onCodigo={(c) => { setCodigo(c); setLeido(true); setEscaneando(false); }}
            onNoDisponible={(m) => { setAvisoCamara(m); setEscaneando(false); }}
          />
          <button type="button" className="gd-btn gd-btn--suave" onClick={() => setEscaneando(false)}>Cerrar cámara</button>
        </>
      ) : (
        <button type="button" className="gd-btn gd-btn--oscuro" data-testid="ronda-escanear" onClick={() => { setAvisoCamara(''); setLeido(false); setEscaneando(true); }}>
          <ScanLine size={26} /> Escanear QR
        </button>
      )}
      {avisoCamara && <div className="gd-msg gd-msg--aviso" role="status">{avisoCamara}</div>}
      {leido && codigo && <div className="gd-msg gd-msg--ok" role="status"><QrCode size={20} /> Leído: {codigo}</div>}
      <Campo id="ronda-codigo" etiqueta="O escribe el código">
        <input
          id="ronda-codigo"
          className="gd-input gd-input--codigo"
          data-testid="ronda-codigo-manual"
          value={codigo}
          onChange={(e) => { setCodigo(e.target.value.toUpperCase()); setLeido(false); }}
          placeholder="Código debajo del QR"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={70}
        />
      </Campo>
      <Campo id="ronda-texto" etiqueta="Observación" opcional>
        <TextoDictado id="ronda-texto" value={texto} onChange={setTexto} filas={2} />
      </Campo>
      <FotoOpcional foto={foto} onFoto={setFoto} onError={g.setError} />
    </Hoja>
  );
}

// ───────────────────────────── Visita y vehículo ─────────────────────────────

export function HojaVisita({ onCerrar, onGuardar }: {
  onCerrar: () => void;
  onGuardar: Guardar<{ nombre: string; documento: string; destino: string; autorizadoPor: string }>;
}) {
  const [f, setF] = useState({ nombre: '', documento: '', destino: '', autorizadoPor: '' });
  const g = useGuardar(onCerrar);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  function guardar() {
    if (!f.nombre.trim()) { g.setError('Escribe el nombre de la visita.'); return; }
    g.setError('');
    void g.correr(() => onGuardar({ nombre: f.nombre.trim(), documento: f.documento.trim(), destino: f.destino.trim(), autorizadoPor: f.autorizadoPor.trim() }));
  }
  return (
    <Hoja titulo="Entró visita" onCerrar={onCerrar} error={g.error} pie={<BotonGuardar texto="Registrar entrada" guardando={g.guardando} onClick={guardar} testId="visita-guardar" />}>
      <Campo id="v-nombre" etiqueta="Nombre"><input id="v-nombre" className="gd-input" data-testid="visita-nombre" value={f.nombre} onChange={set('nombre')} maxLength={120} autoComplete="off" /></Campo>
      <Campo id="v-doc" etiqueta="Cédula o documento" opcional><input id="v-doc" className="gd-input" value={f.documento} onChange={set('documento')} maxLength={30} autoComplete="off" /></Campo>
      <Campo id="v-destino" etiqueta="A quién visita" opcional><input id="v-destino" className="gd-input" value={f.destino} onChange={set('destino')} maxLength={120} autoComplete="off" /></Campo>
      <Campo id="v-autorizo" etiqueta="Quién autorizó" opcional><input id="v-autorizo" className="gd-input" value={f.autorizadoPor} onChange={set('autorizadoPor')} maxLength={120} autoComplete="off" /></Campo>
    </Hoja>
  );
}

export function HojaVehiculo({ onCerrar, onGuardar }: {
  onCerrar: () => void;
  onGuardar: Guardar<{ placa: string; conductor: string; motivo: string }>;
}) {
  const [f, setF] = useState({ placa: '', conductor: '', motivo: '' });
  const g = useGuardar(onCerrar);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  function guardar() {
    const placa = f.placa.toUpperCase().replace(/\s+/g, '');
    if (!placa) { g.setError('Escribe la placa.'); return; }
    g.setError('');
    void g.correr(() => onGuardar({ placa, conductor: f.conductor.trim(), motivo: f.motivo.trim() }));
  }
  return (
    <Hoja titulo="Entró vehículo" onCerrar={onCerrar} error={g.error} pie={<BotonGuardar texto="Registrar entrada" guardando={g.guardando} onClick={guardar} testId="vehiculo-guardar" />}>
      <Campo id="vh-placa" etiqueta="Placa"><input id="vh-placa" className="gd-input gd-input--codigo" data-testid="vehiculo-placa" value={f.placa} onChange={(e) => setF((x) => ({ ...x, placa: e.target.value.toUpperCase() }))} maxLength={12} autoCapitalize="characters" autoComplete="off" /></Campo>
      <Campo id="vh-conductor" etiqueta="Conductor" opcional><input id="vh-conductor" className="gd-input" value={f.conductor} onChange={set('conductor')} maxLength={120} autoComplete="off" /></Campo>
      <Campo id="vh-motivo" etiqueta="Motivo" opcional><input id="vh-motivo" className="gd-input" value={f.motivo} onChange={set('motivo')} maxLength={160} autoComplete="off" /></Campo>
    </Hoja>
  );
}

// ───────────────────────────── Lista de relevo (entrega y recepción) ─────────────────────────────

interface Marca { estado: EstadoItemEntrega | null; nota: string }

/** Un ítem a marcar: lo que debe haber y, si se sabe, de quién es. */
interface ItemAMarcar { item: string; cantidad: number | null; ambito: AmbitoItemEntrega | null; agregado?: boolean }
interface Entrada { it: ItemAMarcar; m: Marca }

const BOTONES: EstadoItemEntrega[] = ['OK', 'FALTA', 'DANADO'];
const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Estado de la lista + validación («marca todos») + armado de lo que se manda. */
function useListaRelevo(inicial: Entrada[]) {
  const [entradas, setEntradas] = useState<Entrada[]>(inicial);
  const [faltan, setFaltan] = useState<Set<number>>(new Set());
  const ref = useRef<HTMLLIElement | null>(null);
  const poner = (i: number, m: Marca) => {
    setEntradas((x) => x.map((y, j) => (j === i ? { ...y, m } : y)));
    setFaltan((f) => { if (!f.has(i)) return f; const n = new Set(f); n.delete(i); return n; });
  };
  const todos = (estado: EstadoItemEntrega) => { setEntradas((x) => x.map((y) => ({ ...y, m: { estado, nota: '' } }))); setFaltan(new Set()); };
  /** Agrega un ítem que falta en la lista. Devuelve un mensaje si no se pudo. */
  const agregar = (it: ItemAMarcar): string | null => {
    if (entradas.some((e) => sinTildes(e.it.item) === sinTildes(it.item))) return 'Ese ítem ya está en la lista.';
    setEntradas((x) => [...x, { it: { ...it, agregado: true }, m: { estado: null, nota: '' } }]);
    return null;
  };
  const sinMarcar = entradas.map((e, i) => (e.m.estado ? -1 : i)).filter((i) => i >= 0);
  const marcarFaltan = () => {
    setFaltan(new Set(sinMarcar));
    window.setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  };
  const checklist = (): ItemChecklist[] => entradas.map(({ it, m }) => {
    const estado = m.estado ?? 'OK';
    return {
      item: it.item, estado, ...(estado !== 'OK' && m.nota.trim() ? { nota: m.nota.trim() } : {}),
      ...(it.cantidad != null ? { cantidad: it.cantidad } : {}), ...(it.ambito ? { ambito: it.ambito } : {}), ...(it.agregado ? { agregado: true } : {}),
    };
  });
  return { entradas, faltan, ref, poner, todos, agregar, sinMarcar, marcarFaltan, checklist };
}
type Lista = ReturnType<typeof useListaRelevo>;

/** «Agregar ítem que falta»: nombre y cantidad en una fila, de quién es y botones. */
function AgregarItem({ onAgregar }: { onAgregar: (it: ItemAMarcar) => string | null }) {
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [ambito, setAmbito] = useState<AmbitoItemEntrega>('GEMESEG');
  const [error, setError] = useState('');
  if (!abierto) {
    return (
      <button type="button" className="gd-rl-agregar" data-testid="item-agregar" onClick={() => setAbierto(true)}>
        <Plus size={20} aria-hidden="true" /> Agregar ítem que falta
      </button>
    );
  }
  function agregar() {
    const n = nombre.replace(/\s+/g, ' ').trim();
    if (!n) { setError('Escribe cómo se llama el ítem.'); return; }
    const err = onAgregar({ item: n.slice(0, 80), cantidad: cantidad.trim() ? Math.min(9999, Number(cantidad)) : null, ambito, agregado: true });
    if (err) { setError(err); return; }
    setNombre(''); setCantidad(''); setError(''); setAbierto(false);
  }
  return (
    <div className="gd-rl-form" data-testid="item-agregar-form">
      <div className="gd-rl-form-fila">
        <input className="gd-input gd-rl-input" data-testid="item-agregar-nombre" value={nombre} maxLength={80} autoComplete="off" placeholder="Nombre, ej.: Extintor" aria-label="Nombre del ítem"
          onChange={(e) => { setNombre(e.target.value); setError(''); }} />
        <input className="gd-input gd-rl-input gd-rl-cant" data-testid="item-agregar-cantidad" value={cantidad} inputMode="numeric" autoComplete="off" placeholder="Cant." aria-label="Cantidad del ítem (opcional)"
          onChange={(e) => setCantidad(e.target.value.replace(/\D/g, '').slice(0, 4))} />
      </div>
      <div className="gd-rl-quien">
        <span className="gd-rl-quien-t" id="gd-rl-quien-t">De quién es</span>
        <div className="gd-rl-seg" role="radiogroup" aria-labelledby="gd-rl-quien-t">
          <button type="button" role="radio" aria-checked={ambito === 'GEMESEG'} data-testid="item-agregar-gemeseg" className={`gd-rl-seg-b gd-rl-seg-b--marino${ambito === 'GEMESEG' ? ' is-on' : ''}`} onClick={() => setAmbito('GEMESEG')}>Gemeseg</button>
          <button type="button" role="radio" aria-checked={ambito === 'CLIENTE'} data-testid="item-agregar-cliente" className={`gd-rl-seg-b gd-rl-seg-b--teal${ambito === 'CLIENTE' ? ' is-on' : ''}`} onClick={() => setAmbito('CLIENTE')}>Entidad</button>
        </div>
      </div>
      {error && <p className="gd-campo-error" role="alert">{error}</p>}
      <div className="gd-rl-form-btns">
        <button type="button" className="gd-rl-btn" onClick={() => { setAbierto(false); setError(''); }}>Cancelar</button>
        <button type="button" className="gd-rl-btn gd-rl-btn--pri" data-testid="item-agregar-ok" onClick={agregar}>Agregar</button>
      </div>
    </div>
  );
}

/**
 * Lista de chequeo del relevo: dos bloques bien distintos (lo que da Gemeseg y lo de la entidad), cada uno con su cabecera;
 * el que no tenga ítems no se muestra. Los ítems sin ámbito cuentan como Gemeseg. Cada ítem es una fila compacta con un
 * control segmentado; la nota aparece SOLO en Falta o Dañado. `textoOk` cambia «En orden» por «Recibido» al recibir.
 */
function ListaRelevo({ lista, textoOk }: { lista: Lista; textoOk: string }) {
  const { entradas, faltan } = lista;
  const idx = (cliente: boolean) => entradas.map((_, i) => i).filter((i) => (entradas[i].it.ambito === 'CLIENTE') === cliente);
  const grupos = [
    { clave: 'gemeseg', titulo: 'Lo que da Gemeseg', Icono: ShieldCheck, idx: idx(false) },
    { clave: 'cliente', titulo: 'De la entidad o cliente', Icono: Building2, idx: idx(true) },
  ].filter((g) => g.idx.length > 0);
  const primeroSinMarcar = [...faltan].sort((x, y) => x - y)[0];
  return (
    <div className="gd-rl">
      {grupos.map((g) => (
        <section key={g.clave} className={`gd-rl-bloque gd-rl-bloque--${g.clave}`} aria-label={g.titulo}>
          <header className="gd-rl-cab">
            <g.Icono size={20} aria-hidden="true" />
            <h3 className="gd-rl-titulo">{g.titulo}</h3>
            <span className="gd-rl-cuenta">{g.idx.length === 1 ? '1 ítem' : `${g.idx.length} ítems`}</span>
          </header>
          <ul className="gd-rl-lista">
            {g.idx.map((i) => {
              const { it, m } = entradas[i];
              return (
                <li key={`${it.item}-${i}`} ref={i === primeroSinMarcar ? lista.ref : undefined} className={`gd-rl-fila${faltan.has(i) ? ' gd-rl-fila--sin' : ''}`} data-testid={`item-${i}`}>
                  <div className="gd-rl-info">
                    <strong className="gd-rl-nombre">{it.item}</strong>
                    {it.cantidad != null && <span className="gd-rl-debe">debe haber {it.cantidad}</span>}
                    {it.agregado && <span className="gd-rl-conf">Por confirmar</span>}
                  </div>
                  <div className="gd-rl-seg" role="radiogroup" aria-label={it.item}>
                    {BOTONES.map((e) => (
                      <button key={e} type="button" role="radio" aria-checked={m.estado === e} data-testid={`item-${i}-${e}`}
                        className={`gd-rl-seg-b gd-rl-seg-b--${e.toLowerCase()}${m.estado === e ? ' is-on' : ''}`}
                        onClick={() => lista.poner(i, { estado: e, nota: e === 'OK' ? '' : m.nota })}>
                        {e === 'OK' ? textoOk : ESTADO_ITEM_LABEL[e]}
                      </button>
                    ))}
                  </div>
                  {m.estado && m.estado !== 'OK' && (
                    <input className="gd-input gd-rl-input gd-rl-nota" data-testid={`item-${i}-nota`} value={m.nota} maxLength={120} autoComplete="off"
                      placeholder={m.estado === 'FALTA' ? 'Nota (opcional): qué falta o cuánto' : 'Nota (opcional): qué le pasa'}
                      aria-label={`Nota de ${it.item}`} onChange={(e) => lista.poner(i, { estado: m.estado, nota: e.target.value })} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <AgregarItem onAgregar={lista.agregar} />
    </div>
  );
}

// ───────────────────────────── Recibir turno con observación ─────────────────────────────

export function HojaObservacionRecepcion({ deNombre, checklist, onCerrar, onGuardar }: {
  deNombre: string;
  /** Lo que marcó quien entregó (si la entrega fue con lista). Sin lista: una observación de texto. */
  checklist: ItemChecklist[] | null;
  onCerrar: () => void;
  onGuardar: Guardar<{ texto: string; checklist: ItemChecklist[] | null }>;
}) {
  const [texto, setTexto] = useState('');
  const g = useGuardar(onCerrar);
  const lista = useListaRelevo((checklist ?? []).map((c) => ({
    it: { item: c.item, cantidad: c.cantidad ?? null, ambito: c.ambito ?? null, agregado: c.agregado },
    m: { estado: c.estado, nota: c.nota ?? '' },
  })));

  function guardar() {
    if (!checklist) {
      if (!texto.trim()) { g.setError('Escribe o dicta la observación.'); return; }
      g.setError('');
      void g.correr(() => onGuardar({ texto: texto.trim(), checklist: null }));
      return;
    }
    if (lista.sinMarcar.length > 0) {
      lista.marcarFaltan();
      g.setError(lista.sinMarcar.length === 1 ? 'Falta marcar 1 ítem.' : `Faltan por marcar ${lista.sinMarcar.length} ítems.`);
      return;
    }
    g.setError('');
    void g.correr(() => onGuardar({ texto: texto.trim(), checklist: lista.checklist() }));
  }

  return (
    <Hoja titulo={`Recibir turno de ${deNombre}`} onCerrar={onCerrar} error={g.error} pie={<BotonGuardar texto="Recibir turno" guardando={g.guardando} onClick={guardar} testId="recibir-obs-guardar" />}>
      {checklist ? (
        <>
          <p className="gd-rl-linea">Así lo dejó {deNombre}. Cambia lo que no encuentres.</p>
          <ListaRelevo lista={lista} textoOk="Recibido" />
          <Campo id="recibir-obs" etiqueta="Algo más" opcional>
            <TextoDictado id="recibir-obs" testId="recibir-obs-texto" value={texto} onChange={setTexto} placeholder="Ej.: llegó sin el cargador" filas={3} />
          </Campo>
        </>
      ) : (
        <Campo id="recibir-obs" etiqueta="Qué falta o qué está mal">
          <TextoDictado id="recibir-obs" testId="recibir-obs-texto" value={texto} onChange={setTexto} placeholder="Ej.: falta la linterna" />
        </Campo>
      )}
    </Hoja>
  );
}

// ───────────────────────────── Entregar turno ─────────────────────────────

export function HojaEntregar({ resumen, items, saliente, entrante, onCerrar, onGuardar }: {
  resumen: { novedades: number; rondas: number; pendientes: number };
  /** Lista de relevo del puesto. Vacía = la entrega es de texto libre, como antes. */
  items: ItemRelevo[];
  saliente: string;
  entrante: string | null;
  onCerrar: () => void;
  onGuardar: Guardar<{ texto: string; checklist: ItemChecklist[] | null }>;
}) {
  const [texto, setTexto] = useState('');
  const g = useGuardar(onCerrar);
  const conLista = items.length > 0;
  const lista = useListaRelevo(items.map((i) => ({
    it: { item: i.item, cantidad: i.cantidad, ambito: i.ambito, agregado: i.porConfirmar },
    m: { estado: null, nota: '' },
  })));

  function guardar() {
    if (!conLista) {
      if (!texto.trim()) { g.setError('Escribe o dicta lo que entregas.'); return; }
      g.setError('');
      void g.correr(() => onGuardar({ texto: texto.trim(), checklist: null }));
      return;
    }
    if (lista.sinMarcar.length > 0) {
      lista.marcarFaltan();
      g.setError(lista.sinMarcar.length === 1 ? 'Falta marcar 1 ítem.' : `Faltan por marcar ${lista.sinMarcar.length} ítems.`);
      return;
    }
    g.setError('');
    void g.correr(() => onGuardar({ texto: texto.trim(), checklist: lista.checklist() }));
  }

  return (
    <Hoja titulo="Entregar turno y salir" onCerrar={onCerrar} error={g.error} pie={<BotonGuardar texto="Entregar y marcar salida" guardando={g.guardando} onClick={guardar} testId="entregar-confirmar" />}>
      {conLista && (
        <p className="gd-rl-quien-hoja" data-testid="relevo-quien">
          <strong>{saliente}</strong> <span aria-label="entrega a" className="gd-rl-flecha">→</span> <strong>{entrante ?? 'quien llegue'}</strong>
        </p>
      )}
      <p className="gd-rl-cifras">
        <span><strong>{resumen.novedades}</strong> novedades</span>
        <span><strong>{resumen.rondas}</strong> rondas</span>
        <span className={resumen.pendientes ? 'gd-rl-cifras--aviso' : ''}><strong>{resumen.pendientes}</strong> sin enviar</span>
      </p>
      {conLista ? (
        <>
          <button type="button" className="gd-rl-todo" data-testid="entregar-todo-ok" onClick={() => lista.todos('OK')}>
            <CheckCheck size={20} aria-hidden="true" /> Marcar todo en orden
          </button>
          <ListaRelevo lista={lista} textoOk="En orden" />
          <Campo id="entregar-texto" etiqueta="Algo más" opcional>
            <TextoDictado id="entregar-texto" testId="entregar-texto" value={texto} onChange={setTexto} placeholder="Novedades abiertas, pendientes…" filas={3} />
          </Campo>
        </>
      ) : (
        <Campo id="entregar-texto" etiqueta="Qué entregas">
          <TextoDictado id="entregar-texto" testId="entregar-texto" value={texto} onChange={setTexto} placeholder="Llaves, radio, novedades abiertas…" filas={5} />
        </Campo>
      )}
      <p className="gd-rl-linea">Se registra tu salida con tu ubicación.</p>
    </Hoja>
  );
}

// ───────────────────────────── Consignas ─────────────────────────────

export function HojaConsignas({ consignas, onCerrar }: { consignas: ConsignaGuardia[]; onCerrar: () => void }) {
  return (
    <Hoja titulo="Consignas del puesto" onCerrar={onCerrar}>
      {consignas.length === 0 && <p className="gd-vacio">Este puesto no tiene consignas.</p>}
      {consignas.map((c) => (
        <article key={c.id} className="gd-consigna">
          <h3>{c.titulo}{c.tipo === 'EVENTUAL' && <span className="gd-etiqueta-tipo">Eventual</span>}</h3>
          <p>{c.texto}</p>
        </article>
      ))}
    </Hoja>
  );
}

import { useState, type ReactNode } from 'react';
import FormModal from '../common/FormModal';
import { registrarLlamada } from '../../services/central.service';
import { mensajeDeError } from '../custodias/ClienteSelect';
import type { Contacto, DetalleEvento, ItemCatalogo } from '../../types/central';

const OTRO = '__otro__';
const activos = (catalogos: ItemCatalogo[] | null, tipo: ItemCatalogo['tipo']) => (catalogos ?? []).filter((c) => c.tipo === tipo && c.activo);

/** `catalogos` en null: no han llegado; que falten por la red no es lo mismo que no haberlos creado. */
interface Carga { fallaCatalogos?: boolean; onReintentar?: () => void }

function EstadoCarga({ fallaCatalogos, onReintentar }: Carga) {
  if (!fallaCatalogos) return <small className="central-nota" role="status">Cargando las opciones…</small>;
  return (
    <p className="central-aviso central-reintento" role="alert">
      No se pudieron cargar las opciones. Revisa la conexión.
      {onReintentar && <button type="button" className="btn-secondary" onClick={onReintentar}>Reintentar</button>}
    </p>
  );
}

export function LlamadaModal({
  eventoId, contactos, contactoInicial, catalogos, onClose, onHecho, fallaCatalogos, onReintentar,
}: Carga & {
  eventoId: number;
  contactos: Contacto[];
  contactoInicial: number | null;
  catalogos: ItemCatalogo[] | null;
  onClose: () => void;
  onHecho: (d: DetalleEvento) => void;
}) {
  const inicial = contactoInicial !== null ? String(contactoInicial) : contactos.length ? '0' : OTRO;
  const [elegido, setElegido] = useState(inicial);
  const [otro, setOtro] = useState('');
  const [telefono, setTelefono] = useState(contactos[Number(inicial)]?.telefono ?? '');
  const [resultado, setResultado] = useState('');
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const resultados = activos(catalogos, 'RESULTADO_LLAMADA');
  const contacto = elegido === OTRO ? otro.trim() : contactos[Number(elegido)]?.nombre ?? '';

  const faltan = [
    ...(!contacto ? [{ id: elegido === OTRO ? 'ce-otro' : 'ce-contacto', etiqueta: 'A quién llamaste' }] : []),
    ...(!resultado ? [{ id: 'ce-resultado', etiqueta: 'Resultado' }] : []),
  ];

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      onHecho(await registrarLlamada(eventoId, {
        contacto, telefono: telefono.trim() || undefined, resultadoId: Number(resultado), nota: nota.trim() || undefined,
      }));
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo anotar la llamada. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title="Registrar llamada" onClose={onClose} onSubmit={guardar} submitLabel="Registrar" saving={guardando} error={error} faltan={faltan} alineado>
      <div className="form-group">
        <label htmlFor="ce-contacto">A quién llamaste *</label>
        <select id="ce-contacto" value={elegido} onChange={(e) => {
          setElegido(e.target.value);
          setTelefono(e.target.value === OTRO ? '' : contactos[Number(e.target.value)]?.telefono ?? '');
        }}>
          {contactos.map((c, i) => <option key={i} value={i}>{i + 1}. {c.nombre}{c.relacion ? ` (${c.relacion})` : ''}</option>)}
          <option value={OTRO}>Otra persona o entidad</option>
        </select>
      </div>
      <div className="form-row central-fila-alineada">
        {elegido === OTRO && (
          <div className="form-group">
            <label htmlFor="ce-otro">Nombre *</label>
            <input id="ce-otro" value={otro} onChange={(e) => setOtro(e.target.value)} placeholder="Ej: Policía del sector" maxLength={100} />
          </div>
        )}
        <div className="form-group">
          <label htmlFor="ce-telefono">Teléfono</label>
          <input id="ce-telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="Ej: 0991234567" maxLength={30} />
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="ce-resultado">Resultado *</label>
        <select id="ce-resultado" value={resultado} onChange={(e) => setResultado(e.target.value)}>
          <option value="">Elige el resultado</option>
          {resultados.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </select>
        {!catalogos && <EstadoCarga fallaCatalogos={fallaCatalogos} onReintentar={onReintentar} />}
        {catalogos && resultados.length === 0 && <small className="central-nota">No hay resultados de llamada. Créalos en Central → Configuración → Listas.</small>}
      </div>
      <div className="form-group">
        <label htmlFor="ce-nota">Nota</label>
        <input id="ce-nota" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Ej: pide que llamen de nuevo en 10 minutos" maxLength={500} />
      </div>
    </FormModal>
  );
}

function CamposCierre({ catalogos, resolucion, categoria, onResolucion, onCategoria, fallaCatalogos, onReintentar }: Carga & {
  catalogos: ItemCatalogo[] | null; resolucion: string; categoria: string; onResolucion: (v: string) => void; onCategoria: (v: string) => void;
}) {
  const resoluciones = activos(catalogos, 'RESOLUCION');
  const categorias = activos(catalogos, 'CATEGORIA');
  return (
    <>
      <div className="form-group">
        <label htmlFor="ce-resolucion">Resolución *</label>
        <select id="ce-resolucion" value={resolucion} onChange={(e) => onResolucion(e.target.value)}>
          <option value="">Elige la resolución</option>
          {resoluciones.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </select>
      </div>
      <div className="form-group">
        <label htmlFor="ce-categoria">Categorización *</label>
        <select id="ce-categoria" value={categoria} onChange={(e) => onCategoria(e.target.value)}>
          <option value="">Elige la categorización</option>
          {categorias.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </select>
      </div>
      {!catalogos && <EstadoCarga fallaCatalogos={fallaCatalogos} onReintentar={onReintentar} />}
      {catalogos && (resoluciones.length === 0 || categorias.length === 0) && (
        <small className="central-nota">Faltan opciones: créalas en Central → Configuración → Listas.</small>
      )}
    </>
  );
}

/** Corrige un evento ya cerrado; arranca con lo que tiene hoy. */
export function RecategorizarModal({ resolucionActual, categoriaActual, catalogos, onClose, onConfirmar, fallaCatalogos, onReintentar }: Carga & {
  resolucionActual: string | null;
  categoriaActual: string | null;
  catalogos: ItemCatalogo[] | null;
  onClose: () => void;
  onConfirmar: (d: { resolucionId: number; categoriaId: number; motivo: string }) => Promise<void>;
}) {
  const idDe = (tipo: ItemCatalogo['tipo'], nombre: string | null) => String(activos(catalogos, tipo).find((c) => c.nombre === nombre)?.id ?? '');
  // Mientras no se elija otra, vale la que tiene hoy (aunque las opciones lleguen después).
  const [resolucionElegida, setResolucion] = useState<string | null>(null);
  const [categoriaElegida, setCategoria] = useState<string | null>(null);
  const resolucion = resolucionElegida ?? idDe('RESOLUCION', resolucionActual);
  const categoria = categoriaElegida ?? idDe('CATEGORIA', categoriaActual);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const faltan = [
    ...(!resolucion ? [{ id: 'ce-resolucion', etiqueta: 'Resolución' }] : []),
    ...(!categoria ? [{ id: 'ce-categoria', etiqueta: 'Categorización' }] : []),
    ...(!motivo.trim() ? [{ id: 'ce-motivo', etiqueta: 'Motivo del cambio' }] : []),
  ];

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await onConfirmar({ resolucionId: Number(resolucion), categoriaId: Number(categoria), motivo: motivo.trim() });
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar el cambio. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title="Recategorizar evento" descripcion="El evento sigue cerrado. Lo que decía antes queda en el historial." onClose={onClose}
      onSubmit={guardar} submitLabel="Guardar cambio" saving={guardando} error={error} faltan={faltan}>
      <CamposCierre catalogos={catalogos} resolucion={resolucion} categoria={categoria} onResolucion={setResolucion} onCategoria={setCategoria}
        fallaCatalogos={fallaCatalogos} onReintentar={onReintentar} />
      <div className="form-group">
        <label htmlFor="ce-motivo">Motivo del cambio *</label>
        <input id="ce-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: el cliente confirmó que fue una prueba" maxLength={300} />
      </div>
    </FormModal>
  );
}

export function ComentarioModal({ onClose, onConfirmar }: { onClose: () => void; onConfirmar: (comentario: string) => Promise<void> }) {
  const [texto, setTexto] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await onConfirmar(texto.trim());
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar el comentario. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title="Comentar evento" descripcion="Se agrega al historial con tu nombre y la hora. Después no se puede editar ni borrar." onClose={onClose}
      onSubmit={guardar} submitLabel="Guardar comentario" saving={guardando} error={error}
      faltan={texto.trim() ? [] : [{ id: 'ce-comentario', etiqueta: 'Comentario' }]}>
      <div className="form-group">
        <label htmlFor="ce-comentario">Comentario *</label>
        <textarea id="ce-comentario" rows={4} value={texto} onChange={(e) => setTexto(e.target.value)}
          placeholder="Ej: el cliente llamó para agradecer y pidió revisar el sensor" maxLength={1000} />
      </div>
    </FormModal>
  );
}

export interface DatosCierre { resolucionId: number; categoriaId: number; observacion?: string }

/** Cierre de un evento o de varios con los mismos datos (`titulo` y `children` describen el grupo). */
export function CerrarModal({
  titulo = 'Cerrar evento', catalogos, onClose, onConfirmar, children, fallaCatalogos, onReintentar,
}: Carga & {
  titulo?: string;
  catalogos: ItemCatalogo[] | null;
  onClose: () => void;
  onConfirmar: (d: DatosCierre) => Promise<void>;
  children?: ReactNode;
}) {
  const [resolucion, setResolucion] = useState('');
  const [categoria, setCategoria] = useState('');
  const [observacion, setObservacion] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const faltan = [
    ...(!resolucion ? [{ id: 'ce-resolucion', etiqueta: 'Resolución' }] : []),
    ...(!categoria ? [{ id: 'ce-categoria', etiqueta: 'Categorización' }] : []),
  ];

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await onConfirmar({
        resolucionId: Number(resolucion), categoriaId: Number(categoria), observacion: observacion.trim() || undefined,
      });
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo cerrar. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title={titulo} descripcion="Una vez cerrado no se puede reabrir. Si te equivocas de categorización, se puede corregir y el cambio queda en el historial." onClose={onClose}
      onSubmit={guardar} submitLabel={titulo} saving={guardando} error={error} faltan={faltan}>
      {children}
      <CamposCierre catalogos={catalogos} resolucion={resolucion} categoria={categoria} onResolucion={setResolucion} onCategoria={setCategoria}
        fallaCatalogos={fallaCatalogos} onReintentar={onReintentar} />
      <div className="form-group">
        <label htmlFor="ce-observacion">Observación</label>
        <textarea id="ce-observacion" rows={3} value={observacion} onChange={(e) => setObservacion(e.target.value)}
          placeholder="Ej: el dueño olvidó desarmar al entrar" maxLength={1000} />
      </div>
    </FormModal>
  );
}

export function MotivoModal({
  titulo, descripcion, boton, onClose, onConfirmar,
}: {
  titulo: string;
  descripcion: string;
  boton: string;
  onClose: () => void;
  onConfirmar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    setGuardando(true);
    setError('');
    try {
      await onConfirmar(motivo.trim());
      onClose();
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo guardar. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal title={titulo} descripcion={descripcion} onClose={onClose} onSubmit={guardar} submitLabel={boton} saving={guardando} error={error}>
      <div className="form-group">
        <label htmlFor="ce-motivo">Motivo</label>
        <input id="ce-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej: espero la llamada del cliente" maxLength={300} />
      </div>
    </FormModal>
  );
}

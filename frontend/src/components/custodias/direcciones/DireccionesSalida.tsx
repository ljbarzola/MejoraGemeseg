import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { limpiarCambiosEn } from '../../../utils/cierreDeModales';
import ErrorBanner from '../../common/ErrorBanner';
import UbicarPuntoModal from '../config/UbicarPuntoModal';
import { mensajeDeError } from '../ClienteSelect';
import {
  buscarLugarCustodia, crearDireccionSalida, direccionSalidaPorDefecto, editarDireccionSalida, getDireccionesSalida,
  ordenarDireccionesSalida, quitarDireccionSalida, restaurarDireccionSalida, type DireccionSalida,
} from '../../../services/custodiaDirecciones.service';
import { enlaceMapa, leerCoordenadas, textoCoordenadas } from './coordenadas';
import '../../../styles/custodiaDirecciones.css';

interface Borrador {
  id: number | null;
  nombre: string;
  direccion: string;
  punto: string;
  porDefecto: boolean;
}

/** «Direcciones de salida» de la ficha del cliente en Custodias: de dónde parten sus custodias. */
export default function DireccionesSalida({ clienteId, puedeEditar }: { clienteId: number; puedeEditar: boolean }) {
  const [lista, setLista] = useState<DireccionSalida[] | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [quitada, setQuitada] = useState<DireccionSalida | null>(null);
  const [enMapa, setEnMapa] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const seccion = useRef<HTMLElement>(null);

  // Guardado o cancelado, la ficha no tiene nada pendiente: cerrarla no debe preguntar si se descarta.
  const cerrarFormulario = () => { setBorrador(null); setError(''); };
  // Después de quitar los campos de la pantalla: al guardar con Enter, el navegador aún avisa un «cambio» al retirarlos.
  useEffect(() => { if (!borrador) limpiarCambiosEn(seccion.current); }, [borrador]);

  useEffect(() => {
    let vigente = true;
    getDireccionesSalida(clienteId)
      .then((l) => { if (vigente) setLista(l); })
      .catch((err) => {
        console.error(err);
        if (vigente) { setLista([]); setError('No se pudieron cargar las direcciones de salida.'); }
      });
    return () => { vigente = false; };
  }, [clienteId]);

  async function hacer(accion: () => Promise<DireccionSalida[]>, despues?: () => void) {
    setError('');
    setOcupado(true);
    try {
      setLista(await accion());
      despues?.();
    } catch (err) {
      console.error(err);
      setError(mensajeDeError(err, 'No se pudo guardar el cambio. Inténtalo de nuevo.'));
    } finally {
      setOcupado(false);
    }
  }

  const abrir = (d?: DireccionSalida) => {
    setError('');
    setBorrador(d
      ? { id: d.id, nombre: d.nombre, direccion: d.direccion, punto: d.lat !== null && d.lng !== null ? textoCoordenadas(d.lat, d.lng) : '', porDefecto: d.porDefecto }
      : { id: null, nombre: '', direccion: '', punto: '', porDefecto: false });
  };

  function guardar() {
    if (!borrador || ocupado) return;
    if (!borrador.nombre.trim()) { setError('Ponle un nombre corto a la dirección, por ejemplo «Bodega Norte».'); return; }
    if (!borrador.direccion.trim()) { setError('Escribe la dirección.'); return; }
    const punto = leerCoordenadas(borrador.punto);
    if (punto === undefined) { setError('Las coordenadas van como «-2.170998, -79.922359». Corrígelas o déjalas vacías.'); return; }
    const datos = {
      nombre: borrador.nombre.trim(), direccion: borrador.direccion.trim(),
      lat: punto?.lat ?? null, lng: punto?.lng ?? null, porDefecto: borrador.porDefecto,
    };
    const id = borrador.id;
    void hacer(() => (id ? editarDireccionSalida(id, datos) : crearDireccionSalida(clienteId, datos)), () => { cerrarFormulario(); setQuitada(null); });
  }

  const mover = (i: number, paso: -1 | 1) => {
    if (!lista || !lista[i] || !lista[i + paso]) return;
    const ids = lista.map((d) => d.id);
    [ids[i], ids[i + paso]] = [ids[i + paso], ids[i]];
    void hacer(() => ordenarDireccionesSalida(clienteId, ids));
  };

  const teclas = (e: KeyboardEvent) => {
    // Escape cierra solo el formulario, no la ficha entera; Enter guarda.
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrarFormulario(); }
    if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); guardar(); }
  };

  const puntoBorrador = borrador ? leerCoordenadas(borrador.punto) : null;
  const editada = borrador?.id ? lista?.find((d) => d.id === borrador.id) : undefined;

  return (
    <section className="dir-seccion" ref={seccion}>
      <div className="dir-cabecera">
        <h4>Direcciones de salida</h4>
        {puedeEditar && !borrador && lista !== null && (
          <button type="button" className="btn-secondary dir-agregar" onClick={() => abrir()}><Plus size={14} /> Agregar dirección</button>
        )}
      </div>
      <ErrorBanner mensaje={error} />

      {lista === null ? (
        <p className="dir-vacio">Cargando direcciones...</p>
      ) : lista.length === 0 && !borrador ? (
        <p className="dir-vacio">
          Sin direcciones de salida. En cada viaje la salida se escribe a mano.
          {puedeEditar ? ' Agrega una para que se llene sola.' : ''}
        </p>
      ) : lista.length > 0 && (
        <ul className="dir-lista">
          {lista.map((d, i) => (
            <li key={d.id} className={d.porDefecto ? 'dir-item dir-item-defecto' : 'dir-item'}>
              <div className="dir-datos">
                <div className="dir-titulo">
                  <strong>{d.nombre}</strong>
                  {d.porDefecto && <span className="dir-defecto">Por defecto</span>}
                </div>
                <p>{d.direccion}</p>
                <div className="dir-pie">
                  {d.lat !== null && d.lng !== null && (
                    <a className="enlace-tabla" href={enlaceMapa(d.lat, d.lng)} target="_blank" rel="noopener noreferrer">
                      <MapPin size={12} /> {textoCoordenadas(d.lat, d.lng)}
                    </a>
                  )}
                  {puedeEditar && !d.porDefecto && (
                    <button type="button" className="enlace-tabla" disabled={ocupado} onClick={() => void hacer(() => direccionSalidaPorDefecto(d.id))}>
                      Usar por defecto
                    </button>
                  )}
                </div>
              </div>
              {puedeEditar && (
                <div className="dir-acciones">
                  {lista.length > 1 && (
                    <>
                      <button type="button" className="btn-icon" title="Subir" aria-label={`Subir ${d.nombre}`} disabled={ocupado || i === 0} onClick={() => mover(i, -1)}><ArrowUp size={15} /></button>
                      <button type="button" className="btn-icon" title="Bajar" aria-label={`Bajar ${d.nombre}`} disabled={ocupado || i === lista.length - 1} onClick={() => mover(i, 1)}><ArrowDown size={15} /></button>
                    </>
                  )}
                  <button type="button" className="btn-icon" title="Editar" aria-label={`Editar ${d.nombre}`} disabled={ocupado} onClick={() => abrir(d)}><Pencil size={15} /></button>
                  <button type="button" className="btn-icon btn-icon-danger" title="Quitar" aria-label={`Quitar ${d.nombre}`} disabled={ocupado}
                    onClick={() => void hacer(() => quitarDireccionSalida(d.id), () => { setQuitada(d); if (borrador?.id === d.id) setBorrador(null); })}>
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {quitada && (
        <div className="dir-deshacer" role="status">
          <span>Se quitó «{quitada.nombre}». Los viajes ya creados no cambian.</span>
          <button type="button" className="enlace-tabla" disabled={ocupado}
            onClick={() => void hacer(() => restaurarDireccionSalida(quitada.id, quitada.porDefecto), () => setQuitada(null))}>
            Deshacer
          </button>
        </div>
      )}

      {borrador && (
        <div className="dir-form" onKeyDown={teclas} role="group" aria-label={borrador.id ? 'Editar dirección' : 'Nueva dirección'}>
          <div className="dir-form-fila">
            <div className="form-group">
              <label htmlFor="dir-nombre">Nombre corto</label>
              <input id="dir-nombre" autoFocus maxLength={60} value={borrador.nombre} placeholder="Ej: Bodega Norte"
                onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })} />
            </div>
            <div className="form-group dir-form-ancho">
              <label htmlFor="dir-direccion">Dirección</label>
              <input id="dir-direccion" maxLength={250} value={borrador.direccion} placeholder="Ej: Av. Juan Tanca Marengo km 4, bodega 12"
                onChange={(e) => setBorrador({ ...borrador, direccion: e.target.value })} />
            </div>
          </div>
          <div className="form-group">
            <label htmlFor="dir-punto">Punto en el mapa (opcional)</label>
            <div className="dir-form-punto">
              <input id="dir-punto" value={borrador.punto} placeholder="Pega las coordenadas o elígelo en el mapa"
                onChange={(e) => setBorrador({ ...borrador, punto: e.target.value })} />
              <button type="button" className="btn-secondary" onClick={() => setEnMapa(true)}><MapPin size={14} /> Elegir en el mapa</button>
            </div>
          </div>
          {!editada?.porDefecto && (lista?.length ?? 0) > 0 && (
            <label className="dir-check">
              <input type="checkbox" checked={borrador.porDefecto} onChange={(e) => setBorrador({ ...borrador, porDefecto: e.target.checked })} />
              Usar por defecto en los viajes nuevos
            </label>
          )}
          <div className="dir-form-botones">
            <button type="button" className="btn-secondary" onClick={cerrarFormulario}>Cancelar</button>
            <button type="button" className="auth-btn" disabled={ocupado} onClick={guardar}>{ocupado ? 'Guardando...' : 'Guardar dirección'}</button>
          </div>
        </div>
      )}

      {enMapa && borrador && (
        <UbicarPuntoModal
          nombrePunto={borrador.nombre.trim()}
          lat={puntoBorrador?.lat ?? null}
          lng={puntoBorrador?.lng ?? null}
          buscarLugares={buscarLugarCustodia}
          onElegir={(lat, lng) => { setBorrador((b) => (b ? { ...b, punto: textoCoordenadas(lat, lng) } : b)); setEnMapa(false); }}
          onQuitar={() => { setBorrador((b) => (b ? { ...b, punto: '' } : b)); setEnMapa(false); }}
          onClose={() => setEnMapa(false)}
        />
      )}
    </section>
  );
}

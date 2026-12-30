import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin } from 'lucide-react';
import Selector from '../../common/Selector';
import {
  getDireccionesSalida, getPuntoSalidaViaje, type DireccionSalida, type PuntoSalida,
} from '../../../services/custodiaDirecciones.service';
import { enlaceMapa, textoCoordenadas } from './coordenadas';
import UbicarPuntoModal from '../config/UbicarPuntoModal';
import { buscarLugarCustodia } from '../../../services/custodiaDirecciones.service';
import DireccionesSalida from './DireccionesSalida';
import '../../../styles/custodiaDirecciones.css';

const SIN_PUNTO: PuntoSalida = { direccionId: null, lat: null, lng: null };
const OTRA = 'otra';

interface Cambio {
  direccionSalida?: string;
  salidaPunto?: PuntoSalida;
}

/**
 * «Dirección de salida» del viaje. En un viaje nuevo (o al cambiar de cliente) se llena con la dirección por defecto del
 * cliente; se puede elegir otra de las suyas o escribir encima sin cambiar la del cliente. Un viaje guardado no se toca
 * solo. `punto` sin definir = no se ha cambiado (vale el guardado en el viaje).
 */
export default function SalidaViaje({ id, clienteId, valor, punto, esNuevo, viajeId, copiaDeId, onCambio }: {
  id: string;
  clienteId: number | null;
  valor: string;
  punto: PuntoSalida | undefined;
  esNuevo: boolean;
  viajeId?: number;
  copiaDeId?: number;
  onCambio: (cambio: Cambio) => void;
}) {
  const [lista, setLista] = useState<DireccionSalida[]>([]);
  const [guardado, setGuardado] = useState<PuntoSalida>(SIN_PUNTO);
  const [aviso, setAviso] = useState('');
  const efectivo = punto ?? guardado;
  // De qué cliente es la lista cargada (para no decir «no tiene» mientras carga) y la ventana para administrarlas.
  const [cargadaDe, setCargadaDe] = useState<number | null>(null);
  const [administrando, setAdministrando] = useState(false);
  const [ubicando, setUbicando] = useState(false);
  // «Escribir otra dirección» elegida y todavía sin texto.
  const [escribiendoOtra, setEscribiendoOtra] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);

  // Lo último escrito, para decidir al llegar la lista sin volver a pedirla en cada tecla.
  const actual = useRef({ valor, efectivo, onCambio, esNuevo });
  useEffect(() => { actual.current = { valor, efectivo, onCambio, esNuevo }; });
  const clientePrevio = useRef(clienteId);
  const listaPrevia = useRef<DireccionSalida[]>([]);

  useEffect(() => {
    const origen = viajeId ?? copiaDeId;
    if (!origen) return;
    let vigente = true;
    getPuntoSalidaViaje(origen)
      .then((p) => {
        if (!vigente) return;
        setGuardado(p);
        // Al duplicar, el punto copiado tiene que viajar con el viaje nuevo.
        if (!viajeId && (p.lat !== null || p.direccionId !== null) && actual.current.valor.trim()) actual.current.onCambio({ salidaPunto: p });
      })
      .catch((err) => console.error(err));
    return () => { vigente = false; };
  }, [viajeId, copiaDeId]);

  useEffect(() => {
    let vigente = true;
    const cambio = clienteId !== clientePrevio.current;
    const pedido = clienteId ? getDireccionesSalida(clienteId) : Promise.resolve([] as DireccionSalida[]);
    pedido
      .then((nueva) => {
        if (!vigente) return;
        const anterior = listaPrevia.current;
        const clienteAnterior = clientePrevio.current;
        const { valor: texto, efectivo: p, onCambio: avisar, esNuevo: nuevo } = actual.current;
        setAviso('');
        setLista(nueva);
        setCargadaDe(clienteId);
        listaPrevia.current = nueva;
        clientePrevio.current = clienteId;
        if (!cambio && !(nuevo && !texto.trim())) return;
        const eraDelCliente = anterior.some((d) => d.direccion === texto);
        const porDefecto = nueva.find((d) => d.porDefecto);
        if (porDefecto && (!texto.trim() || eraDelCliente)) {
          avisar({ direccionSalida: porDefecto.direccion, salidaPunto: { direccionId: porDefecto.id, lat: porDefecto.lat, lng: porDefecto.lng } });
        } else if (cambio && clienteAnterior !== null && (p.lat !== null || p.direccionId !== null || eraDelCliente)) {
          // La dirección y el punto eran del cliente anterior.
          avisar(eraDelCliente ? { direccionSalida: '', salidaPunto: SIN_PUNTO } : { salidaPunto: SIN_PUNTO });
        }
      })
      .catch((err) => {
        console.error(err);
        if (vigente) { setLista([]); setAviso('No se pudieron cargar las direcciones del cliente. Puedes escribirla a mano.'); }
      });
    return () => { vigente = false; };
  }, [clienteId, version]);

  const cerrarAdministrar = () => { setAdministrando(false); setVersion((v) => v + 1); };

  const elegida = lista.find((d) => d.id === efectivo.direccionId);

  // Lo que muestra el selector: la dirección guardada tal cual, «otra» (escrita para este viaje) o nada.
  const eleccion = elegida && (valor === elegida.direccion || (!valor.trim() && !escribiendoOtra)) ? String(elegida.id)
    : valor.trim() || escribiendoOtra ? OTRA : '';

  function elegir(valorElegido: string) {
    setEscribiendoOtra(valorElegido === OTRA);
    if (valorElegido === OTRA) {
      onCambio({ direccionSalida: '', salidaPunto: SIN_PUNTO });
      window.setTimeout(() => campo.current?.focus(), 0);
      return;
    }
    const d = lista.find((x) => String(x.id) === valorElegido);
    if (d) onCambio({ direccionSalida: d.direccion, salidaPunto: { direccionId: d.id, lat: d.lat, lng: d.lng } });
  }

  return (
    <div className="form-group" style={{ minWidth: 0 }}>
      <label htmlFor={id}>Dirección de salida</label>
      {lista.length > 0 && (
        <Selector aria-label="Direcciones del cliente" value={eleccion} onChange={(e) => elegir(e.target.value)}>
          <option value="">Elegir una dirección del cliente...</option>
          {lista.map((d) => <option key={d.id} value={d.id}>{d.porDefecto ? `${d.nombre} (por defecto)` : d.nombre}</option>)}
          <option value={OTRA}>Escribir otra dirección</option>
        </Selector>
      )}
      <input
        id={id}
        ref={campo}
        name="direccionSalida"
        value={valor}
        onChange={(e) => onCambio(e.target.value.trim() ? { direccionSalida: e.target.value } : { direccionSalida: e.target.value, salidaPunto: SIN_PUNTO })}
        placeholder="Ej: Km 5 vía a Daule, bodega 3"
        title={valor}
      />
      <span className="dir-nota dir-nota-punto">
        {efectivo.lat !== null && efectivo.lng !== null && (
          <a className="enlace-tabla" href={enlaceMapa(efectivo.lat, efectivo.lng)} target="_blank" rel="noopener noreferrer">
            <MapPin size={12} /> Punto: {textoCoordenadas(efectivo.lat, efectivo.lng)}
          </a>
        )}
        <button type="button" className="enlace-tabla" onClick={() => setUbicando(true)}>
          {efectivo.lat === null ? 'Marcar el punto en el mapa (opcional)' : 'Cambiar punto'}
        </button>
        {efectivo.lat !== null && (
          <button type="button" className="enlace-tabla" onClick={() => onCambio({ salidaPunto: { ...efectivo, lat: null, lng: null } })}>Quitar punto</button>
        )}
      </span>
      {!clienteId && <span className="dir-nota">Elige el cliente para ver sus direcciones guardadas.</span>}
      {clienteId && cargadaDe === clienteId && (
        <span className="dir-nota dir-nota-punto">
          {lista.length === 0 && <span>Este cliente no tiene direcciones guardadas.</span>}
          <button type="button" className="enlace-tabla" onClick={() => setAdministrando(true)}>
            {lista.length === 0 ? 'Agregar una' : 'Administrar las direcciones del cliente'}
          </button>
        </span>
      )}
      {aviso && <span className="dir-nota">{aviso}</span>}
      {ubicando && createPortal(
        <div onClick={(e) => e.stopPropagation()}>
          <UbicarPuntoModal
            nombrePunto={valor.trim() || 'Punto de salida'}
            lat={efectivo.lat}
            lng={efectivo.lng}
            buscarLugares={buscarLugarCustodia}
            onElegir={(lat, lng) => { onCambio({ salidaPunto: { ...efectivo, lat, lng } }); setUbicando(false); }}
            onQuitar={() => { onCambio({ salidaPunto: { ...efectivo, lat: null, lng: null } }); setUbicando(false); }}
            onClose={() => setUbicando(false)}
          />
        </div>,
        document.body,
      )}
      {administrando && clienteId && createPortal(
        // El clic no debe llegar al formulario de abajo (en React los eventos de un portal suben igual).
        <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={(e) => { e.stopPropagation(); cerrarAdministrar(); }}>
          <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Direcciones de salida del cliente" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Direcciones del cliente</h3>
              <button type="button" className="modal-close" onClick={cerrarAdministrar} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body">
              <DireccionesSalida clienteId={clienteId} puedeEditar />
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}

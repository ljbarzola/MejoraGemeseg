import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HardDrive, HelpCircle, Mail, MapPinned, Plus, Route, Send, Smartphone } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import FirmasConfig from '../../components/custodias/config/FirmasConfig';
import RutasConfig from '../../components/custodias/config/RutasConfig';
import CamposConfig from '../../components/custodias/config/CamposConfig';
import FotosConfig from '../../components/custodias/config/FotosConfig';
import SeguimientoConfig from '../../components/custodias/config/SeguimientoConfig';
import InicioConfig from '../../components/custodias/config/InicioConfig';

import ConsolaConfig from '../../components/custodias/config/ConsolaConfig';
import CorreoConfig from '../../components/custodias/config/CorreoConfig';
import BloqueConfig from '../../components/custodias/config/BloqueConfig';
import CorreoEnvioPanel from '../../components/personal/CorreoEnvioPanel';
import DocumentosConfig from '../../components/custodias/config/DocumentosConfig';
import CelularesConfig from '../../components/custodias/config/CelularesConfig';
import PinesConfig from '../../components/custodias/config/PinesConfig';
import EspacioConfig from '../../components/custodias/config/EspacioConfig';
import '../../styles/custodiaConfig.css';
import { getConfigCustodias } from '../../services/custodia.service';
import { usePermissions } from '../../hooks/usePermissions';
import type { ConfigCustodias } from '../../types/custodiaGuia';

type Pestana = 'viaje' | 'seguimiento' | 'envio' | 'celulares' | 'espacio';

/** Los bloques de cada pestaña, en el orden en que se apilan. `id` es el ancla (`#cfg-<id>`) y el valor de `?seccion=`. */
const PESTANAS = [
  { key: 'viaje' as const, label: 'Viaje', icon: Route, indice: true, bloques: [
    { id: 'firmas', label: 'Firmas' }, { id: 'campos', label: 'Campos de la guía' }, { id: 'fotos', label: 'Fotos' }, { id: 'rutas', label: 'Rutas' },
  ] },
  { key: 'seguimiento' as const, label: 'Seguimiento', icon: MapPinned, indice: true, bloques: [{ id: 'seguimiento', label: 'Seguimiento' }, { id: 'consola', label: 'Personal de consola' }] },
  { key: 'envio' as const, label: 'Envío al cliente', icon: Send, indice: true, bloques: [
    { id: 'remitente', label: 'Correo de envío' }, { id: 'correo', label: 'Correo' }, { id: 'documentos', label: 'Documentos' },
  ] },
  { key: 'celulares' as const, label: 'Celulares y PIN', icon: Smartphone, indice: true, bloques: [
    { id: 'celulares', label: 'Celulares' }, { id: 'pines', label: 'Custodios con PIN' },
  ] },
  { key: 'espacio' as const, label: 'Espacio', icon: HardDrive, indice: false, bloques: [
    { id: 'espacio', label: 'Fotos de los viajes' }, { id: 'limpiar', label: 'Limpiar fotos' },
  ] },
];

/**
 * Enlaces viejos: antes cada sección era una pestaña (`?sub=firmas`, `?sub=correo`…, y también `?pestana=`). Cada valor
 * viejo lleva a su pestaña nueva y a su bloque.
 */
const ANTIGUAS: Record<string, { pestana: Pestana; bloque: string }> = {
  firmas: { pestana: 'viaje', bloque: 'firmas' },
  rutas: { pestana: 'viaje', bloque: 'rutas' },
  campos: { pestana: 'viaje', bloque: 'campos' },
  fotos: { pestana: 'viaje', bloque: 'fotos' },
  seguimiento: { pestana: 'seguimiento', bloque: 'seguimiento' },
  correo: { pestana: 'envio', bloque: 'correo' },
  documentos: { pestana: 'envio', bloque: 'documentos' },
  celulares: { pestana: 'celulares', bloque: 'celulares' },
  pines: { pestana: 'celulares', bloque: 'pines' },
  espacio: { pestana: 'espacio', bloque: 'espacio' },
};

const PASOS: { titulo: string; texto: string }[] = [
  { titulo: 'Viaje › Firmas', texto: 'En qué momento firma el cliente la guía (al salir, al llegar o en los dos), si la firma es obligatoria y qué clientes tienen un acuerdo distinto al general. Cada viaje también puede cambiarlo.' },
  { titulo: 'Viaje › Campos de la guía', texto: 'Los datos que se piden además de los fijos, como los sellos de los contenedores. Cada campo dice dónde va (viaje, contenedor u hacienda), qué tipo de dato es, si es obligatorio, quién lo llena y si sale en el PDF. Desactivar un campo no borra lo que ya se escribió en los viajes. Aquí también se cambia el prefijo de la numeración automática de las guías (por ejemplo GEM-0001).' },
  { titulo: 'Viaje › Fotos', texto: 'Las fotos que el celular le pide al custodio al salir y al llegar, para cada tipo de servicio (Contenedores, Hacienda, VIP). Cada una puede ser obligatoria (si falta, el custodio escribe por qué) y admitir varias fotos, como la carga vista desde varios lados. El custodio puede tomarlas con la cámara o subirlas de la galería, y siempre puede agregar fotos sueltas.' },
  { titulo: 'Viaje › Rutas', texto: 'Los recorridos que se repiten, con sus puntos de control y los minutos estimados entre uno y otro. Al elegir una ruta en un viaje, la hoja de ruta sale con esos puntos.' },
  { titulo: 'Seguimiento › Seguimiento', texto: 'Cada cuántos minutos marca el custodio durante el viaje (cada viaje puede escoger otro intervalo), cuántos minutos de gracia hay antes de que suene la alarma en la oficina, cada cuánto el celular toma su ubicación, cuándo una parada se considera larga y qué motivos de parada ofrece el celular. Las rutas pueden llevar coordenadas en sus puntos para que no se pregunte por una parada en un lugar previsto.' },
  { titulo: 'Envío al cliente › Correo de envío', texto: 'La dirección desde la que salen los correos de Operaciones y Custodias (las guías al cliente y los accesos al portal). Es la misma casilla que aparece en Operaciones › Configuración. Debe ser un usuario real del dominio, con buzón propio; si queda vacía se usa el correo general de Mi Empresa.' },
  { titulo: 'Envío al cliente › Correo', texto: 'Las copias, el asunto y el texto que vienen escritos al enviar una guía al cliente. Puedes usar {guia}, {cliente} y {fecha}.' },
  { titulo: 'Envío al cliente › Documentos', texto: 'El código, la versión y la fecha de vigencia que salen en la cabecera de la guía y del reporte de trazabilidad (control de documentos BASC / ISO), y el envío automático al cliente cuando el viaje llega: qué documentos van y si el reporte incluye las marcaciones que no se hicieron. Se envía al correo del cliente de Clientes; si no tiene, Operaciones recibe una notificación en la app.' },
  { titulo: 'Celulares y PIN › Celulares', texto: 'Los celulares de la empresa que usan los custodios en ruta. Cada uno se vincula una sola vez con un código de 10 minutos. Al crear un viaje eliges su celular y el viaje aparece solo ahí. En el «⋯» de cada celular: «Vincular de nuevo (nuevo código)» sirve si el celular se reinició o se borró la app (lo desvincula y te da el código en un solo paso); «Desvincular» hace que deje de funcionar pero sigue en la lista; «Eliminar» lo saca de la lista (sus viajes siguen mostrando su nombre).' },
  { titulo: 'Celulares y PIN › Custodios con PIN', texto: 'Quién puede entrar al celular del viaje: cada persona usa su cédula y un PIN de 4 dígitos. Se muestra una sola vez al crearlo. Todo lo que hace en el celular queda a su nombre.' },
  { titulo: 'Espacio › Espacio', texto: 'Cuántas fotos de los viajes hay guardadas y cuánto ocupan. Un administrador puede borrar las fotos de los viajes anteriores a una fecha; las firmas y los PDF enviados no cambian.' },
];

function Ayuda({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Cómo funciona la configuración de Custodias" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Configuración de Custodias</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          {PASOS.map((p) => (
            <div key={p.titulo}>
              <strong style={{ color: '#1e3a5f' }}>{p.titulo}</strong>
              <p style={{ margin: '2px 0 0', fontSize: '0.88rem', color: '#4a5568', lineHeight: 1.5 }}>{p.texto}</p>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Entendido</button>
        </div>
      </div>
    </div>
  );
}

/**
 * Custodias › Configuración (ruta `/custodias/configuracion`): lo que se ajusta una vez y usan los viajes y la guía
 * digital. Es la pantalla propia del menú Custodias (antes era una pestaña de Operaciones › Configuración). Quien solo
 * puede ver Operaciones (el permiso que gobierna Custodias) lo ve en solo lectura.
 *
 * Cinco pestañas (`?sub=viaje|seguimiento|envio|celulares|espacio`); cada una apila sus bloques con título y, con
 * `?seccion=<bloque>`, abre desplazada hasta uno. Los enlaces viejos (`?sub=` o `?pestana=` con firmas, rutas, campos,
 * fotos, correo, documentos, pines…) se convierten solos a la pestaña y el bloque que les tocan (`ANTIGUAS`).
 */
export default function CustodiasConfiguracion() {
  const { canWrite } = usePermissions();
  const soloLectura = !canWrite('CUSTODIAS');
  const [params, setParams] = useSearchParams();
  const pedida = params.get('sub') ?? params.get('pestana') ?? '';
  const pedidaEsNueva = PESTANAS.some((p) => p.key === pedida);
  const antigua = !pedidaEsNueva ? ANTIGUAS[pedida] : undefined;
  const pestana: Pestana = pedidaEsNueva ? (pedida as Pestana) : antigua ? antigua.pestana : 'viaje';
  const def = PESTANAS.find((p) => p.key === pestana)!;
  const seccionParam = params.get('seccion') ?? antigua?.bloque ?? '';
  const seccion = def.bloques.some((b) => b.id === seccionParam) ? seccionParam : '';

  const [config, setConfig] = useState<ConfigCustodias | null>(null);
  const [error, setError] = useState('');
  const [ayuda, setAyuda] = useState(false);
  // «Nueva ruta» / «Nuevo campo» abren la ventana de su bloque: llegan como una señal que sube.
  const [nuevaRuta, setNuevaRuta] = useState(0);
  const [nuevoCampo, setNuevoCampo] = useState(0);
  const [nuevoCelular, setNuevoCelular] = useState(0);
  const [nuevoPin, setNuevoPin] = useState(0);

  const cargarConfig = useCallback(() => {
    getConfigCustodias()
      .then((c) => { setConfig(c); setError(''); })
      .catch(() => setError('No se pudo cargar la configuración. Inténtalo de nuevo.'));
  }, []);
  useEffect(cargarConfig, [cargarConfig]);

  // Enlace viejo (`?sub=correo`, `?pestana=pines`…): se reescribe a la forma nueva sin añadir un paso al historial.
  useEffect(() => {
    if (!antigua) return;
    setParams((prev) => {
      const sig = new URLSearchParams(prev);
      sig.delete('pestana');
      sig.set('sub', antigua.pestana);
      sig.set('seccion', antigua.bloque);
      return sig;
    }, { replace: true });
  }, [antigua, setParams]);

  // Desplazarse hasta el bloque pedido. Algunos bloques aparecen cuando llegan sus datos, así que se reintenta un rato.
  const ultimoDesplazado = useRef('');
  useEffect(() => {
    if (!seccion) { ultimoDesplazado.current = ''; return; }
    const clave = `${pestana}/${seccion}`;
    if (ultimoDesplazado.current === clave) return;
    // Los bloques de arriba crecen cuando llegan sus tablas y empujan el pedido hacia abajo: se vuelve a desplazar
    // hasta que su posición deja de cambiar (dos vueltas seguidas en el mismo sitio).
    let intentos = 0;
    let quieto = 0;
    let ultimaPos = Number.NaN;
    const timer = window.setInterval(() => {
      intentos += 1;
      const el = document.getElementById(`cfg-${seccion}`);
      if (el) {
        const pos = Math.round(el.getBoundingClientRect().top);
        quieto = Math.abs(pos - ultimaPos) <= 2 ? quieto + 1 : 0;
        ultimaPos = pos;
        if (quieto >= 2) {
          ultimoDesplazado.current = clave;
          window.clearInterval(timer);
          return;
        }
        el.scrollIntoView({ behavior: 'auto', block: 'start' });
        ultimaPos = Math.round(el.getBoundingClientRect().top);
      }
      if (intentos >= 30) window.clearInterval(timer);
    }, 150);
    return () => window.clearInterval(timer);
  }, [pestana, seccion, config]);

  const botonAyuda = (
    <button type="button" className="btn-secondary btn-icon-toolbar" onClick={() => setAyuda(true)} title="Cómo funciona" aria-label="Cómo funciona la configuración de Custodias">
      <HelpCircle size={18} />
    </button>
  );
  const boton = (texto: string, alPulsar: () => void) => (soloLectura ? null : (
    <button type="button" className="auth-btn" onClick={alPulsar}><Plus size={16} /> {texto}</button>
  ));

  const cambiar = (key: Pestana) => setParams((prev) => {
    const sig = new URLSearchParams(prev);
    sig.delete('pestana');
    sig.delete('seccion');
    sig.set('sub', key);
    return sig;
  }, { replace: true });

  const irA = (id: string) => {
    ultimoDesplazado.current = `${pestana}/${id}`;
    document.getElementById(`cfg-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setParams((prev) => {
      const sig = new URLSearchParams(prev);
      sig.set('seccion', id);
      return sig;
    }, { replace: true });
  };

  // Los bloques que necesitan la configuración general esperan a que llegue.
  const cargando = <div className="loading-state">Cargando...</div>;
  const conConfig = (nodo: (c: ConfigCustodias) => ReactNode) => (config ? nodo(config) : error ? null : cargando);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Custodias"
        title="Configuración"
        description="Lo que se ajusta una vez: cómo se arma el viaje, el seguimiento, lo que se envía al cliente, los celulares y el espacio de las fotos."
        actions={botonAyuda}
      />
      <PageTabs label="Configuración de Custodias" tabs={PESTANAS} value={pestana} onChange={cambiar} estilo="ventana" />
      <div style={{ height: 12 }} />

      {soloLectura && <p className="page-title-help" style={{ margin: '4px 0 8px' }}>Tienes acceso de solo lectura.</p>}
      <ErrorBanner mensaje={error} />

      {def.indice && (
        <nav className="cfgb-indice" aria-label="Bloques de esta pestaña">
          <span className="cfgb-indice-rotulo">Ir a</span>
          {def.bloques.map((b) => <button key={b.id} type="button" onClick={() => irA(b.id)}>{b.label}</button>)}
        </nav>
      )}

      {pestana === 'viaje' && (
        <>
          {conConfig((c) => <FirmasConfig config={c} soloLectura={soloLectura} onConfig={setConfig} onRecargar={cargarConfig} />)}
          <CamposConfig soloLectura={soloLectura} solicitudNueva={nuevoCampo} botones={boton('Nuevo campo', () => setNuevoCampo((n) => n + 1))} />
          {conConfig((c) => <FotosConfig config={c} soloLectura={soloLectura} onConfig={setConfig} />)}
          <RutasConfig soloLectura={soloLectura} solicitudNueva={nuevaRuta} botones={boton('Nueva ruta', () => setNuevaRuta((n) => n + 1))} />
        </>
      )}
      {pestana === 'seguimiento' && (
        <>
          {conConfig((c) => <SeguimientoConfig config={c} soloLectura={soloLectura} onConfig={setConfig} />)}
          <InicioConfig soloLectura={soloLectura} />

          <ConsolaConfig soloLectura={soloLectura} />
        </>
      )}
      {pestana === 'envio' && (
        <>
          <BloqueConfig id="remitente" titulo="Correo de envío" icono={Mail}>
            <CorreoEnvioPanel modulo="OPERACIONES" sinMarco />
          </BloqueConfig>
          {conConfig((c) => <CorreoConfig config={c} soloLectura={soloLectura} onConfig={setConfig} />)}
          {conConfig((c) => <DocumentosConfig config={c} soloLectura={soloLectura} onConfig={setConfig} />)}
        </>
      )}
      {pestana === 'celulares' && (
        <>
          <CelularesConfig soloLectura={soloLectura} solicitudNueva={nuevoCelular} botones={boton('Vincular celular', () => setNuevoCelular((n) => n + 1))} />
          <PinesConfig soloLectura={soloLectura} solicitudNueva={nuevoPin} botones={boton('Dar PIN', () => setNuevoPin((n) => n + 1))} />
        </>
      )}
      {pestana === 'espacio' && <EspacioConfig />}

      {ayuda && <Ayuda onClose={() => setAyuda(false)} />}
    </div>
  );
}

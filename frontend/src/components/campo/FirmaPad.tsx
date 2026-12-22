import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type PointerEvent as PointerReact } from 'react';
import Hoja from './Hoja';
import Campo, { Req } from './Campo';
import { AvisoBorrador, useBorrador } from './borrador';
import { irAlCampo, useErrores } from './errores';
import { avisoCedula } from '../../utils/validacionDatos';

const ANCHO = 640;
const ALTO = 320;
/** El servidor acepta hasta 2 MB, pero el celular la reduce desde ~300 KB (en base64 pesa un tercio más): una firma normal pesa decenas de KB. */
const MAX_BASE64 = 300 * 1024 * 1.33;

function exportarPng(origen: HTMLCanvasElement): string {
  let datos = origen.toDataURL('image/png');
  if (datos.length > MAX_BASE64) {
    // Muy cargada (raro): se reduce a la mitad.
    const c = document.createElement('canvas');
    c.width = ANCHO / 2;
    c.height = ALTO / 2;
    const ctx = c.getContext('2d');
    if (ctx) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(origen, 0, 0, c.width, c.height); datos = c.toDataURL('image/png'); }
  }
  return datos.replace(/^data:image\/png;base64,/, '');
}

/** Lo que se firma: el trazo y quién firma (nombre, y si los dio, su cédula y su cargo). */
export interface DatosFirmaPad { png: string; nombre: string; cedula: string; cargo: string }

/** Cómo va el formulario de la firma: `completo` = tiene lo obligatorio (nombre y trazo); `algo` = ya empezó a llenarlo. */
export interface EstadoFirma { completo: boolean; algo: boolean; falta: string[] }

export interface FirmaCamposHandle {
  /** Revisa el nombre y el trazo. Con fallo, deja el mensaje bajo el campo y (con `enfocar`) lleva la vista a él. */
  validar: (enfocar?: boolean) => DatosFirmaPad | null;
  /** Ya escribió el nombre o dibujó algo (para una firma opcional). */
  tieneAlgo: () => boolean;
  /** Se guardó bien: se borra el borrador del nombre y la cédula. */
  terminar: () => void;
}

/**
 * Los campos de la firma, sin ventana: nombre de quien firma, su cédula y su cargo (opcionales) y el espacio para
 * firmar con el dedo (eventos de puntero). Entrega un PNG con fondo blanco en base64 sin prefijo, listo para el
 * servidor. El nombre, la cédula y el cargo se guardan como borrador (`formulario`); el trazo no (no se puede
 * recuperar tras una recarga). La cédula lleva un aviso en ámbar si no parece de Ecuador (nunca impide firmar).
 * `quien` dice si firma quien recibe (en destino) o quien entrega (en origen). `onEstado` avisa si ya está completo.
 */
export const FirmaCampos = forwardRef<FirmaCamposHandle, {
  formulario: string;
  quien?: 'recibe' | 'entrega';
  onEstado?: (e: EstadoFirma) => void;
  /** Firma de alguien que ya se sabe quién es (chofer o custodio del viaje): no se pide nombre, cédula ni cargo. */
  nombreFijo?: string;
  /** La firma es opcional (no hay asteriscos); si la persona empieza a firmar, igual hacen falta el nombre y el trazo. */
  opcional?: boolean;
}>(function FirmaCampos({ formulario, quien = 'recibe', onEstado, nombreFijo, opcional = false }, ref) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const dibujando = useRef(false);
  const [conTrazo, setConTrazo] = useState(false);
  const borrador = useBorrador(formulario, { nombre: '', cedula: '', cargo: '' });
  const { cedula, cargo } = borrador.valor;
  const nombre = nombreFijo ?? borrador.valor.nombre;
  const verbo = quien === 'recibe' ? 'recibe' : 'entrega';
  const avisoDoc = avisoCedula(cedula);
  const avisar = useRef(onEstado);
  avisar.current = onEstado;
  useEffect(() => {
    const falta = [...(nombre.trim() ? [] : [`el nombre de quien ${verbo}`]), ...(conTrazo ? [] : ['la firma'])];
    avisar.current?.({ completo: falta.length === 0, algo: (!nombreFijo && (nombre.trim() !== '' || cedula.trim() !== '' || cargo.trim() !== '')) || conTrazo, falta });
  }, [nombre, cedula, cargo, conTrazo, verbo, nombreFijo]);
  const { errores, limpiar, fallar } = useErrores();
  const idNombre = `${formulario}-nombre`;
  const idLienzo = `${formulario}-lienzo`;

  const limpiarLienzo = () => {
    const c = lienzo.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    setConTrazo(false);
  };
  useEffect(limpiarLienzo, []);

  const punto = (e: PointerReact<HTMLCanvasElement>) => {
    const c = lienzo.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  };

  const empezar = (e: PointerReact<HTMLCanvasElement>) => {
    const ctx = lienzo.current?.getContext('2d');
    if (!ctx) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sin captura: se sigue igual */ }
    dibujando.current = true;
    const p = punto(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    // Un toque sin mover deja un punto.
    ctx.lineTo(p.x + 0.01, p.y + 0.01);
    ctx.stroke();
    setConTrazo(true);
    limpiar(idLienzo);
  };
  const mover = (e: PointerReact<HTMLCanvasElement>) => {
    if (!dibujando.current) return;
    const ctx = lienzo.current?.getContext('2d');
    if (!ctx) return;
    e.preventDefault();
    const p = punto(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  const terminarTrazo = () => { dibujando.current = false; };

  useImperativeHandle(ref, () => ({
    validar: (enfocar = true) => {
      const fallos = [];
      if (!nombreFijo && !nombre.trim()) fallos.push({ id: idNombre, mensaje: `Escribe el nombre de quien ${verbo}.` });
      if (!conTrazo) fallos.push({ id: idLienzo, mensaje: 'Falta la firma. Pídele que firme con el dedo.' });
      if (fallos.length || !lienzo.current) { fallar(fallos, enfocar); return null; }
      return { png: exportarPng(lienzo.current), nombre: nombre.trim(), cedula: nombreFijo ? '' : cedula.trim(), cargo: nombreFijo ? '' : cargo.trim() };
    },
    tieneAlgo: () => conTrazo || (!nombreFijo && nombre.trim() !== ''),
    terminar: () => borrador.terminar(),
  }));

  return (
    <>
      {nombreFijo ? (
        <div className="cp-dato"><small>Firma de</small><span>{nombreFijo}</span></div>
      ) : (
        <>
          <AvisoBorrador control={borrador} />
          {opcional && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Si el cliente firma, anota su nombre y pídele que firme con el dedo. Si no firma, deja todo en blanco.</p>}
          <Campo id={idNombre} etiqueta={`Nombre de quien ${verbo}`} obligatorio={!opcional} error={errores[idNombre]}>
            <input id={idNombre} value={nombre} onChange={(e) => { borrador.poner({ nombre: e.target.value }); limpiar(idNombre); }} maxLength={120} placeholder="Ej: María Pérez" autoComplete="off" aria-invalid={!!errores[idNombre]} />
          </Campo>
          <Campo id={`${formulario}-cedula`} etiqueta="Cédula (opcional)" aviso={avisoDoc}>
            <input id={`${formulario}-cedula`} value={cedula} onChange={(e) => borrador.poner({ cedula: e.target.value })} inputMode="numeric" maxLength={20} placeholder="Ej: 0912345675" autoComplete="off" />
          </Campo>
          <Campo id={`${formulario}-cargo`} etiqueta="Cargo (opcional)">
            <input id={`${formulario}-cargo`} value={cargo} onChange={(e) => borrador.poner({ cargo: e.target.value })} maxLength={80} placeholder="Ej: Jefe de bodega" autoComplete="off" />
          </Campo>
        </>
      )}
      <div className={`cp-campo${errores[idLienzo] ? ' cp-campo--error' : ''}`}>
        <label htmlFor={idLienzo}>Firma{!opcional && <Req />}</label>
        <canvas
          id={idLienzo} tabIndex={-1}
          ref={lienzo} width={ANCHO} height={ALTO} className="cp-firma-lienzo"
          onPointerDown={empezar} onPointerMove={mover} onPointerUp={terminarTrazo} onPointerCancel={terminarTrazo} onPointerLeave={terminarTrazo}
          aria-label="Espacio para firmar con el dedo"
        />
        {errores[idLienzo] && <span className="cp-campo-error" role="alert">{errores[idLienzo]}</span>}
        <button type="button" className="cp-btn cp-btn--suave cp-btn--chico" onClick={limpiarLienzo}>Borrar la firma</button>
      </div>
    </>
  );
});

/** La firma en su propia ventana (la de entrega en origen, al salir). */
export default function FirmaPad({
  titulo, formulario, quien = 'entrega', nombreFijo, onClose, onGuardar,
}: {
  /** Si ya se sabe quién firma (equipo del viaje): solo se pide el trazo. */
  nombreFijo?: string;
  titulo: string;
  /** Nombre del borrador (uno por firma: «firma-salida»). */
  formulario: string;
  quien?: 'recibe' | 'entrega';
  onClose: () => void;
  onGuardar: (f: DatosFirmaPad) => void;
}) {
  const campos = useRef<FirmaCamposHandle>(null);
  const [estado, setEstado] = useState<EstadoFirma>({ completo: false, algo: false, falta: [] });
  return (
    <Hoja titulo={titulo} onClose={onClose}>
      {!nombreFijo && <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>}
      <FirmaCampos ref={campos} formulario={formulario} quien={quien} onEstado={setEstado} nombreFijo={nombreFijo} />
      <button type="button" className="cp-btn cp-btn--primario" disabled={!estado.completo} onClick={() => {
        const d = campos.current?.validar();
        if (!d) { if (!campos.current) irAlCampo(`${formulario}-nombre`); return; }
        campos.current?.terminar();
        onGuardar(d);
      }}>Guardar firma</button>
      {!estado.completo && estado.falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para guardar falta: {estado.falta.join(' y ')}.</p>}
    </Hoja>
  );
}

import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import Hoja from './Hoja';
import Campo, { Req } from './Campo';
import { FotoEnHoja, useFotoLocal } from './FotoEnHoja';
import { AvisoBorrador, useBorrador } from './borrador';
import { useErrores } from './errores';
import CampoTextoDictado from './Dictado';
import { CompartirAlGuardar, useCompartir } from './Compartir';
import { ahoraServidorISO } from '../../utils/seguimientoCampo';
import type { FotoTomada } from './PantallaViaje';

/**
 * Hoja de la marcación periódica: «¿La carga y los sellos se ven intactos?» es obligatoria. Con «No» la foto y el
 * texto pasan a ser obligatorios (el servidor también lo exige). La ubicación se toma sola al enviar.
 */
export default function HojaMarcacion({ onClose, onGuardar, onError }: {
  onClose: () => void;
  onGuardar: (dato: { intacta: boolean; texto: string }, foto: FotoTomada | null) => Promise<boolean>;
  onError: (m: string) => void;
}) {
  const control = useBorrador<{ intacta: '' | 'si' | 'no'; texto: string }>('marcacion', { intacta: '', texto: '' });
  const { intacta, texto } = control.valor;
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  const { foto, poner } = useFotoLocal();
  const comp = useCompartir();

  const alterada = intacta === 'no';
  const falta: string[] = [];
  if (!intacta) falta.push('si la carga y los sellos se ven intactos');
  if (alterada && !foto) falta.push('la foto');
  if (alterada && !texto.trim()) falta.push('contar qué encontraste');

  async function enviar() {
    const fallos = [];
    if (!intacta) fallos.push({ id: 'marca-intacta', mensaje: 'Indica si la carga y los sellos se ven intactos.' });
    if (alterada && !texto.trim()) fallos.push({ id: 'marca-texto', mensaje: 'Cuenta qué encontraste en la carga.' });
    if (alterada && !foto) fallos.push({ id: 'marca-foto', mensaje: 'Toma una foto de lo que encontraste.' });
    if (fallos.length) { fallar(fallos); return; }
    // Se comparte en este mismo toque (el navegador no deja después de un «await»); el guardado sigue su camino.
    comp.compartir({
      titulo: 'Marcación', hora: ahoraServidorISO(), alerta: alterada,
      resumen: `Carga y sellos intactos: ${alterada ? 'No' : 'Sí'}`,
      detalles: [{ etiqueta: 'Comentario', valor: texto }], foto: foto?.foto,
    });
    setGuardando(true);
    try { if (await onGuardar({ intacta: !alterada, texto: texto.trim() }, foto)) control.terminar(); } finally { setGuardando(false); }
  }

  return (
    <Hoja titulo="Marcación" onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="marca-intacta" etiqueta="¿La carga y los sellos se ven intactos?" obligatorio error={errores['marca-intacta']}>
        <div className="cp-opciones" role="group" aria-label="¿La carga y los sellos se ven intactos?" id="marca-intacta" tabIndex={-1}>
          <button type="button" className="cp-opcion" aria-pressed={intacta === 'si'} onClick={() => { control.poner({ intacta: 'si' }); limpiar('marca-intacta'); }}>Sí</button>
          <button type="button" className="cp-opcion cp-opcion--no" aria-pressed={intacta === 'no'} onClick={() => { control.poner({ intacta: 'no' }); limpiar('marca-intacta'); }}>No</button>
        </div>
      </Campo>
      {alterada && (
        <div className="cp-msg cp-msg--aviso" role="status">Operaciones recibirá una alarma. Cuenta qué viste y toma una foto.</div>
      )}
      <Campo id="marca-texto" etiqueta="Comentario" obligatorio={alterada} error={errores['marca-texto']}>
        <CampoTextoDictado id="marca-texto" multiline value={texto} onChange={(t) => { control.poner({ texto: t }); limpiar('marca-texto'); }} maxLength={500} placeholder={alterada ? 'Ej: El sello del contenedor está roto' : 'Ej: Todo en orden, sin novedades'} invalido={!!errores['marca-texto']} />
      </Campo>
      <FotoEnHoja id="marca-foto" etiqueta="Foto" obligatoria={alterada} foto={foto} onFoto={(f) => { poner(f); limpiar('marca-foto'); }} onError={onError} error={errores['marca-foto']} texto="Tomar foto" />
      <CompartirAlGuardar control={comp} />
      <p className="cp-campo-ayuda" style={{ margin: 0 }}>La hora y la ubicación se guardan solas al enviar.</p>
      <button type="button" className="cp-btn cp-btn--ok" disabled={guardando || falta.length > 0} onClick={() => { void enviar(); }}>
        <CheckCircle2 size={26} /> {guardando ? 'Guardando...' : 'Enviar marcación'}
      </button>
      {falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para guardar falta: {falta.join(', ')}.</p>}
    </Hoja>
  );
}

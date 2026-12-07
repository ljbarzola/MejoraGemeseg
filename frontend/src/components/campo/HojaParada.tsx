import { useState } from 'react';
import { Send } from 'lucide-react';
import Hoja from './Hoja';
import Campo, { Req } from './Campo';
import { FotoEnHoja, useFotoLocal } from './FotoEnHoja';
import { AvisoBorrador, useBorrador } from './borrador';
import { useErrores } from './errores';
import CampoTextoDictado from './Dictado';
import { CompartirAlGuardar, useCompartir } from './Compartir';
import { ahoraServidorISO } from '../../utils/seguimientoCampo';
import type { FotoTomada } from './PantallaViaje';

const OTRO = '__otro__';
const MAX_MOTIVO = 80;

/**
 * Hoja de una parada: el motivo (de la lista de la empresa o «Otro» con texto libre) y si Operaciones la autorizó
 * son obligatorios. Una parada que NO estaba autorizada le llega a Operaciones como alarma.
 */
export default function HojaParada({ motivos, onClose, onGuardar, onError }: {
  motivos: string[];
  onClose: () => void;
  onGuardar: (dato: { motivo: string; autorizada: boolean; texto: string }, foto: FotoTomada | null) => Promise<boolean>;
  onError: (m: string) => void;
}) {
  const control = useBorrador<{ motivo: string; otro: string; autorizada: '' | 'si' | 'no'; texto: string }>('parada', { motivo: '', otro: '', autorizada: '', texto: '' });
  const { otro, autorizada, texto } = control.valor;
  // Un motivo recuperado de un borrador que ya no está en la lista de la empresa se vuelve a elegir.
  const motivo = control.valor.motivo === OTRO || motivos.includes(control.valor.motivo) ? control.valor.motivo : '';
  const { errores, limpiar, fallar } = useErrores();
  const [guardando, setGuardando] = useState(false);
  const { foto, poner } = useFotoLocal();
  const comp = useCompartir();

  const motivoFinal = (motivo === OTRO ? otro : motivo).trim().slice(0, MAX_MOTIVO);
  const falta: string[] = [];
  if (!motivo) falta.push('el motivo');
  else if (motivo === OTRO && !otro.trim()) falta.push('escribir el motivo');
  if (!autorizada) falta.push('si estaba autorizada');

  async function enviar() {
    const fallos = [];
    if (!motivo) fallos.push({ id: 'parada-motivo', mensaje: 'Elige por qué se detuvieron.' });
    else if (motivo === OTRO && !otro.trim()) fallos.push({ id: 'parada-otro', mensaje: 'Escribe el motivo.' });
    if (!autorizada) fallos.push({ id: 'parada-autorizada', mensaje: 'Indica si Operaciones autorizó esta parada.' });
    if (fallos.length) { fallar(fallos); return; }
    // Se comparte en este mismo toque (el navegador no deja después de un «await»); el guardado sigue su camino.
    comp.compartir({
      titulo: 'Parada', hora: ahoraServidorISO(), alerta: autorizada === 'no', resumen: motivoFinal,
      detalles: [{ etiqueta: 'Autorizada por Operaciones', valor: autorizada === 'si' ? 'Sí' : 'No' }, { etiqueta: 'Detalle', valor: texto }], foto: foto?.foto,
    });
    setGuardando(true);
    try { if (await onGuardar({ motivo: motivoFinal, autorizada: autorizada === 'si', texto: texto.trim() }, foto)) control.terminar(); } finally { setGuardando(false); }
  }

  return (
    <Hoja titulo="Parada" onClose={onClose} bloqueada={guardando}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      <Campo id="parada-motivo" etiqueta="¿Por qué se detuvieron?" obligatorio error={errores['parada-motivo']}>
        <div className="cp-opciones" role="group" aria-label="Motivo de la parada" id="parada-motivo" tabIndex={-1}>
          {[...motivos, OTRO].map((m) => (
            <button key={m} type="button" className="cp-opcion" aria-pressed={motivo === m} onClick={() => { control.poner({ motivo: m }); limpiar('parada-motivo'); }}>{m === OTRO ? 'Otro' : m}</button>
          ))}
        </div>
      </Campo>
      {motivo === OTRO && (
        <Campo id="parada-otro" etiqueta="¿Cuál fue el motivo?" obligatorio error={errores['parada-otro']}>
          <CampoTextoDictado id="parada-otro" value={otro} onChange={(t) => { control.poner({ otro: t }); limpiar('parada-otro'); }} maxLength={MAX_MOTIVO} placeholder="Ej: Cambio de llanta" invalido={!!errores['parada-otro']} />
        </Campo>
      )}
      <Campo id="parada-autorizada" etiqueta="¿Estaba autorizada por Operaciones?" obligatorio error={errores['parada-autorizada']}>
        <div className="cp-opciones" role="group" aria-label="¿Estaba autorizada por Operaciones?" id="parada-autorizada" tabIndex={-1}>
          <button type="button" className="cp-opcion" aria-pressed={autorizada === 'si'} onClick={() => { control.poner({ autorizada: 'si' }); limpiar('parada-autorizada'); }}>Sí</button>
          <button type="button" className="cp-opcion cp-opcion--no" aria-pressed={autorizada === 'no'} onClick={() => { control.poner({ autorizada: 'no' }); limpiar('parada-autorizada'); }}>No</button>
        </div>
      </Campo>
      {autorizada === 'no' && (
        <div className="cp-msg cp-msg--aviso" role="status">Operaciones recibirá una alarma de parada no autorizada.</div>
      )}
      <Campo id="parada-texto" etiqueta="Detalle">
        <CampoTextoDictado id="parada-texto" multiline value={texto} onChange={(t) => control.poner({ texto: t })} maxLength={500} placeholder="Ej: Tanqueo de 10 minutos en la gasolinera del km 52" />
      </Campo>
      <FotoEnHoja etiqueta="Foto" foto={foto} onFoto={poner} onError={onError} texto="Tomar foto" />
      <CompartirAlGuardar control={comp} />
      <p className="cp-campo-ayuda" style={{ margin: 0 }}>La hora y la ubicación se guardan solas al enviar.</p>
      <button type="button" className="cp-btn cp-btn--primario" disabled={guardando || falta.length > 0} onClick={() => { void enviar(); }}>
        <Send size={22} /> {guardando ? 'Enviando...' : 'Enviar parada'}
      </button>
      {falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para guardar falta: {falta.join(' y ')}.</p>}
    </Hoja>
  );
}

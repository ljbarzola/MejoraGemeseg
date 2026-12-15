import { useEffect, useState } from 'react';
import { AlarmClock } from 'lucide-react';
import { getConfigInicio, guardarConfigInicio } from '../../../services/custodiaCobro.service';
import ErrorBanner from '../../common/ErrorBanner';
import { mensajeDeError } from '../ClienteSelect';
import BloqueConfig from './BloqueConfig';

/**
 * Fase 2 (2026-12-15): cuánto se espera después de la hora programada antes de avisar «Custodia sin iniciar» (y cada
 * cuánto se repite el aviso), y con cuántos minutos de anticipación aparece un viaje en «Por salir» de Monitoreo.
 */
export default function InicioConfig({ soloLectura }: { soloLectura: boolean }) {
  const [sin, setSin] = useState('10');
  const [por, setPor] = useState('30');
  const [orig, setOrig] = useState({ sin: '10', por: '30' });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  useEffect(() => {
    getConfigInicio().then((c) => {
      setSin(String(c.sinIniciarMin)); setPor(String(c.porSalirMin));
      setOrig({ sin: String(c.sinIniciarMin), por: String(c.porSalirMin) });
    }).catch(() => setError('No se pudo leer esta configuración. Recarga la pantalla.'));
  }, []);

  const okSin = /^\d+$/.test(sin) && Number(sin) >= 1 && Number(sin) <= 120;
  const okPor = /^\d+$/.test(por) && Number(por) >= 5 && Number(por) <= 240;
  const cambio = sin !== orig.sin || por !== orig.por;

  async function guardar() {
    setError(''); setAviso(''); setGuardando(true);
    try {
      const c = await guardarConfigInicio({ sinIniciarMin: Number(sin), porSalirMin: Number(por) });
      setOrig({ sin: String(c.sinIniciarMin), por: String(c.porSalirMin) });
      setAviso('Guardado.');
    } catch (e) {
      setError(mensajeDeError(e, 'No se pudo guardar. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <BloqueConfig
      id="inicio" titulo="Inicio de la custodia" icono={AlarmClock}
      descripcion="Si a la hora programada nadie inició el viaje, arranca solo con la primera foto de salida del vehículo. Si pasan estos minutos sin inicio ni foto, Monitoreo recibe la alerta «Custodia sin iniciar» (con sirena) y se repite cada tantos minutos hasta que alguien la atienda o el viaje se inicie."
    >
      <ErrorBanner mensaje={error} />
      <div className="seguimiento-fila">
        <div className="form-group">
          <label htmlFor="ini-sin">Avisar «sin iniciar» a los *</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input id="ini-sin" type="number" min={1} max={120} step={1} value={sin} disabled={soloLectura} onChange={(e) => { setSin(e.target.value); setAviso(''); }} style={{ width: 110, ...(okSin ? {} : { borderColor: '#e53e3e' }) }} aria-invalid={!okSin} />
            <span style={{ fontSize: '0.82rem', color: '#718096' }}>minutos</span>
          </div>
          {okSin ? <span className="seguimiento-ayuda">Después de la hora programada, y se repite con el mismo intervalo. Por defecto 10.</span> : <span className="field-error" role="alert">Escribe un número entero entre 1 y 120.</span>}
        </div>
        <div className="form-group">
          <label htmlFor="ini-por">Mostrar en «Por salir» desde *</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input id="ini-por" type="number" min={5} max={240} step={1} value={por} disabled={soloLectura} onChange={(e) => { setPor(e.target.value); setAviso(''); }} style={{ width: 110, ...(okPor ? {} : { borderColor: '#e53e3e' }) }} aria-invalid={!okPor} />
            <span style={{ fontSize: '0.82rem', color: '#718096' }}>minutos antes</span>
          </div>
          {okPor ? <span className="seguimiento-ayuda">La consola ve el viaje y lo puede iniciar desde estos minutos antes. Por defecto 30.</span> : <span className="field-error" role="alert">Escribe un número entero entre 5 y 240.</span>}
        </div>
      </div>
      {!soloLectura && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" className="auth-btn" disabled={!cambio || guardando || !okSin || !okPor} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          {aviso && !cambio && <span style={{ fontSize: '0.82rem', color: '#276749' }}>{aviso}</span>}
        </div>
      )}
    </BloqueConfig>
  );
}

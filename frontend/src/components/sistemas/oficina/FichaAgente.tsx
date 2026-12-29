import { Link } from 'react-router-dom';
import EnlaceModulo from '../../common/EnlaceModulo';
import type { AgenteOficina } from '../../../types/agent';
import { ESTADOS } from './Personita';
import { usePuedeIr } from '../../../hooks/usePuedeIr';

const numero = (n: number) => n.toLocaleString('es-EC');

/** Dólares estimados: 2 decimales desde $1; 4 si es menos (las llamadas de IA cuestan centavos). */
export function usd(v: number): string {
  const dec = v >= 1 || v === 0 ? 2 : 4;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function hace(iso: string | null): string {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ${m % 60} min`;
  const d = Math.floor(h / 24);
  return `${d} d ${h % 24} h`;
}

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
const fechaHora = (iso: string) => new Date(iso).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' });
const duracion = (ms: number | null) => (ms === null ? '—' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

/**
 * Ficha de solo lectura de un agente (panel lateral fijo). Mismo diseño que el monitor local; aquí se suman
 * las cifras de uso y el costo estimado. El enlace al historial solo viene si la persona puede ver contenido.
 */
export default function FichaAgente({ agente }: { agente: AgenteOficina | null }) {
  const puedeIr = usePuedeIr();
  if (!agente) {
    return (
      <aside className="of-ficha" aria-live="polite">
        <p className="of-ficha-vacia">Haz clic en un agente para ver su ficha.</p>
      </aside>
    );
  }
  const est = ESTADOS[agente.estado];
  const ult = agente.ultima;

  let costo: string;
  if (agente.mes.costoUsd !== null) costo = usd(agente.mes.costoUsd);
  else if (agente.mes.llamadas === 0) costo = '—';
  else costo = `Falta el precio de ${agente.modelo ?? 'este modelo'}`;

  return (
    <aside className="of-ficha" aria-live="polite" aria-label={`Ficha de ${agente.nombre}`}>
      <div className="of-ficha-cab">
        <strong>{agente.nombre}</strong>
        <span className="of-estado" style={{ color: est.color, borderColor: est.color }}>{est.texto}</span>
      </div>
      <p className="of-ficha-area">{agente.area}</p>
      <p className="of-ficha-tarea">{agente.haciendo ?? 'Sin actividad reciente'}</p>

      <dl className="of-ficha-datos">
        <div><dt>Desde</dt><dd>{agente.desde ? `${hora(agente.desde)} (hace ${hace(agente.desde)})` : '—'}</dd></div>
        <div><dt>Modelo</dt><dd>{agente.modelo ?? '—'}</dd></div>
      </dl>

      <p className="of-ficha-sub">Hoy</p>
      <dl className="of-ficha-datos">
        <div><dt>Llamadas</dt><dd>{numero(agente.hoy.llamadas)}</dd></div>
        <div><dt>Errores</dt><dd className={agente.hoy.errores > 0 ? 'of-malo' : undefined}>{numero(agente.hoy.errores)}</dd></div>
      </dl>

      <p className="of-ficha-sub">Últimos 30 días</p>
      <dl className="of-ficha-datos">
        <div><dt>Llamadas</dt><dd>{numero(agente.mes.llamadas)}</dd></div>
        <div><dt>Errores</dt><dd className={agente.mes.errores > 0 ? 'of-malo' : undefined}>{numero(agente.mes.errores)}</dd></div>
        <div><dt>Tokens de entrada</dt><dd>{numero(agente.mes.tokensEntrada)}</dd></div>
        <div><dt>Tokens de salida</dt><dd>{numero(agente.mes.tokensSalida)}</dd></div>
        {agente.mes.unidades > 0 && <div><dt>Imágenes o videos</dt><dd>{numero(agente.mes.unidades)}</dd></div>}
        <div><dt>Costo estimado</dt><dd>{costo}</dd></div>
      </dl>

      <p className="of-ficha-sub">Última llamada</p>
      {ult ? (
        <dl className="of-ficha-datos">
          <div><dt>Acción</dt><dd>{ult.accion}</dd></div>
          <div><dt>Hora</dt><dd>{fechaHora(ult.inicio)}</dd></div>
          <div><dt>Duración</dt><dd>{duracion(ult.duracionMs)}</dd></div>
          <div><dt>Resultado</dt><dd className={ult.ok ? undefined : 'of-malo'}>{ult.ok ? 'Bien' : ult.error || 'Falló'}</dd></div>
        </dl>
      ) : (
        <p className="of-ficha-vacia">Todavía no ha hecho ninguna llamada.</p>
      )}

      {agente.esperando && (
        <div className="of-ficha-espera">
          <p className="of-ficha-sub" style={{ margin: 0 }}>Te espera</p>
          <p style={{ margin: '4px 0 6px' }}>{agente.esperando.texto}</p>
          <EnlaceModulo to={agente.esperando.enlace} className="enlace-tabla">Abrir</EnlaceModulo>
        </div>
      )}

      {agente.enlaceDetalle && puedeIr(agente.enlaceDetalle) && (
        <div className="of-ficha-pie">
          <Link to={agente.enlaceDetalle} className="btn-secondary of-ficha-enlace">Ver historial</Link>
        </div>
      )}
    </aside>
  );
}

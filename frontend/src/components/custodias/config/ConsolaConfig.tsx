import { useCallback, useEffect, useState } from 'react';
import { MonitorCheck } from 'lucide-react';
import { getConsolaCustodias, guardarConsolaCustodias, type PersonaConsola } from '../../../services/custodia.service';
import ErrorBanner from '../../common/ErrorBanner';
import BloqueConfig from './BloqueConfig';
import { mensajeDeError } from '../ClienteSelect';
import '../../common/controlesPropios.css';

/**
 * Bloque «Personal de consola» de la pestaña Seguimiento (M-086). La consola es quien vigila Monitoreo: da seguimiento,
 * atiende las alertas y marca la salida de un viaje, pero NO edita ni programa viajes. Se resuelve con los permisos de
 * siempre: la persona necesita «Ver» en Custodias y aquí se la marca como consola. Quien tiene «Escribir» en Custodias
 * ya puede hacer todo eso sin estar marcada.
 */
export default function ConsolaConfig({ soloLectura }: { soloLectura: boolean }) {
  const [personas, setPersonas] = useState<PersonaConsola[] | null>(null);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const cargar = useCallback(async () => {
    setError('');
    try {
      const r = await getConsolaCustodias();
      setPersonas(r.usuarios);
      setMarcadas(new Set(r.usuarios.filter((u) => u.esConsola).map((u) => u.id)));
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo cargar la lista de personas. Inténtalo de nuevo.'));
    }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const original = new Set((personas ?? []).filter((u) => u.esConsola).map((u) => u.id));
  const cambio = marcadas.size !== original.size || [...marcadas].some((id) => !original.has(id));

  function alternar(id: number) {
    setAviso('');
    setMarcadas((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function guardar() {
    setError('');
    setAviso('');
    setGuardando(true);
    try {
      const r = await guardarConsolaCustodias([...marcadas]);
      setPersonas(r.usuarios);
      setMarcadas(new Set(r.usuarios.filter((u) => u.esConsola).map((u) => u.id)));
      setAviso('Cambios guardados.');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudieron guardar los cambios. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <BloqueConfig
      id="consola" titulo="Personal de consola" icono={MonitorCheck}
      descripcion="La consola vigila Monitoreo: da seguimiento a los viajes, atiende las alertas y marca la salida, pero no edita ni programa viajes. Marca aquí a quien cumple ese papel; necesita tener «Ver» en Custodias (en Permisos usuarios). Quien ya tiene «Escribir» en Custodias hace todo eso sin estar marcado."
    >
      <ErrorBanner mensaje={error} />
      {personas === null && !error && <div className="loading-state">Cargando personas...</div>}
      {personas !== null && personas.length === 0 && (
        <div className="empty-state"><div>No hay personas con acceso a Custodias en tu empresa.</div></div>
      )}
      {personas !== null && personas.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8, marginBottom: 14 }}>
          {personas.map((p) => (
            <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', border: '1px solid var(--borde-input, #cbd5e0)', borderRadius: 10, background: marcadas.has(p.id) ? '#ebf4ff' : '#fff', cursor: soloLectura ? 'default' : 'pointer' }}>
              <input type="checkbox" className="chk-propio" checked={marcadas.has(p.id)} disabled={soloLectura} onChange={() => alternar(p.id)} aria-label={`${p.nombre} es consola`} />
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '0.86rem', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nombre}</span>
                <span style={{ display: 'block', fontSize: '0.74rem', color: '#718096', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.correo}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {!soloLectura && personas !== null && personas.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" className="auth-btn" disabled={!cambio || guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar'}</button>
          {aviso && !cambio && <span style={{ fontSize: '0.82rem', color: '#276749' }}>{aviso}</span>}
        </div>
      )}
    </BloqueConfig>
  );
}

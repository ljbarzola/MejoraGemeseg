import { useEffect, useState } from 'react';
import ErrorBanner from '../../common/ErrorBanner';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { getHistorialPuestos, type FilaHistorialPuesto } from '../../../services/padron.service';
import { diaLegible, duracionLegible } from './fechas';

/**
 * «Historial de puestos» de la ficha (2026-12-14): todos los puestos en que estuvo la persona, con entidad, contrato, puesto, desde,
 * hasta y cuánto tiempo. Es aparte de su fecha de ingreso a la empresa. Solo lectura; se recarga cuando cambia `refresco`
 * (al asignar o quitar un puesto en el bloque de arriba). «aprox.»: la fecha de entrada se dedujo de sus horarios (asignaciones anteriores).
 */
export default function HistorialPuestosBloque({ personaId, refresco }: { personaId: number; refresco: number }) {
  const [filas, setFilas] = useState<FilaHistorialPuesto[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    setError('');
    getHistorialPuestos(personaId)
      .then((f) => { if (vivo) setFilas(f); })
      .catch((err) => { if (vivo) { setFilas([]); setError(mensajeDeError(err, 'No se pudo cargar el historial de puestos.')); } });
    return () => { vivo = false; };
  }, [personaId, refresco]);

  return (
    <div className="form-group ficha-ancho" data-testid="ficha-historial-puestos">
      <strong style={{ fontSize: '0.85rem', color: 'var(--azul-oscuro)', display: 'block', marginBottom: 6 }}>
        Historial de puestos {filas && filas.length > 0 && <span style={{ color: '#718096', fontWeight: 600 }}>({filas.length})</span>}
      </strong>
      <ErrorBanner mensaje={error} />
      {filas === null ? (
        <div className="loading-state">Cargando historial...</div>
      ) : filas.length === 0 ? (
        !error && <p className="ficha-asignacion-vacia" style={{ margin: 0 }}>Todavía no estuvo en ningún puesto. Cada puesto que se le asigne o quite quedará aquí.</p>
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table">
            <thead>
              <tr><th>Entidad</th><th>Contrato</th><th>Puesto</th><th>Desde</th><th>Hasta</th><th>Tiempo</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id}>
                  <td><span className="truncate" title={f.entidad}>{f.entidad}</span></td>
                  <td><span className="truncate" title={f.contrato}>{f.contrato}</span></td>
                  <td><span className="truncate" title={f.puesto}>{f.puesto}</span></td>
                  <td title={f.desdeAproximado ? 'Fecha aproximada: se dedujo de sus horarios' : undefined}>
                    {diaLegible(f.desde)}{f.desdeAproximado && <span style={{ color: '#718096', fontSize: '0.72rem' }}> aprox.</span>}
                  </td>
                  <td>{f.hasta ? diaLegible(f.hasta) : <span style={{ color: '#2f855a', fontWeight: 600 }}>Sigue</span>}</td>
                  <td>{duracionLegible(f.desde, f.hasta)}{f.desdeAproximado && <span style={{ color: '#718096', fontSize: '0.72rem' }}> aprox.</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import { getContratosDeEntidad, type ContratoVigencia } from '../../../services/entidades.service';
import { estadoDeContrato } from '../../../utils/estadoContrato';
import { formatoDia } from '../../../components/ventas/dashboard/DashboardBits';
import { mensajeError } from '../../../utils/entregasCp';

/** Fechas de inicio y fin de los contratos de la entidad, SOLO LECTURA (se cambian en el contrato). Sin montos. */
export default function ContratosVigencia({ entidadId }: { entidadId: number }) {
  const [contratos, setContratos] = useState<ContratoVigencia[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getContratosDeEntidad(entidadId)
      .then((c) => setContratos(Array.isArray(c) ? c : []))
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar las fechas de los contratos.')); });
  }, [entidadId]);

  return (
    <div style={{ border: '1px solid #dfe3ea', borderRadius: 14, background: '#f8fafc', padding: '12px 14px', marginTop: 12 }}>
      <div style={{ fontWeight: 800, color: 'var(--azul-oscuro)', fontSize: '0.9rem' }}>
        Contratos <span style={{ fontWeight: 400, color: '#718096', fontSize: '0.8rem' }}>· solo consulta, las fechas se cambian en el contrato</span>
      </div>
      {error ? <p className="field-error" style={{ margin: '6px 0 0' }}>{error}</p>
        : contratos === null ? <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: '#718096' }}>Cargando…</p>
          : contratos.length === 0 ? <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: '#718096' }}>Esta entidad todavía no tiene contratos.</p>
            : (
              <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, maxHeight: 160, overflowY: 'auto' }}>
                {contratos.map((c) => {
                  const estado = estadoDeContrato(c);
                  const sinFechas = /^POR COMPLETAR/i.test(c.numero.trim()) || /fechas provisionales/i.test(c.objeto ?? '');
                  return (
                    <li key={c.id} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', padding: '5px 0', borderTop: '1px solid #edf2f7', fontSize: '0.82rem' }}>
                      <span style={{ minWidth: 0 }}>
                        <b className="truncate" style={{ display: 'block' }} title={c.numero}>{c.numero}</b>
                        <span style={{ color: '#4a5568' }}>{sinFechas ? 'Sin fechas, por completar' : `Inicio ${formatoDia(c.fechaInicio)} · Fin ${formatoDia(c.fechaFin)}`}</span>
                      </span>
                      <span className="status-badge" style={{ background: estado.bg, color: estado.fg }}>{estado.texto}</span>
                    </li>
                  );
                })}
              </ul>
            )}
    </div>
  );
}

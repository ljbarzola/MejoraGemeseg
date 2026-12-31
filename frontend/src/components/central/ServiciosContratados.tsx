import { fechaCorta } from '../../utils/central';
import type { ContratoCuenta } from '../../types/central';

const ESTADO: Record<string, { texto: string; clase: string }> = {
  VIGENTE: { texto: 'Vigente', clase: 'activa' },
  POR_VENCER: { texto: 'Por vencer', clase: 'porvencer' },
  POR_INICIAR: { texto: 'Por iniciar', clase: 'baja' },
  VENCIDO: { texto: 'Vencido', clase: 'vencido' },
};

/** Lo que el cliente tiene contratado, leído de Ventas → Contratos (aquí no se edita). */
export default function ServiciosContratados({ contratos, conCliente }: { contratos: ContratoCuenta[]; conCliente: boolean }) {
  if (!conCliente) return <p className="central-vacio">Enlaza la cuenta con un cliente del Directorio para ver sus servicios.</p>;
  if (contratos.length === 0) return <p className="central-vacio">Este cliente no tiene contratos de servicio activos en Ventas → Contratos.</p>;
  return (
    <ul className="central-servicios">
      {contratos.map((c) => (
        <li key={c.id}>
          <span><strong>{c.servicios.join(', ') || c.titulo || 'Contrato sin servicios registrados'}</strong>
            <small>{c.hasta ? `Hasta el ${fechaCorta(c.hasta)}` : 'Sin fecha de fin'}</small></span>
          <span className={`status-badge central-cuenta--${ESTADO[c.estado]?.clase ?? 'baja'}`}>{ESTADO[c.estado]?.texto ?? c.estado}</span>
        </li>
      ))}
    </ul>
  );
}

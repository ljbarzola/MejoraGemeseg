import { Link } from 'react-router-dom';
import { TrendingUp } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import '../../styles/evolucion.css';

/**
 * Botón pequeño «Evolución mes a mes» que lleva a los gráficos históricos de un módulo (`/gerencia/<modulo>`).
 * Solo se pinta a quien tiene el módulo Gerencia. Para montar en la cabecera de cualquier módulo.
 */
export default function EvolucionEnlace({ modulo }: { modulo: string }) {
  const { canView, loading } = usePerm();
  if (loading || !canView('GERENCIA')) return null;
  return (
    <Link to={`/gerencia/${modulo}`} className="btn-secondary evo-enlace" title="Ver cómo ha ido creciendo, mes a mes">
      <TrendingUp size={16} aria-hidden="true" /> Evolución mes a mes
    </Link>
  );
}

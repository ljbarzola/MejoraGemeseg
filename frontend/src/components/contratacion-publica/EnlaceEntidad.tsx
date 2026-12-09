import { useNavigate } from 'react-router-dom';
import { usePerm } from '../../contexts/PermissionsContext';

/**
 * Nombre de una entidad que abre su Resumen (2026-12-09). Se usa donde se muestra la entidad de un contrato.
 * El Resumen es de Contratación Pública: quien no tiene acceso a ese módulo ve el nombre como texto, no un enlace roto.
 * Dentro de una fila clicable no dispara también el clic de la fila.
 */
export default function EnlaceEntidad({ entidadId, nombre, enLinea }: { entidadId?: number | null; nombre?: string | null; enLinea?: boolean }) {
  const navigate = useNavigate();
  const { canView } = usePerm();
  const texto = nombre || '—';
  const clase = enLinea ? '' : ' truncate';
  if (!entidadId || !nombre || !canView('CONTRATACION_PUBLICA')) return <span className={clase.trim()} title={texto}>{texto}</span>;
  const ruta = `/contratacion-publica/entidades/${entidadId}`;
  return (
    <a
      className={`enlace-entidad${clase}`}
      href={ruta}
      title={`Abrir el resumen de ${nombre}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(ruta); }}
    >
      {nombre}
    </a>
  );
}

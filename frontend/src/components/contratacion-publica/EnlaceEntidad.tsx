import { useLocation, useNavigate } from 'react-router-dom';
import { usePerm } from '../../contexts/PermissionsContext';

/**
 * Nombre de una entidad. En Contratación Pública abre su Resumen; en Operaciones NO saca a la persona del módulo
 * (decisión de Leidy, 2026-12-29: cada módulo es de gente distinta): abre los contratos de esa entidad en Operaciones.
 * Sin permiso para ese destino se ve como texto, no como un enlace roto.
 * Dentro de una fila clicable no dispara también el clic de la fila.
 */
export default function EnlaceEntidad({ entidadId, nombre, enLinea }: { entidadId?: number | null; nombre?: string | null; enLinea?: boolean }) {
  const navigate = useNavigate();
  const { canView } = usePerm();
  const enOperaciones = useLocation().pathname.startsWith('/operaciones');
  const texto = nombre || '—';
  const clase = enLinea ? '' : ' truncate';
  if (!entidadId || !nombre || !canView(enOperaciones ? 'OPERACIONES' : 'CONTRATACION_PUBLICA')) return <span className={clase.trim()} title={texto}>{texto}</span>;
  const ruta = enOperaciones ? `/operaciones/contratos?entidad=${entidadId}` : `/contratacion-publica/entidades/${entidadId}`;
  return (
    <a
      className={`enlace-entidad${clase}`}
      href={ruta}
      title={enOperaciones ? `Ver los contratos de ${nombre}` : `Abrir el resumen de ${nombre}`}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate(ruta, { state: { volverA: window.location.pathname + window.location.search } }); }}
    >
      {nombre}
    </a>
  );
}

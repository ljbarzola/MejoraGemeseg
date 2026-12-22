import type { ReactNode } from 'react';
import PageHeader from '../common/PageHeader';
import { useEscCierraVentanas } from './useEscCierraVentanas';
import './rrhh-pantallas.css';

/**
 * Encabezado de TODA pantalla de Recursos Humanos (2026-10-30): el <PageHeader> estándar con
 * «Recursos Humanos» siempre como módulo, el título, una frase que dice para qué sirve la pantalla y
 * los botones al pie a la derecha en este orden: secundarios primero y, al final, el principal
 * (`auth-btn`). Criterio de los botones (2026-12-22): UNA sola acción principal (`auth-btn`, con texto, al final); lo de uso
 * diario con texto e icono (`btn-secondary`, máximo dos); y todo lo demás (configuración, carga masiva, ayuda poco usada) junto
 * en un solo menú «Más acciones» / «Configurar» (RowActionsMenu con `boton` y `grupo`). Nunca botones sueltos solo con icono.
 * Misma idea que CPPageHeader (Contratación Pública) y VentasPageHeader.
 */
export default function RrhhPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  useEscCierraVentanas();
  // `rrhh-marca` (sin tamaño) le dice a rrhh-pantallas.css que esta pantalla es de RRHH y deja espacio libre abajo.
  return (
    <>
      <span className="rrhh-marca" aria-hidden="true" style={{ display: 'none' }} />
      <PageHeader eyebrow="Recursos Humanos" title={title} description={description} actions={actions} />
    </>
  );
}

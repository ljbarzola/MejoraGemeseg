import type { ReactNode } from 'react';
import PageHeader from '../common/PageHeader';
import OperacionesComoFunciona, { type PantallaOperaciones } from './OperacionesComoFunciona';
import { useValidacionPropia } from '../../hooks/useValidacionPropia';
import './operaciones-flotantes.css';

/**
 * Encabezado de TODA pantalla de Operaciones: el <PageHeader> estándar con «Operaciones» como módulo
 * y, en las pantallas principales, el botón «Cómo funciona» siempre primero. Las pantallas de detalle
 * (un contrato, un horario, una bitácora…) no llevan ayuda: no pasan `pantalla`. Los botones propios
 * van en este orden: secundarios y, al final, el principal (`auth-btn`).
 */
export default function OperacionesPageHeader({
  title,
  description,
  actions,
  pantalla,
  eyebrow = 'Operaciones',
}: {
  title: string;
  /** Módulo que se muestra arriba del título (los contratos también se ven desde Contratación Pública). */
  eyebrow?: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** Pantalla principal desde la que se abre la ayuda. Sin ella no hay botón «Cómo funciona». */
  pantalla?: PantallaOperaciones;
}) {
  // Los campos obligatorios de las ventanas de esta pantalla avisan con los mensajes de la app, no con la burbuja del navegador.
  useValidacionPropia();
  return (
    // `display: contents`: el envoltorio solo marca la página (ver operaciones-flotantes.css), no cambia el diseño.
    <div data-op-pagina={eyebrow === 'Operaciones' ? '' : undefined} style={{ display: 'contents' }}>
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={
          pantalla || actions ? (
            <>
              {pantalla && <OperacionesComoFunciona pantalla={pantalla} />}
              {actions}
            </>
          ) : undefined
        }
      />
    </div>
  );
}

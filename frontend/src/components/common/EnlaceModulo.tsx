import type { ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';
import { usePuedeIr } from '../../hooks/usePuedeIr';

type Props = Omit<LinkProps, 'to'> & {
  to: string;
  /** Qué se pinta a quien no tiene permiso del módulo de destino. Por defecto nada; pasar el texto si se necesita leerlo. */
  sinPermiso?: ReactNode;
};

/** `<Link>` hacia otro módulo que solo aparece a quien puede abrirlo. */
export default function EnlaceModulo({ to, sinPermiso = null, ...resto }: Props) {
  const puedeIr = usePuedeIr();
  return puedeIr(to) ? <Link to={to} {...resto} /> : <>{sinPermiso}</>;
}

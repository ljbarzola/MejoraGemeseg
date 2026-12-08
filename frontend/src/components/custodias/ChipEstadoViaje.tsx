import { Clock } from 'lucide-react';
import type { CSSProperties } from 'react';
import { etiquetaEstadoViaje, useAhoraMinuto } from '../../utils/estadoViaje';

interface Props {
  estado: string;
  fechaHoraSalida?: string | null;
  /** Una hora ya calculada (p. ej. la de la lista, que la renueva una sola vez para todas las filas). Si falta, el chip la renueva solo cada minuto. */
  ahora?: number;
  /** Tamaño mayor, para el detalle del viaje. */
  grande?: boolean;
  style?: CSSProperties;
}

/** La etiqueta del estado de un viaje: «Programado» (con «sale HH:MM» debajo en gris), «Listo para salir», «En camino» o «Llegó». */
export default function ChipEstadoViaje({ estado, fechaHoraSalida, ahora, grande = false, style }: Props) {
  if (ahora === undefined) return <ChipConReloj estado={estado} fechaHoraSalida={fechaHoraSalida} grande={grande} style={style} />;
  return <Chip estado={estado} fechaHoraSalida={fechaHoraSalida} ahora={ahora} grande={grande} style={style} />;
}

function ChipConReloj(p: Omit<Props, 'ahora'>) {
  return <Chip {...p} ahora={useAhoraMinuto()} />;
}

function Chip({ estado, fechaHoraSalida, ahora, grande, style }: Props & { ahora: number }) {
  const e = etiquetaEstadoViaje(estado, fechaHoraSalida, ahora);
  const programado = e.clave === 'PROGRAMADO';
  const chip = (
    <span
      className="status-badge"
      title={programado ? 'Programado: no suena ninguna alarma hasta que el custodio toque «Salimos» o se marque «Salió».' : undefined}
      style={{
        background: e.fondo,
        color: e.color,
        border: programado ? `1px solid ${e.color}` : '1px solid transparent',
        textTransform: 'none',
        letterSpacing: 0,
        fontSize: grande ? '0.74rem' : '0.72rem',
        // Una sola línea y compacta: «Programado · sale 13:51» no se parte dentro de la píldora.
        whiteSpace: 'nowrap',
        padding: '2px 8px',
        maxWidth: '100%',
        boxSizing: 'border-box',
        lineHeight: 1.25,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        ...style,
      }}
    >
      {programado && <Clock size={grande ? 13 : 12} aria-hidden style={{ flex: '0 0 auto' }} />}
      <span style={{ whiteSpace: 'nowrap' }}>{e.corto}</span>
    </span>
  );
  if (!e.detalle) return chip;
  // El estado va solo en la píldora y la hora de salida debajo, en texto pequeño gris.
  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, maxWidth: '100%' }}>
      {chip}
      <span style={{ fontSize: 12, lineHeight: 1.25, color: '#6b7280', whiteSpace: 'nowrap' }}>{e.detalle}</span>
    </span>
  );
}

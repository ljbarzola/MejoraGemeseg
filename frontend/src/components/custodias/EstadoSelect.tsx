import { useState } from 'react';
import { updateCustodiaEstado } from '../../services/custodia.service';
import { etiquetaEstadoViaje, useAhoraMinuto } from '../../utils/estadoViaje';
import Selector from '../common/Selector';

const VALORES = ['LISTO_PARA_CUSTODIAR', 'EN_CAMINO', 'LLEGO'];

interface Props {
  custodiaId: number;
  estadoActual: string;
  /** La hora de salida del viaje: con ella, el estado inicial se muestra como «Programado · sale HH:MM» o «Listo para salir». */
  fechaHoraSalida?: string | null;
  onUpdated?: () => void;
}

export default function EstadoSelect({ custodiaId, estadoActual, fechaHoraSalida, onUpdated }: Props) {
  const [loading, setLoading] = useState(false);
  const ahora = useAhoraMinuto();

  async function handleChange(nuevoEstado: string) {
    if (nuevoEstado === estadoActual) return;
    setLoading(true);
    try {
      await updateCustodiaEstado(custodiaId, nuevoEstado);
      onUpdated?.();
    } catch {
    } finally {
      setLoading(false);
    }
  }

  // Las etiquetas se calculan: el estado inicial es «Programado» o «Listo para salir» según la hora de salida.
  const estados = VALORES.map((value) => ({ value, ...etiquetaEstadoViaje(value, fechaHoraSalida, ahora) }));
  const current = estados.find((e) => e.value === estadoActual) || estados[0];

  return (
    <Selector
      value={estadoActual}
      onChange={(e) => handleChange(e.target.value)}
      disabled={loading}
      aria-label="Estado del viaje"
      style={{
        padding: '4px 8px',
        borderRadius: '6px',
        border: `2px solid ${current.color}40`,
        backgroundColor: current.fondo,
        color: current.color,
        fontSize: '0.72rem',
        fontWeight: 700,
        cursor: 'pointer',
        minWidth: '140px',
      }}
    >
      {estados.map((e) => (
        <option key={e.value} value={e.value}>{e.texto}</option>
      ))}
    </Selector>
  );
}

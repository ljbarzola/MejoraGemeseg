import { useState } from 'react';
import { Tarjeta } from '../ventas/dashboard/DashboardBits';
import LineaMensual from './LineaMensual';
import { useSerieMensual } from './useSerieMensual';

/** Una tarjeta del tablero con un gráfico mensual: pide su serie al servidor y se la pasa a `LineaMensual`. */
export default function GraficoEvolucion({ modulo, clave, titulo, className, mesesInicial = 12 }: {
  modulo: string; clave: string; titulo: string; className?: string; mesesInicial?: number;
}) {
  const [meses, setMeses] = useState(mesesInicial);
  const { datos, cargando, error, reintentar } = useSerieMensual(modulo, clave, meses);
  return (
    <Tarjeta titulo={datos?.titulo ?? titulo} hint={datos?.ayuda ?? undefined} className={className}>
      {error && !datos ? (
        <div className="evo-vacio" role="alert">{error} <button type="button" className="btn-secondary" onClick={reintentar}>Reintentar</button></div>
      ) : !datos ? (
        <div className="evo-vacio">Cargando…</div>
      ) : (
        <>
          {error && <div className="evo-error" role="alert">{error} <button type="button" className="btn-secondary" onClick={reintentar}>Reintentar</button></div>}
          <LineaMensual datos={datos} meses={meses} onMeses={setMeses} cargando={cargando} />
        </>
      )}
    </Tarjeta>
  );
}

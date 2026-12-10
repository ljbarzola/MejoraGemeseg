import { useState } from 'react';
import type { DashboardRrhh, FilaReparto } from '../../../services/padron.service';
import { BarraH, SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { Dona } from '../../ventas/dashboard/DashboardGraficos';
import RepartoPuestos from './RepartoPuestos';
import { botonPeq, mesLegible } from './util';
import './rrhh-dashboard.css';

const COLORES_AREA = ['#2b6cb0', '#6b46c1', '#a0aec0'];

/** Lo secundario de cada fila: ingresos y salidas del mes. */
const detalleFila = (f: FilaReparto) => `${f.activos} · +${f.ingresos} / −${f.salidas}`;

function Barras({ filas, color = '#2b6cb0', sinDatos, limite }: { filas: FilaReparto[]; color?: string; sinDatos: string; limite?: number }) {
  const [verTodos, setVerTodos] = useState(false);
  // Los más grandes primero; «Sin dato» siempre al final, para que no tape a los que sí tienen nombre.
  const ordenadas = [...filas].sort((a, b) => (a.etiqueta === 'Sin dato' ? 1 : b.etiqueta === 'Sin dato' ? -1 : b.activos - a.activos));
  if (ordenadas.length === 0 || ordenadas.every((f) => f.activos === 0 && f.ingresos === 0 && f.salidas === 0)) return <SinDatos texto={sinDatos} />;
  const visibles = limite && !verTodos ? ordenadas.slice(0, limite) : ordenadas;
  const max = Math.max(1, ...ordenadas.map((f) => f.activos));
  return (
    <>
      {visibles.map((f) => (
        <BarraH key={f.clave} etiqueta={f.etiqueta} valor={f.activos} max={max} color={color} detalle={detalleFila(f)} />
      ))}
      {limite && ordenadas.length > limite && (
        <button type="button" className="btn-secondary" style={{ ...botonPeq, marginTop: 4 }} onClick={() => setVerTodos((v) => !v)}>
          {verTodos ? `Ver solo los ${limite} primeros` : `Ver todos (${ordenadas.length})`}
        </button>
      )}
    </>
  );
}

/**
 * Pestaña «Reparto» (2026-12-10, decisión de Leidy): cómo está repartido el personal ASIGNADO a puestos (por sector,
 * provincia, tipo de turno y público/privado) y, solo si falta gente, la alerta «Puestos por cubrir». Debajo, el
 * personal activo al cierre del mes por área y por cargo.
 */
export default function RepartoTab({ data }: { data: DashboardRrhh }) {
  const mes = mesLegible(data.mes);
  const totalArea = data.porArea.reduce((s, f) => s + f.activos, 0);
  return (
    <div className="dash-pila rd">
      <RepartoPuestos
        extraFila1={
          <Tarjeta titulo="Personal por cargo" hint={`Activos al cierre de ${mes}; a la derecha, ingresos y salidas del mes.`}>
            <Barras filas={data.porCargo} limite={7} sinDatos="Sin personal activo." />
          </Tarjeta>
        }
        extraFila2={
          <Tarjeta titulo="Personal por área" hint={`Activos al cierre de ${mes}: seguridad frente a administrativo.`}>
            {totalArea === 0 ? (
              <SinDatos texto="Sin personal activo." />
            ) : (
              <Dona
                aria="Personal activo por área"
                centroValor={totalArea}
                centroTitulo="activos"
                segmentos={data.porArea.map((f, i) => ({ key: f.clave, etiqueta: f.etiqueta, valor: f.activos, color: COLORES_AREA[i % COLORES_AREA.length] }))}
              />
            )}
          </Tarjeta>
        }
      />
    </div>
  );
}

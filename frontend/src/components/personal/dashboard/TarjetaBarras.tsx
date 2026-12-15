import { useState } from 'react';
import type { TarjetaPerfil } from '../../../services/padron.service';
import { BarraH, SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { botonPeq } from './util';
import { TARJETAS_MULTIPLES, colorDeFila, pctDe } from './perfil';

/**
 * Una tarjeta de recuento del perfil del personal: barras de más a menos (o en su orden natural: rangos de edad y antigüedad)
 * con el número y el porcentaje al final. Cada fila es un botón que abre la lista de esas personas. «Sin dato» va siempre al
 * final y en gris: pulsarla muestra a quién le falta el dato.
 */
export default function TarjetaBarras({
  tarjeta, limite = 6, onAbrir,
}: { tarjeta: TarjetaPerfil; limite?: number; onAbrir: (clave: string, etiqueta: string, cantidad: number) => void }) {
  const [verTodos, setVerTodos] = useState(false);
  const multiple = TARJETAS_MULTIPLES.has(tarjeta.clave);
  const hay = tarjeta.filas.some((f) => f.cantidad > 0);
  const visibles = !verTodos && tarjeta.filas.length > limite ? tarjeta.filas.slice(0, limite) : tarjeta.filas;
  // Si «Sin dato» quedó fuera del corte, se agrega al final para que siempre se vea cuánta gente no tiene el dato.
  const sinDato = tarjeta.filas.find((f) => f.etiqueta === 'Sin dato');
  const conSinDato = sinDato && !visibles.includes(sinDato) ? [...visibles, sinDato] : visibles;
  const max = Math.max(1, ...tarjeta.filas.map((f) => f.cantidad));
  return (
    <Tarjeta titulo={tarjeta.titulo} hint={tarjeta.hint}>
      {!hay ? (
        <SinDatos texto="Sin personas con este filtro." />
      ) : (
        <>
          {conSinDato.map((f) => (
            <button
              key={f.etiqueta} type="button" className="rd-fila-btn"
              onClick={() => onAbrir(tarjeta.clave, f.etiqueta, f.cantidad)}
              title={`Ver las ${f.cantidad} personas: ${f.etiqueta}`}
              aria-label={`${f.etiqueta}: ${f.cantidad} personas. Ver la lista`}
            >
              <BarraH etiqueta={f.etiqueta} valor={f.cantidad} max={max} color={colorDeFila(tarjeta.clave, f.etiqueta)} detalle={multiple ? String(f.cantidad) : `${f.cantidad} · ${pctDe(f.cantidad, tarjeta.total)}`} />
            </button>
          ))}
          {tarjeta.filas.length > limite && (
            <button type="button" className="btn-secondary" style={{ ...botonPeq, marginTop: 4 }} onClick={() => setVerTodos((v) => !v)}>
              {verTodos ? `Ver solo los ${limite} primeros` : `Ver todos (${tarjeta.filas.length})`}
            </button>
          )}
        </>
      )}
    </Tarjeta>
  );
}

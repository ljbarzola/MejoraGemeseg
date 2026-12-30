import { money } from '../../../utils/cotizador/format';
import { lineasPorQue, numEc, type CalculoPorQue } from '../../../utils/cotizador/porQuePrecio';
import '../../../styles/custodia.css';

const IVA_PCT = 15;
const r2 = (n: number) => Math.round(n * 100) / 100;
/** Conceptos que se cuentan por km: en los adicionales salen como «… (km adicionales)». */
const POR_KM = new Set(['combustible', 'cargo-km', 'mantenimiento', 'depreciacion']);

/**
 * Lo que los adicionales suman encima del viaje, concepto por concepto: la diferencia entre el cálculo completo y el mismo
 * cálculo sin los adicionales. Así cada bloque tiene su propia cuenta y viaje + adicionales = total, al centavo.
 */
function soloAdicionales(total: CalculoPorQue, viaje: CalculoPorQue): CalculoPorQue {
  const conceptos = total.conceptos.map((c) => {
    const v = viaje.conceptos.find((x) => x.clave === c.clave);
    const extra = r2(c.total - (v?.total ?? 0));
    const enViaje = !!v && v.total > 0;
    return {
      ...c,
      concepto: enViaje ? `${c.concepto} (${POR_KM.has(c.clave) || c.unidades !== v!.unidades ? 'km adicionales' : 'adicional'})` : c.concepto,
      unidades: enViaje ? r2(c.unidades - v!.unidades) : c.unidades,
      total: extra,
    };
  }).filter((c) => c.total >= 0.01);
  const costoDirecto = r2(total.costoDirecto - viaje.costoDirecto);
  const imprevistos = r2(total.imprevistos - viaje.imprevistos);
  const precioSinIva = r2(total.precioSinIva - viaje.precioSinIva);
  // La ganancia cierra la cuenta del bloque: así costo + imprevistos + ganancia = adicionales, sin el centavo del redondeo.
  return { conceptos, imprevistosPct: total.imprevistosPct, imprevistos, costoDirecto, margenPct: total.margenPct, utilidad: r2(precioSinIva - costoDirecto - imprevistos), precioSinIva };
}

type Props = {
  calculo: CalculoPorQue;
  /** El mismo cálculo sin los adicionales: si se da y hay diferencia, el desglose sale en dos bloques (viaje y adicionales). */
  viaje?: CalculoPorQue | null;
  /** Claves cuyo total cambió con el último dato (se resaltan un momento). */
  cambiadas?: Set<string>;
  version?: number;
  /** Nota corta por clave de concepto, p. ej. { espera: 'de las novedades del viaje' }. */
  notas?: Record<string, string>;
};

/**
 * Desglose del precio de una custodia como una suma que se lee de arriba abajo (2026-12-30, Leidy: «no se sabe de dónde
 * sale el $212»; luego: «no entiendo de dónde sale el 84,59… los necesito divididos»). Con adicionales, el viaje y los
 * adicionales van en dos bloques, cada uno con sus costos, ganancia y precio (los imprevistos, solo en el viaje); abajo, la suma.
 * Las cifras son las del servidor; aquí solo se restan los dos cálculos.
 */
export default function DesglosePrecio({ calculo, viaje, cambiadas, version = 0, notas }: Props) {
  const adic = viaje && calculo.precioSinIva - viaje.precioSinIva >= 0.01 ? soloAdicionales(calculo, viaje) : null;
  if (!viaje || !adic) return <DesgloseSimple calculo={calculo} cambiadas={cambiadas} version={version} notas={notas} />;
  const iva = r2(calculo.precioSinIva * IVA_PCT / 100);
  return (
    <div className="dp dp--partes" aria-label="Por qué este precio">
      <Bloque titulo="Viaje" final="Precio del viaje" c={viaje} notas={notas} />
      <Bloque titulo="Adicionales" final="Adicionales" c={adic} notas={notas} adicional />
      <div className="dp-suma-final">
        <div className="dp-linea dp-total-linea">
          <span>Viaje {money(viaje.precioSinIva)} + Adicionales {money(adic.precioSinIva)}</span>
          <span className="dp-total-igual"><i aria-hidden="true">=</i> Total sin IVA <b>{money(calculo.precioSinIva)}</b></span>
        </div>
        <div className="dp-linea dp-iva">
          <span>IVA {IVA_PCT} % {money(iva)}</span>
          <span>Total con IVA <b>{money(r2(calculo.precioSinIva + iva))}</b></span>
        </div>
      </div>
    </div>
  );
}

/** Un bloque con su propia cuenta: costos uno por uno, costo directo, imprevistos, ganancia y su precio. */
function Bloque({ titulo, final, c, notas, adicional = false }: { titulo: string; final: string; c: CalculoPorQue; notas?: Record<string, string>; adicional?: boolean }) {
  const costos = lineasPorQue(c).filter((l) => !l.signo && !l.final);
  return (
    <section className={`dp-bloque${adicional ? ' dp-bloque--adic' : ''}`} aria-label={titulo}>
      <div className="dp-titulo">{titulo}</div>
      <ul>
        {costos.map((l) => (
          <li key={l.clave} className="dp-linea">
            <span>{l.texto}{notas?.[l.clave] && <small className="dp-nota"> · {notas[l.clave]}</small>}</span><b>{money(l.total)}</b>
          </li>
        ))}
      </ul>
      <div className="dp-linea dp-suma"><span>Costo directo</span><b>{money(c.costoDirecto)}</b></div>
      {/* Los adicionales no llevan imprevistos: ya ocurrieron y son costos conocidos (decisión de Leidy, 30-dic). */}
      {!(adicional && Math.abs(c.imprevistos) < 0.01) && (
        <div className="dp-linea"><span><i aria-hidden="true">+</i> Imprevistos {numEc(c.imprevistosPct, 1)} %</span><b>{money(c.imprevistos)}</b></div>
      )}
      <div className="dp-linea"><span><i aria-hidden="true">+</i> Ganancia {numEc(c.margenPct, 1)} %</span><b>{money(c.utilidad)}</b></div>
      <div className="dp-linea dp-precio"><span><i aria-hidden="true">=</i> {final}</span><b>{money(c.precioSinIva)}</b></div>
    </section>
  );
}

/** Sin adicionales: costos a la izquierda y, a la derecha, lo que se suma hasta el precio. */
function DesgloseSimple({ calculo, cambiadas, version = 0, notas }: Omit<Props, 'viaje'>) {
  const costos = lineasPorQue(calculo).filter((l) => !l.signo && !l.final);
  const cambio = (clave: string) => !!cambiadas?.has(clave);
  const costoCambio = costos.some((l) => cambio(l.clave));
  const costoTotal = r2(calculo.costoDirecto + calculo.imprevistos);
  const clase = (base: string, resaltar: boolean) => `${base}${resaltar ? ' dp-cambio' : ''}`;
  const key = (clave: string, resaltar: boolean) => (resaltar ? `${clave}-${version}` : clave);
  return (
    <div className="dp" aria-label="Por qué este precio">
      <div className="dp-col">
        <div className="dp-titulo">Costos directos</div>
        <ul>
          {costos.map((l) => (
            <li key={key(l.clave, cambio(l.clave))} className={clase('dp-linea', cambio(l.clave))}>
              <span>{l.texto}{notas?.[l.clave] && <small className="dp-nota"> · {notas[l.clave]}</small>}</span><b>{money(l.total)}</b>
            </li>
          ))}
        </ul>
        <div key={key('suma', costoCambio)} className={clase('dp-linea dp-suma', costoCambio)}>
          <span>Costo directo</span><b>{money(calculo.costoDirecto)}</b>
        </div>
      </div>
      <div className="dp-col dp-col--cadena">
        <div className="dp-titulo">Hasta el precio</div>
        <ul>
          <li key={key('cd', costoCambio)} className={clase('dp-linea', costoCambio)}>
            <span><i aria-hidden="true" /> Costo directo</span><b>{money(calculo.costoDirecto)}</b>
          </li>
          <li key={key('imprevistos', cambio('imprevistos'))} className={clase('dp-linea', cambio('imprevistos'))}>
            <span><i aria-hidden="true">+</i> Imprevistos {numEc(calculo.imprevistosPct, 1)} %{calculo.baseImprevistos !== undefined && calculo.costoDirecto - calculo.baseImprevistos >= 0.01 ? ' (sin adicionales)' : ''}</span><b>{money(calculo.imprevistos)}</b>
          </li>
          <li key={key('ct', costoCambio || cambio('imprevistos'))} className={clase('dp-linea dp-parcial', costoCambio || cambio('imprevistos'))}>
            <span><i aria-hidden="true">=</i> Costo total</span><b>{money(costoTotal)}</b>
          </li>
          <li key={key('margen', cambio('margen'))} className={clase('dp-linea', cambio('margen'))}>
            <span><i aria-hidden="true">+</i> Ganancia ({numEc(calculo.margenPct, 1)} % del costo)</span><b>{money(calculo.utilidad)}</b>
          </li>
          {calculo.margenPct > 0 && (
            <li className="dp-formula">{money(costoTotal)} × {numEc(calculo.margenPct, 1)} %</li>
          )}
        </ul>
        <div key={key('precio', cambio('precio'))} className={clase('dp-linea dp-precio', cambio('precio'))}>
          <span><i aria-hidden="true">=</i> Precio sin IVA</span><b>{money(calculo.precioSinIva)}</b>
        </div>
      </div>
    </div>
  );
}

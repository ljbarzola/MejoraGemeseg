import type { EntradaCustodia, TarifasCustodia } from '../../../utils/cotizador/custodia';
import { money } from '../../../utils/cotizador/format';
import NumInput from './NumInput';
import type { ExtraLibreViaje } from './CustodiaModal';

type Novedades = { kmExtra: number | null; espera: number | null } | undefined;

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Detalle de los adicionales para la factura: «Espera 7 h; 320 km adicionales; Escolta adicional». */
export function detalleAdicionales(e: EntradaCustodia, libres: ExtraLibreViaje[], t: TarifasCustodia): string {
  const fijos = e.extras.filter((x) => x.cantidad > 0).map((x) => t.extras.find((d) => d.id === x.id)?.nombre ?? '').filter(Boolean);
  return [
    e.horasEspera > 0 ? `Espera ${e.horasEspera} h` : '',
    e.kmAdicionales > 0 ? `${e.kmAdicionales} km adicionales` : '',
    ...libres.filter((x) => x.concepto.trim() && x.valor > 0).map((x) => x.concepto.trim()),
    ...fijos,
  ].filter(Boolean).join('; ').slice(0, 300);
}

/** Notas del desglose según de dónde salen los extras (novedades del viaje y extras con concepto libre). */
export function notasDeExtras(e: EntradaCustodia, nov: Novedades, libres: ExtraLibreViaje[]): Record<string, string> {
  const notas: Record<string, string> = {};
  if (e.horasEspera > 0) notas.espera = nov?.espera === e.horasEspera ? 'de las novedades del viaje' : 'ajustado por Contabilidad';
  const nombres = libres.filter((x) => x.concepto.trim() && x.valor > 0).map((x) => x.concepto.trim());
  if (nombres.length) notas.otros = nombres.join(', ');
  return notas;
}

/**
 * Extras del viaje en el cotizador de Contabilidad (2026-12-30, Leidy: «esos adicionales por novedades ¿no deberían
 * ponerse en la cotización directamente?»). Una línea por concepto, editable o quitable: los km adicionales y la espera
 * del cliente llegan de las novedades de Operaciones; si hay novedades nuevas se ofrecen con un clic, nunca se meten solas.
 * Debajo, los extras de las tarifas y los «otros extras» con concepto libre (su suma entra como «otros gastos»).
 */
export default function ExtrasViaje({ entrada, tarifas, set, novedades, libres, setLibres, extraElegido, alternarExtra, cantidadExtra }: {
  entrada: EntradaCustodia;
  tarifas: TarifasCustodia;
  set: (p: Partial<EntradaCustodia>) => void;
  novedades: Novedades;
  libres: ExtraLibreViaje[];
  setLibres: (l: ExtraLibreViaje[]) => void;
  extraElegido: (id: string) => { id: string; cantidad: number } | undefined;
  alternarExtra: (id: string, activo: boolean) => void;
  cantidadExtra: (id: string, cantidad: number) => void;
}) {
  const cambiarLibres = (l: ExtraLibreViaje[]) => {
    setLibres(l);
    set({ otrosGastos: r2(l.reduce((s, x) => s + (x.concepto.trim() ? x.valor : 0), 0)) });
  };
  const deNovedad = (actual: number, nov: number | null | undefined, unidad: string, usar: () => void) => {
    if (!nov) return null;
    if (actual === nov) return <small className="cus-ev-nota">de las novedades del viaje</small>;
    return (
      <small className="cus-ev-nota cus-ev-nota--nueva">
        Las novedades suman {nov} {unidad}.{' '}
        <button type="button" className="cus-ev-enlace" onClick={usar}>{actual === 0 ? 'Añadir' : 'Usar ese valor'}</button>
      </small>
    );
  };
  const espera = tarifas.esperaVehiculoHora;
  return (
    <section className="cus-ev" aria-label="Extras del viaje">
      <h4>Extras del viaje</h4>
      <div className="cus-ev-lista">
        <div className="cus-ev-fila">
          <span className="cus-ev-concepto">Km adicionales</span>
          <NumInput value={entrada.kmAdicionales || null} min={0} placeholder="0" ariaLabel="Kilómetros adicionales" className="cus-ev-valor" onCommit={(n) => set({ kmAdicionales: n ?? 0 })} />
          <span className="cus-ev-unidad">km</span>
          <span className="cus-ev-info">{deNovedad(entrada.kmAdicionales, novedades?.kmExtra, 'km', () => set({ kmAdicionales: novedades?.kmExtra ?? 0 }))}</span>
          {entrada.kmAdicionales > 0 && <button type="button" className="cus-ev-quitar" onClick={() => set({ kmAdicionales: 0 })} aria-label="Quitar los km adicionales">Quitar</button>}
        </div>
        <div className="cus-ev-fila">
          <span className="cus-ev-concepto">Espera del cliente</span>
          <NumInput value={entrada.horasEspera || null} min={0} placeholder="0" ariaLabel="Horas de espera del cliente" className="cus-ev-valor" onCommit={(n) => set({ horasEspera: n ?? 0 })} />
          <span className="cus-ev-unidad">h × {money(espera)}</span>
          <span className="cus-ev-info">
            {deNovedad(entrada.horasEspera, novedades?.espera, 'h', () => set({ horasEspera: novedades?.espera ?? 0 }))}
            {entrada.horasEspera > 0 && espera === 0 && <small className="cus-ev-nota cus-ev-nota--aviso">La espera por hora está en $0 en Tarifas de custodia.</small>}
          </span>
          {entrada.horasEspera > 0 && <button type="button" className="cus-ev-quitar" onClick={() => set({ horasEspera: 0 })} aria-label="Quitar la espera">Quitar</button>}
        </div>
        {libres.map((x, i) => (
          <div key={i} className="cus-ev-fila">
            <input className="cus-ev-concepto-input" value={x.concepto} maxLength={80} placeholder="Concepto (ej: Escolta adicional)" aria-label="Concepto del extra"
              onChange={(e) => cambiarLibres(libres.map((y, j) => (j === i ? { ...y, concepto: e.target.value } : y)))} />
            <NumInput value={x.valor || null} min={0} placeholder="0,00" ariaLabel={`Valor de ${x.concepto || 'el extra'}`} className="cus-ev-valor"
              onCommit={(n) => cambiarLibres(libres.map((y, j) => (j === i ? { ...y, valor: n ?? 0 } : y)))} />
            <span className="cus-ev-unidad">$ (costo)</span>
            <span className="cus-ev-info" />
            <button type="button" className="cus-ev-quitar" onClick={() => cambiarLibres(libres.filter((_, j) => j !== i))} aria-label={`Quitar ${x.concepto || 'el extra'}`}>Quitar</button>
          </div>
        ))}
        {tarifas.extras.filter((x) => x.valor > 0 || extraElegido(x.id)).map((x) => {
          const elegido = extraElegido(x.id);
          return (
            <div key={x.id} className="cus-ev-fila">
              <label className="cus-ev-concepto cus-ev-check">
                <input type="checkbox" className="check-propio" checked={!!elegido} onChange={(e) => alternarExtra(x.id, e.target.checked)} />
                <span>{x.nombre}</span>
              </label>
              {elegido && x.modo === 'FIJO'
                ? <NumInput value={elegido.cantidad} min={0} ariaLabel={`Cantidad de ${x.nombre}`} className="cus-ev-valor" onCommit={(n) => cantidadExtra(x.id, n ?? 0)} />
                : <span />}
              <span className="cus-ev-unidad">{x.modo === 'PORCENTAJE' ? `${x.valor} % del costo` : `× ${money(x.valor)}${x.unidad ? ` por ${x.unidad}` : ''}`}</span>
              <span className="cus-ev-info"><small className="cus-ev-nota">de Tarifas de custodia</small></span>
              <span />
            </div>
          );
        })}
      </div>
      <button type="button" className="btn-secondary cus-ev-agregar" onClick={() => cambiarLibres([...libres, { concepto: '', valor: 0 }])}>+ Otro extra</button>
    </section>
  );
}

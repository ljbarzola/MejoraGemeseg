import { useEffect, useState, useSyncExternalStore } from 'react';
import { KG_POR_QUINTAL } from './useCacaoUnidades';
import { usePerm } from '../../contexts/PermissionsContext';
import { getUserPreference, setUserPreference } from '../../services/user.service';

/**
 * Precio por quintal o por kilo (2026-12-21). El acopio piensa en $/quintal; el sistema guarda SIEMPRE $/kg.
 *
 * Hay dos cosas distintas (2026-12-22):
 *  - La unidad con que se VEN los precios en las listas y pantallas: `useUnidadPrecio`. Se cambia solo con el selector
 *    «Ver precios en» ($/qq | $/kg) y se recuerda por persona en su cuenta (preferencia `columnas:cacao-unidad-precio`, que
 *    el servidor ya acepta: no hizo falta tocar el backend). Todas las pantallas comparten la misma elección.
 *  - La unidad en que se ESCRIBE un precio en un formulario: `useUnidadEscritura`. Arranca en la unidad de las listas, pero
 *    elegir otra al escribir no cambia las listas.
 * Al guardar se manda el $/kg de siempre: no cambia cómo se guarda ni cómo se liquida.
 */
export type UnidadPrecio = 'QQ' | 'KG';

const CLAVE_LOCAL = 'cacao:unidadPrecio';
const CLAVE_CUENTA = 'columnas:cacao-unidad-precio';

const leerLocal = (): UnidadPrecio => {
  try { return localStorage.getItem(CLAVE_LOCAL) === 'KG' ? 'KG' : 'QQ'; } catch { return 'QQ'; }
};

// Almacén común: todas las pantallas abiertas ven la misma unidad y se actualizan juntas.
let unidadActual: UnidadPrecio = leerLocal();
let cambiosLocales = 0;
const oyentes = new Set<() => void>();
const suscribir = (fn: () => void) => { oyentes.add(fn); return () => { oyentes.delete(fn); }; };
const fijar = (u: UnidadPrecio) => {
  if (u === unidadActual) return;
  unidadActual = u;
  try { localStorage.setItem(CLAVE_LOCAL, u); } catch { /* sin almacenamiento: solo dura la sesión */ }
  oyentes.forEach((fn) => fn());
};

/** Unidad de las listas (la preferencia de la cuenta manda sobre lo guardado en este navegador). */
export function useUnidadPrecio() {
  const unidad = useSyncExternalStore(suscribir, () => unidadActual, () => unidadActual);
  useEffect(() => {
    // Cada pantalla que se abre repasa la preferencia de la cuenta; si la persona ya eligió mientras tanto, no se pisa.
    const version = cambiosLocales;
    getUserPreference(CLAVE_CUENTA)
      .then((v) => { if (version === cambiosLocales && Array.isArray(v) && (v[0] === 'KG' || v[0] === 'QQ')) fijar(v[0]); })
      .catch(() => { /* sin respuesta: se queda con lo de este navegador */ });
  }, []);
  const setUnidad = (u: UnidadPrecio) => {
    cambiosLocales += 1;
    fijar(u);
    setUserPreference(CLAVE_CUENTA, [u]).catch(() => { /* no se pudo guardar en la cuenta: queda en este navegador */ });
  };
  return { unidad, setUnidad };
}

/** Unidad en que se escribe un precio en un formulario: parte de la de las listas pero NO la cambia. */
export function useUnidadEscritura() {
  const { unidad: deListas } = useUnidadPrecio();
  const [elegida, setElegida] = useState<UnidadPrecio | null>(null);
  return { unidad: elegida ?? deListas, setUnidad: (u: UnidadPrecio) => setElegida(u) };
}

/** Selector «Ver precios en $/qq | $/kg» para la barra de una lista: cambia la unidad de toda la columna de precios. */
export function SelectorUnidadPrecio({ id = 'ver-precios' }: { id?: string }) {
  const { unidad, setUnidad } = useUnidadPrecio();
  // Los precios son dinero: quien no tiene «Pagos y cobros» no ve esas columnas ni, por tanto, el selector.
  if (!usePerm().canView('CACAO_PAGOS')) return null;
  return (
    <span className="cc-unidad-barra">
      <span id={id}>Ver precios en</span>
      <span className="cc-precio-unidad cp-unidad-barra" role="group" aria-labelledby={id} title="Unidad en que se muestran los precios de esta lista">
        <button type="button" aria-pressed={unidad === 'QQ'} onClick={() => setUnidad('QQ')}>$/qq</button>
        <button type="button" aria-pressed={unidad === 'KG'} onClick={() => setUnidad('KG')}>$/kg</button>
      </span>
    </span>
  );
}

/** $/kg → precio en la unidad elegida. */
export const desdeKg = (porKg: number, unidad: UnidadPrecio) => (unidad === 'QQ' ? porKg * KG_POR_QUINTAL : porKg);
/**
 * Precio en la unidad elegida → $/kg (lo que se guarda), redondeado a 4 decimales: el servidor no acepta más
 * (230 $/qq daba 5.07063… $/kg y la solicitud se rechazaba como «datos no válidos», 2026-12-21).
 */
// 10 decimales (antes 4): con 4, $260/qq pasaba a $5.7320/kg y 10 qq salían $2,599.99 en vez de $2,600.00.
export const aKg = (valor: number, unidad: UnidadPrecio) => Math.round((unidad === 'QQ' ? valor / KG_POR_QUINTAL : valor) * 1e10) / 1e10;

const dinero = (n: number, dec = 2) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });

/**
 * Unidad en que se pactó un precio guardado por kg (ronda 9): si el $/kg es redondo al centavo se pactó por kilo
 * ($4.40/kg); si lo redondo es el $/qq, por quintal ($200.00/qq). null si ninguna de las dos (se usa la de la vista).
 */
export function unidadPactada(porKg: number): UnidadPrecio | null {
  if (!(porKg > 0)) return null;
  const centavos = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;
  if (centavos(porKg)) return 'KG';
  if (centavos(porKg * KG_POR_QUINTAL)) return 'QQ';
  return null;
}

/**
 * Precio en la unidad en que se pactó, con el equivalente en la otra como dato secundario con «≈». Así nadie
 * recalcula con un $/qq redondeado cuando se pactó por kilo (y al revés). `deRef` decide la unidad (el precio
 * pactado) cuando lo que se muestra es otro precio derivado (pactado menos rebaja).
 */
export function precioPactadoPartes(porKg: number, unidadVista: UnidadPrecio, deRef?: number): { principal: string; secundario: string } {
  const u = unidadPactada(deRef ?? porKg) ?? unidadVista;
  const qq = `${dinero(porKg * KG_POR_QUINTAL)}/qq`;
  const kg = `${dinero(porKg, u === 'KG' ? 2 : 4)}/kg`;
  return u === 'KG' ? { principal: kg, secundario: `≈ ${qq}` } : { principal: qq, secundario: `≈ ${dinero(porKg, 4)}/kg` };
}

/** «$230.00/qq · $5.0706/kg»: el precio en las dos unidades, la elegida primero. */
export function precioEnAmbas(porKg: number, unidad: UnidadPrecio): string {
  const qq = `${dinero(porKg * KG_POR_QUINTAL)}/qq`;
  const kg = `${dinero(porKg, 4)}/kg`;
  return unidad === 'QQ' ? `${qq} · ${kg}` : `${kg} · ${qq}`;
}

/**
 * Campo de precio con su unidad al lado ($/qq o $/kg) y la conversión debajo. `valor` es lo escrito en la unidad
 * elegida (texto); quien lo usa convierte con `aKg` al guardar. Cambiar de unidad convierte lo ya escrito.
 */
export function PrecioConUnidad({ id, valor, onChange, unidad, onUnidad, placeholder, disabled, invalido }: {
  id: string; valor: string; onChange: (v: string) => void; unidad: UnidadPrecio; onUnidad: (u: UnidadPrecio) => void;
  placeholder?: string; disabled?: boolean; invalido?: boolean;
}) {
  const n = Number(valor);
  const porKg = valor.trim() !== '' && Number.isFinite(n) ? aKg(n, unidad) : null;
  const cambiarUnidad = (u: UnidadPrecio) => {
    if (u === unidad) return;
    if (porKg !== null) onChange(String(Math.round(desdeKg(porKg, u) * (u === 'QQ' ? 100 : 10000)) / (u === 'QQ' ? 100 : 10000)));
    onUnidad(u);
  };
  return (
    <>
      <div className="cc-precio">
        <input id={id} type="number" inputMode="decimal" step={unidad === 'QQ' ? '0.01' : '0.0001'} min="0" value={valor} disabled={disabled}
          className={invalido ? 'input-error' : undefined} placeholder={placeholder ?? (unidad === 'QQ' ? 'Precio por quintal' : 'Precio por kilo')}
          onChange={(e) => onChange(e.target.value)} />
        <div className="cc-precio-unidad" role="group" aria-label="Unidad del precio">
          <button type="button" aria-pressed={unidad === 'QQ'} disabled={disabled} onClick={() => cambiarUnidad('QQ')}>$/qq</button>
          <button type="button" aria-pressed={unidad === 'KG'} disabled={disabled} onClick={() => cambiarUnidad('KG')}>$/kg</button>
        </div>
      </div>
      <p className="cc-ayuda">
        {porKg !== null && porKg > 0
          ? <>Equivale a <strong>{unidad === 'QQ' ? `${dinero(porKg, 4)}/kg` : `${dinero(porKg * KG_POR_QUINTAL)}/qq`}</strong> · 1 qq = 45.3592 kg</>
          : '1 qq = 45.3592 kg. Se guarda por kilo.'}
      </p>
    </>
  );
}

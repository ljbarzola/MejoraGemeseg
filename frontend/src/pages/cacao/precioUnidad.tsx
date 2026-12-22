import { useState } from 'react';
import { KG_POR_QUINTAL } from './useCacaoUnidades';

/**
 * Precio por quintal o por kilo (2026-12-21). El acopio piensa en $/quintal; el sistema guarda SIEMPRE $/kg.
 * Quien escribe un precio elige la unidad una vez (se recuerda en este navegador, por defecto $/qq) y ve la
 * conversión. Al guardar se manda el $/kg de siempre: no cambia cómo se guarda ni cómo se liquida.
 */
export type UnidadPrecio = 'QQ' | 'KG';

const CLAVE = 'cacao:unidadPrecio';
const leer = (): UnidadPrecio => {
  try { return localStorage.getItem(CLAVE) === 'KG' ? 'KG' : 'QQ'; } catch { return 'QQ'; }
};

export function useUnidadPrecio() {
  const [unidad, setUnidadEstado] = useState<UnidadPrecio>(leer);
  const setUnidad = (u: UnidadPrecio) => {
    setUnidadEstado(u);
    try { localStorage.setItem(CLAVE, u); } catch { /* sin almacenamiento: solo dura la sesión */ }
  };
  return { unidad, setUnidad };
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

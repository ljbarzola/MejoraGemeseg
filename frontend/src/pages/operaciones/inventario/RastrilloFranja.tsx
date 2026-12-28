import { Warehouse } from 'lucide-react';
import type { ResumenInventario } from '../../../types/inventario';
import './inventario-resumen.css';

/**
 * Franja siempre visible arriba de Inventario: cuánto hay hoy en el rastrillo. Cada cifra abre su lista.
 * Las armas que cuenta son las que se pueden entregar; las demás o están en mantenimiento se nombran aparte, en un enlace discreto
 * a la derecha (Leidy, 2026-12-15: «solo lo que hay en el rastrillo», sin «listo para entregar»).
 */
export default function RastrilloFranja({
  datos,
  onVerArmas,
  onVerArmasNoOperativas,
  onVerMaterial,
}: {
  datos: ResumenInventario | null;
  onVerArmas: () => void;
  onVerArmasNoOperativas: () => void;
  onVerMaterial: () => void;
}) {
  const r = datos?.rastrillo;
  const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);
  const item = (n: number, unidad: string, alAbrir: () => void, titulo: string) => (
    <button type="button" className="inv-franja-item" onClick={alAbrir} title={titulo}>
      <b>{n}</b> <span>{unidad}</span>
    </button>
  );
  const fuera = r ? r.armasNoOperativas + r.armasEnMantenimiento : 0;
  const detalleFuera = r
    ? [
        r.armasNoOperativas > 0 && `${r.armasNoOperativas} ${plural(r.armasNoOperativas, 'arma que no se puede entregar', 'armas que no se pueden entregar')}`,
        r.armasEnMantenimiento > 0 && `${r.armasEnMantenimiento} en mantenimiento`,
      ].filter(Boolean).join(' y ')
    : '';

  return (
    <div data-testid="franja-rastrillo" className="inv inv-franja">
      <span className="inv-franja-titulo">
        <span className="inv-franja-icono"><Warehouse size={17} aria-hidden="true" /></span>
        En el rastrillo
      </span>
      {!r ? (
        <span className="inv-franja-cargando">Cargando…</span>
      ) : (
        <>
          {item(r.armasOperativas, plural(r.armasOperativas, 'arma disponible', 'armas disponibles'), onVerArmas, 'Armas que están en el rastrillo y se pueden entregar. Las entregadas a puestos no se cuentan aquí')}
          {item(r.chalecos, plural(r.chalecos, 'chaleco', 'chalecos'), onVerMaterial, 'Ver la dotación')}
          {item(r.uniformes, plural(r.uniformes, 'uniforme', 'uniformes'), onVerMaterial, 'Ver la dotación')}
          {item(r.otroEquipo, plural(r.otroEquipo, 'radio u otro equipo', 'radios u otro equipo'), onVerMaterial, 'Ver la dotación')}
          {item(r.municion, 'de munición', onVerMaterial, 'Ver la dotación')}
          {fuera > 0 && (
            <button type="button" className="inv-franja-fuera" onClick={onVerArmasNoOperativas} title={`Ver las armas del rastrillo que no se pueden entregar: ${detalleFuera}`}>
              <span className="inv-largo">Además, {detalleFuera}</span>
              <span className="inv-corto">{fuera} {plural(fuera, 'arma no disponible', 'armas no disponibles')}</span>
            </button>
          )}
        </>
      )}
    </div>
  );
}

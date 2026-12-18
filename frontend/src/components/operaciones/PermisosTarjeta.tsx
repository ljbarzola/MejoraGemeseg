import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { getResumenPermisos } from '../../services/permisos.service';
import type { ResumenPermisos } from '../../types/permisos';
import './permisosTarjeta.css';

/**
 * Tarjeta «Permisos» para el Dashboard de Contratación Pública (2026-12-17): cuántos permisos están vencidos, por vencer o
 * faltan, y qué provincias necesitan atención. Componente suelto: todavía NO está puesto en el Dashboard (el líder lo integra
 * donde corresponda: `<PermisosTarjeta />`). Si la persona no tiene acceso o falla la carga, no se pinta nada.
 */
export default function PermisosTarjeta({ ruta = '/contratacion-publica/permisos' }: { ruta?: string }) {
  const [r, setR] = useState<ResumenPermisos | null>(null);

  useEffect(() => {
    getResumenPermisos().then(setR).catch((err) => console.error(err));
  }, []);

  if (!r) return null;
  const alertas = r.provinciasEnRojo + r.provinciasEnAmarillo;
  const todoBien = r.vencidos + r.porVencer + r.faltan + alertas === 0;

  return (
    <section className="perm-tarjeta" aria-label="Permisos de la empresa">
      <header className="perm-tarjeta-cab">
        <span className="perm-tarjeta-icono"><ShieldCheck size={17} aria-hidden="true" /></span>
        <h3>Permisos</h3>
        <Link to={ruta} className="perm-tarjeta-enlace">Ver permisos</Link>
      </header>
      {todoBien ? (
        <p className="perm-tarjeta-bien">Todos los permisos están al día.</p>
      ) : (
        <>
          <div className="perm-tarjeta-cifras">
            <Link to={ruta} className="perm-tarjeta-cifra"><b className={r.vencidos > 0 ? 'rojo' : ''}>{r.vencidos}</b><span>vencidos</span></Link>
            <Link to={ruta} className="perm-tarjeta-cifra"><b className={r.porVencer > 0 ? 'ambar' : ''}>{r.porVencer}</b><span>por vencer</span></Link>
            <Link to={ruta} className="perm-tarjeta-cifra"><b className={r.faltan > 0 ? 'rojo' : ''}>{r.faltan}</b><span>faltan</span></Link>
          </div>
          {alertas > 0 && (
            <p className="perm-tarjeta-prov">
              {r.provinciasEnRojo > 0 && <span className="rojo">{r.provinciasEnRojo} {r.provinciasEnRojo === 1 ? 'provincia sin permiso vigente' : 'provincias sin permiso vigente'}</span>}
              {r.provinciasEnAmarillo > 0 && <span className="ambar">{r.provinciasEnAmarillo} {r.provinciasEnAmarillo === 1 ? 'provincia llegó al límite de puestos' : 'provincias llegaron al límite de puestos'}</span>}
            </p>
          )}
        </>
      )}
    </section>
  );
}

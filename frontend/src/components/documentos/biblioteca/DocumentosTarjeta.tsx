import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileCheck2 } from 'lucide-react';
import { getResumenDocumentos } from '../../../services/documentos.service';
import type { ResumenDocumentos } from '../../../types/documentos';
import { textoDias } from './documentosUi';
import './documentosTarjeta.css';

/**
 * Tarjeta «Documentos» para el Dashboard de Contratación Pública: cuántos documentos están vencidos, por renovar o faltan, y
 * qué provincias necesitan atención. Componente suelto: todavía NO está puesto en el Dashboard (el líder lo integra donde
 * corresponda: `<DocumentosTarjeta />`). Si la persona no tiene acceso o falla la carga, no se pinta nada.
 */
export default function DocumentosTarjeta({ ruta = '/documentos?pestana=documentos' }: { ruta?: string }) {
  const [r, setR] = useState<ResumenDocumentos | null>(null);

  useEffect(() => {
    getResumenDocumentos().then(setR).catch((err) => console.error(err));
  }, []);

  if (!r) return null;
  const alertas = r.provinciasEnRojo + r.provinciasEnAmarillo;
  const todoBien = r.vencidos + r.porRenovar + r.faltan + alertas === 0;

  return (
    <section className="doct-tarjeta" aria-label="Documentos de la empresa">
      <header className="doct-cab">
        <span className="doct-icono"><FileCheck2 size={17} aria-hidden="true" /></span>
        <h3>Documentos</h3>
        <Link to={ruta} className="doct-enlace">Ver documentos</Link>
      </header>
      {todoBien ? (
        <p className="doct-bien">Todos los documentos están al día.</p>
      ) : (
        <>
          <div className="doct-cifras">
            <Link to={ruta} className="doct-cifra"><b className={r.vencidos > 0 ? 'rojo' : ''}>{r.vencidos}</b><span>{r.vencidos === 1 ? 'vencido' : 'vencidos'}</span></Link>
            <Link to={ruta} className="doct-cifra"><b className={r.porRenovar > 0 ? 'ambar' : ''}>{r.porRenovar}</b><span>por renovar</span></Link>
            <Link to={ruta} className="doct-cifra"><b className={r.faltan > 0 ? 'rojo' : ''}>{r.faltan}</b><span>faltan</span></Link>
          </div>
          {r.urgentes.length > 0 && (
            <ul className="doct-lista">
              {r.urgentes.slice(0, 3).map((u) => (
                <li key={u.id}>
                  <Link to={`/documentos?pestana=documentos&documento=${u.id}`}>{u.nombre}{u.aplicaA && u.aplicaA !== 'General' ? ` · ${u.aplicaA}` : ''}</Link>
                  <span className={u.estado === 'VENCIDO' ? 'rojo' : 'ambar'}>{textoDias(u.dias)}{u.enRenovacion ? ' · en renovación' : ''}</span>
                </li>
              ))}
            </ul>
          )}
          {alertas > 0 && (
            <p className="doct-prov">
              {r.provinciasEnRojo > 0 && <span className="rojo">{r.provinciasEnRojo} {r.provinciasEnRojo === 1 ? 'provincia sin permiso vigente' : 'provincias sin permiso vigente'}</span>}
              {r.provinciasEnAmarillo > 0 && <span className="ambar">{r.provinciasEnAmarillo} {r.provinciasEnAmarillo === 1 ? 'provincia llegó al límite de puestos' : 'provincias llegaron al límite de puestos'}</span>}
            </p>
          )}
        </>
      )}
    </section>
  );
}

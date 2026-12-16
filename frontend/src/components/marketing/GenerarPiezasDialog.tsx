import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { dinero, estimarTanda, textoUnidades } from './gastoUtil';
import { etiquetaCanal, etiquetaTipo } from './marketingEtiquetas';
import type { MarketingGastoCampania, MarketingPieza } from '../../types/marketing';

/**
 * «Generar piezas»: la persona elige qué imágenes o videos pedir a la IA y ve el costo estimado ANTES de confirmar.
 * Nada se genera solo: ni al crear el plan ni al aprobar.
 */
export default function GenerarPiezasDialog({
  piezas,
  preseleccion,
  gasto,
  onConfirmar,
  onCerrar,
}: {
  piezas: MarketingPieza[];
  preseleccion: number[];
  gasto: MarketingGastoCampania | null;
  onConfirmar: (ids: number[]) => void;
  onCerrar: () => void;
}) {
  const [ids, setIds] = useState<number[]>(preseleccion);
  const max = gasto?.maxPorTanda ?? 6;
  const elegidas = piezas.filter((p) => ids.includes(p.id));
  const videos = elegidas.filter((p) => p.tipo === 'video').length;
  const imagenes = elegidas.length - videos;
  const est = useMemo(() => (gasto ? estimarTanda(gasto, imagenes, videos) : null), [gasto, imagenes, videos]);
  const alternar = (id: number) =>
    setIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= max ? prev : [...prev, id]));
  const sinElegir = elegidas.length === 0;
  const costoTexto = !est
    ? 'Calculando el costo...'
    : est.costo === null
      ? 'No hay un precio cargado para calcular el costo en dólares (se pide en Configuración → Límites de gasto).'
      : `Costo estimado: ${dinero(est.costo)} (${textoUnidades(imagenes, videos)}).`;
  const claseCosto = est?.bloqueo ? ' marketing-generar-costo--bloqueo' : est?.aviso ? ' marketing-generar-costo--alto' : '';

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="modal modal-ventas-sm">
        <div className="modal-header">
          <h3>Generar piezas con IA</h3>
          <button className="modal-close" onClick={onCerrar} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <p className="marketing-nota">
            Elige qué piezas quieres que la IA cree. Esto tiene un costo en la cuenta de Google Cloud de la empresa: solo se genera lo que marques aquí.
            {piezas.length > 1 ? ` Hasta ${max} por tanda.` : ''}
          </p>
          <ul className="marketing-generar-lista">
            {piezas.map((p) => (
              <li key={p.id}>
                <label>
                  <input type="checkbox" checked={ids.includes(p.id)} onChange={() => alternar(p.id)} />
                  <span>
                    <strong>{p.titulo || etiquetaTipo(p.tipo)}</strong>
                    <small>{etiquetaTipo(p.tipo)} · {etiquetaCanal(p.canal)}{p.estadoArchivo === 'ERROR' ? ' · se reintenta' : ''}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className={`marketing-generar-costo${claseCosto}`} role="status">
            <strong>{costoTexto}</strong>
            {est?.aviso && <><br />{est.aviso}</>}
            {est?.bloqueo && <><br />{est.bloqueo}</>}
            {gasto && !est?.bloqueo && (gasto.campania.limite !== null || gasto.mes.limite !== null) && est?.costo !== null && (
              <><br />Después de esto la campaña llevaría {dinero((est?.proyectado ?? 0))}{gasto.campania.limite !== null ? ` de ${dinero(gasto.campania.limite)}` : ''}.</>
            )}
            {videos > 0 && <><br />Los videos tardan unos minutos en estar listos.</>}
          </p>
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onCerrar}>Cancelar</button>
          <button className="auth-btn" disabled={sinElegir || !gasto || !!est?.bloqueo} onClick={() => onConfirmar(ids)}>
            {sinElegir ? 'Elige una pieza' : `Generar ${textoUnidades(imagenes, videos)}`}
          </button>
        </div>
      </div>
    </div>
  );
}

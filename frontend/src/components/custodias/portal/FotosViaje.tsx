import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { getFotoBlobPortal, getFotosPortal, mensajePortal } from '../../../services/custodiaPortal.service';
import { fechaHoraEC, horaEC } from '../../../utils/formatoCampo';
import { ETIQUETA_MOMENTO_PORTAL, ORDEN_MOMENTOS_PORTAL, useBlobUrl } from './comun';
import type { FotoPortal } from '../../../types/custodiaPortal';

const pie = (f: FotoPortal) => [f.etiqueta, f.puntoNombre, f.comentario].filter(Boolean).join(' · ');
const titulo = (f: FotoPortal) => f.etiqueta || f.puntoNombre || ETIQUETA_MOMENTO_PORTAL[f.momento] || 'Foto';

function MiniaturaCargada({ viajeId, foto }: { viajeId: number; foto: FotoPortal }) {
  const { url, fallo } = useBlobUrl(() => getFotoBlobPortal(viajeId, foto.id, true), `m${viajeId}-${foto.id}`);
  if (url) return <img className="pc-foto-img" src={url} alt={pie(foto) || 'Foto del recorrido'} />;
  return <div className="pc-foto-cargando">{fallo ? 'No se pudo cargar' : 'Cargando…'}</div>;
}

/** La miniatura se pide solo cuando entra en pantalla: un viaje puede tener decenas de fotos. */
function Miniatura({ viajeId, foto, onAbrir }: { viajeId: number; foto: FotoPortal; onAbrir: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visto, setVisto] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (visto || !el) return;
    const obs = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setVisto(true); obs.disconnect(); } }, { rootMargin: '200px' });
    obs.observe(el);
    return () => obs.disconnect();
  }, [visto]);
  return (
    <button ref={ref} type="button" className="pc-foto" onClick={onAbrir} aria-label={`Abrir foto: ${pie(foto) || titulo(foto)}`}>
      {visto ? <MiniaturaCargada viajeId={viajeId} foto={foto} /> : <div className="pc-foto-cargando">…</div>}
      <div className="pc-foto-pie"><strong>{titulo(foto)}</strong>{horaEC(foto.tomadaEn)}</div>
    </button>
  );
}

function VisorFoto({ viajeId, fotos, indice, onIndice, onCerrar }: {
  viajeId: number; fotos: FotoPortal[]; indice: number; onIndice: (i: number) => void; onCerrar: () => void;
}) {
  const foto = fotos[indice];
  const { url, fallo } = useBlobUrl(() => getFotoBlobPortal(viajeId, foto.id, false), `g${viajeId}-${foto.id}`);
  const ir = useCallback((d: number) => onIndice((indice + d + fotos.length) % fotos.length), [indice, fotos.length, onIndice]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCerrar(); }
      else if (e.key === 'ArrowLeft') ir(-1);
      else if (e.key === 'ArrowRight') ir(1);
    };
    // En fase de captura para que Escape cierre solo el visor y no la ventana del viaje que está debajo.
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [ir, onCerrar]);

  return (
    <div className="pc-visor" role="dialog" aria-modal="true" aria-label="Foto del recorrido" onClick={onCerrar}>
      <div className="pc-visor-barra" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={() => ir(-1)} disabled={fotos.length < 2} aria-label="Foto anterior"><ChevronLeft size={22} /></button>
        <span style={{ flex: 1, textAlign: 'center' }}>{indice + 1} de {fotos.length}</span>
        <button type="button" onClick={() => ir(1)} disabled={fotos.length < 2} aria-label="Foto siguiente"><ChevronRight size={22} /></button>
        <button type="button" onClick={onCerrar} aria-label="Cerrar"><X size={22} /></button>
      </div>
      {url ? (
        <img className="pc-visor-img" src={url} alt={pie(foto) || 'Foto del recorrido'} onClick={(e) => e.stopPropagation()} />
      ) : (
        <div style={{ color: '#e2e8f0', padding: 40 }}>{fallo ? 'No se pudo cargar la foto.' : 'Cargando la foto…'}</div>
      )}
      <div className="pc-visor-pie" onClick={(e) => e.stopPropagation()}>
        {pie(foto) && <div style={{ fontWeight: 700 }}>{pie(foto)}</div>}
        <div>{ETIQUETA_MOMENTO_PORTAL[foto.momento] ?? foto.momento} · {fechaHoraEC(foto.tomadaEn)}</div>
      </div>
    </div>
  );
}

/** Galería de fotos de un viaje: miniaturas por momento; al pulsar una se ve grande, con flechas para recorrerlas. */
export default function FotosViaje({ viajeId }: { viajeId: number }) {
  const [fotos, setFotos] = useState<FotoPortal[] | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);

  useEffect(() => {
    let vigente = true;
    setFotos(null);
    getFotosPortal(viajeId)
      .then((f) => { if (vigente) setFotos(f); })
      .catch((err) => { if (vigente) setError(mensajePortal(err, 'No se pudieron cargar las fotos.')); });
    return () => { vigente = false; };
  }, [viajeId]);

  // Las fotos se ordenan por momento del viaje y, dentro de cada uno, por hora; el visor las recorre en ese mismo orden.
  const ordenadas = useMemo(() => {
    const rango = (m: string) => { const i = ORDEN_MOMENTOS_PORTAL.indexOf(m); return i < 0 ? 99 : i; };
    return [...(fotos ?? [])].sort((a, b) => rango(a.momento) - rango(b.momento) || new Date(a.tomadaEn).getTime() - new Date(b.tomadaEn).getTime());
  }, [fotos]);
  const grupos = useMemo(() => {
    const m = new Map<string, { foto: FotoPortal; i: number }[]>();
    ordenadas.forEach((foto, i) => { const l = m.get(foto.momento) ?? []; l.push({ foto, i }); m.set(foto.momento, l); });
    return Array.from(m.entries());
  }, [ordenadas]);

  if (error) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>{error}</div>;
  if (!fotos) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Cargando fotos…</div>;
  if (fotos.length === 0) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Este viaje todavía no tiene fotos.</div>;

  return (
    <>
      {grupos.map(([momento, lista]) => (
        <div key={momento} className="pc-fotos-grupo">
          <h5>{ETIQUETA_MOMENTO_PORTAL[momento] ?? momento} ({lista.length})</h5>
          <div className="pc-fotos-grid">
            {lista.map(({ foto, i }) => <Miniatura key={foto.id} viajeId={viajeId} foto={foto} onAbrir={() => setAbierta(i)} />)}
          </div>
        </div>
      ))}
      {abierta !== null && ordenadas[abierta] && (
        <VisorFoto viajeId={viajeId} fotos={ordenadas} indice={abierta} onIndice={setAbierta} onCerrar={() => setAbierta(null)} />
      )}
    </>
  );
}

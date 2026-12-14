import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, Check, ChevronDown } from 'lucide-react';
import { descartarAvisoEmpresas, marcarEmpresas, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { useToast } from '../../contexts/ToastContext';

/**
 * Filtro «Empresas» de TODAS las pantallas de Contabilidad (arriba a la derecha, en `actions` del PageHeader, primero).
 * Selección múltiple; por defecto están todas. Sirve para VER: listados, dashboards, reportes y descargas muestran solo
 * lo marcado. Se recuerda por persona y se mantiene al cambiar de pantalla (ver contabilidad-empresas.service.ts).
 */
export default function FiltroEmpresas() {
  const { emisores, ids, todas, cargado, aviso } = useEmpresasContab();
  const { showToast } = useToast();
  // Un filtro guardado con empresas que ya no existen se limpia solo; se avisa una vez para que no quede un estado confuso.
  useEffect(() => {
    if (!aviso) return;
    showToast(aviso, 'info');
    descartarAvisoEmpresas();
  }, [aviso, showToast]);
  const [abierto, setAbierto] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!abierto) { setCoords(null); return; }
    const colocar = () => {
      const b = boton.current;
      const m = menu.current;
      if (!b || !m) return;
      const r = b.getBoundingClientRect();
      setCoords({ top: r.bottom + 4, left: Math.max(8, Math.min(r.right - m.offsetWidth, window.innerWidth - m.offsetWidth - 8)) });
    };
    colocar();
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    return () => { window.removeEventListener('resize', colocar); window.removeEventListener('scroll', colocar, true); };
  }, [abierto, emisores.length]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (raiz.current?.contains(t) || menu.current?.contains(t)) return;
      setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setAbierto(false); boton.current?.focus(); } };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [abierto]);

  if (!cargado || emisores.length === 0) return null;

  const etiqueta = todas
    ? 'Todas las empresas'
    : ids.length === 1
      ? emisores.find((e) => e.id === ids[0])?.nombre ?? '1 empresa'
      : `${ids.length} de ${emisores.length} empresas`;

  const alternar = (id: number) => {
    const sig = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    // Siempre tiene que haber al menos una marcada: si se quita la última, vuelven todas.
    marcarEmpresas(sig);
  };

  return (
    <div ref={raiz} className="filtro-empresas" style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        ref={boton} type="button" className="btn-secondary" aria-haspopup="dialog" aria-expanded={abierto}
        onClick={() => setAbierto((a) => !a)}
        title="Elige de qué empresas quieres ver la información. Se recuerda en tu cuenta."
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
      >
        <Building2 size={15} /> {etiqueta} <ChevronDown size={14} />
      </button>
      {abierto && createPortal(
        <div
          ref={menu} role="dialog" aria-label="Empresas"
          style={{
            position: 'fixed', top: coords?.top ?? -9999, left: coords?.left ?? -9999, width: 330, background: '#fff',
            border: '1px solid #e2e8f0', borderRadius: 10, boxShadow: '0 10px 30px rgba(0,0,0,0.12)',
            zIndex: 'var(--z-popover, 1100)', visibility: coords ? 'visible' : 'hidden', padding: '8px 6px',
          }}
        >
          <div style={{ padding: '2px 8px 6px', fontSize: 11, color: '#718096' }}>Marca las empresas que quieres ver. Se guarda en tu cuenta.</div>
          <button type="button" onClick={() => marcarEmpresas([])} disabled={todas}
            style={{ width: '100%', textAlign: 'left', padding: '6px 8px', border: 0, background: 'none', cursor: todas ? 'default' : 'pointer', fontSize: 12.5, fontWeight: 600, color: todas ? '#a0aec0' : '#2b6cb0' }}>
            Todas las empresas
          </button>
          {emisores.map((e) => {
            const marcada = ids.includes(e.id);
            return (
              <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', cursor: 'pointer', fontSize: 13, borderRadius: 6 }}>
                <input type="checkbox" checked={marcada} onChange={() => alternar(e.id)} />
                <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {e.nombre}{!e.activo && <em style={{ color: '#a0aec0', fontStyle: 'normal' }}> (desactivada)</em>}
                </span>
                {e.ruc && <span style={{ color: '#a0aec0', fontSize: 11, fontFamily: 'monospace' }}>{e.ruc.slice(0, 10)}…</span>}
                {marcada && <Check size={13} color="#2b6cb0" aria-hidden="true" />}
              </label>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CPCodigoTurno, TurnoPuesto } from '../../types/contratacion-publica';
import { horasEnPuesto } from '../../utils/horasTurno';

const ANCHO = 280;
const ALTO_MAX = 320;
const MARGEN = 8;

/** Dónde pintar la lista para que no se corte con el borde de la pantalla ni con el pie de una ventana: abajo si cabe, si no arriba. */
function posicion(r: DOMRect, alto: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const abajo = vh - r.bottom - MARGEN;
  const arriba = r.top - MARGEN;
  let top: number;
  if (abajo >= alto) top = r.bottom + 2;
  else if (arriba >= alto) top = r.top - alto - 2;
  else top = Math.max(MARGEN, Math.min(vh - alto - MARGEN, r.bottom + 2));
  const left = Math.max(MARGEN, Math.min(r.left, vw - ANCHO - MARGEN));
  return { top, left };
}

const horas = (c: CPCodigoTurno, turnosPuesto?: TurnoPuesto[] | null) => {
  const h = horasEnPuesto(c, turnosPuesto);
  return h.horaInicio && h.horaFin ? `${h.horaInicio}–${h.horaFin}` : c.esDescanso ? 'Descanso' : '';
};

/**
 * Celda del horario: un botón con el código y una lista PROPIA (no el desplegable del navegador) donde cada turno se ve con su
 * nombre y su horario, y se puede limpiar la celda. La lista flota por encima de todo, así no la corta la tabla ni la ventana.
 */
export default function CeldaTurnoSelect({
  valor,
  codigos,
  onChange,
  etiqueta,
  fondo,
  color,
  turnosPuesto,
}: {
  valor: string;
  codigos: CPCodigoTurno[];
  onChange: (nuevo: string) => void;
  /** Descripción para lectores de pantalla: «Pérez, día 5». */
  etiqueta: string;
  fondo?: string;
  color?: string;
  /** Turnos del puesto: la lista muestra las horas de este puesto (un puesto de 8 a 8 da D 08–20), no las del código. */
  turnosPuesto?: TurnoPuesto[] | null;
}) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  // Si el código guardado ya no está activo, se sigue mostrando para poder cambiarlo.
  const opciones = codigos.some((c) => c.codigo === valor) || !valor ? codigos : [{ codigo: valor, nombre: 'Código ya no activo', esDescanso: false } as CPCodigoTurno, ...codigos];

  useLayoutEffect(() => {
    if (!abierto || !boton.current) return;
    setPos(posicion(boton.current.getBoundingClientRect(), Math.min(ALTO_MAX, 44 + opciones.length * 38)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!lista.current?.contains(t) && !boton.current?.contains(t)) setAbierto(false);
    };
    const mover = (e: Event) => { if (!lista.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    window.addEventListener('scroll', mover, true);
    window.addEventListener('resize', mover);
    return () => {
      document.removeEventListener('mousedown', fuera);
      window.removeEventListener('scroll', mover, true);
      window.removeEventListener('resize', mover);
    };
  }, [abierto]);

  // Al abrir, el foco va al turno elegido (o al primero) para poder moverse con las flechas.
  useEffect(() => {
    if (!abierto || !pos) return;
    const items = lista.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]');
    const marcado = lista.current?.querySelector<HTMLButtonElement>('button[aria-selected="true"]');
    (marcado ?? items?.[0])?.focus();
  }, [abierto, pos]);

  const cerrar = () => { setAbierto(false); boton.current?.focus(); };
  const elegir = (c: string) => { setAbierto(false); if (c !== valor) onChange(c); boton.current?.focus(); };

  const teclas = (e: React.KeyboardEvent) => {
    const items = [...(lista.current?.querySelectorAll<HTMLButtonElement>('button[role="option"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') { e.stopPropagation(); cerrar(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(i + 1, items.length - 1)]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(i - 1, 0)]?.focus(); }
    else if (e.key === 'Tab') setAbierto(false);
  };

  return (
    <>
      <button
        ref={boton}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-label={`${etiqueta}: ${valor || 'sin turno'}`}
        onClick={() => setAbierto((v) => !v)}
        style={{
          width: '100%', border: 'none', cursor: 'pointer', padding: '6px 1px', textAlign: 'center', fontSize: '0.76rem', fontWeight: 700,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontFamily: 'inherit',
          background: fondo ?? 'transparent', color: color ?? '#2d3748',
        }}
      >
        {valor || '·'}
      </button>
      {abierto && pos && createPortal(
        <div
          ref={lista}
          role="listbox"
          aria-label="Turnos"
          onKeyDown={teclas}
          style={{ position: 'fixed', zIndex: 1300, top: pos.top, left: pos.left, width: ANCHO, maxHeight: ALTO_MAX, overflowY: 'auto', background: '#fff', border: '1px solid #cbd5e0', borderRadius: 10, boxShadow: '0 10px 28px rgba(0,0,0,.16)', textAlign: 'left' }}
        >
          <button type="button" role="option" aria-selected={!valor} onClick={() => elegir('')} className="cot-link" style={filaStyle(!valor)}>
            <span style={{ ...chipStyle('#94a3b8'), background: '#edf2f7', color: '#4a5568' }}>·</span>
            <span style={{ flex: 1 }}>Sin turno (limpiar la celda)</span>
          </button>
          {opciones.map((c) => (
            <button key={c.codigo} type="button" role="option" aria-selected={c.codigo === valor} onClick={() => elegir(c.codigo)} className="cot-link" style={filaStyle(c.codigo === valor)}>
              <span style={chipStyle(c.color)}>{c.codigo}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 13 }}>{c.nombre}</span>
                {horas(c, turnosPuesto) && <span style={{ display: 'block', fontSize: 11, color: '#718096' }}>{horas(c, turnosPuesto)}</span>}
              </span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

const filaStyle = (marcada: boolean): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', padding: '6px 10px', border: 'none',
  borderBottom: '1px solid #edf2f7', background: marcada ? '#edf2f7' : '#fff', cursor: 'pointer', fontFamily: 'inherit', color: '#2d3748',
});

/** Cuadrito con el código, del color del turno (igual que en la grilla). */
export const chipStyle = (color?: string | null): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 46, padding: '3px 6px', borderRadius: 6,
  fontSize: '0.76rem', fontWeight: 700, background: color ? `${color}33` : '#edf2f7', color: color || '#2d3748', border: `1px solid ${color ? `${color}66` : '#e2e8f0'}`,
});

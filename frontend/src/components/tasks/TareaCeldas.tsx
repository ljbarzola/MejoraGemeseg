import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getUser } from '../../services/auth.service';
import { personasDeTarea } from '../../types/task';
import type { PersonaDeTarea, Task } from '../../types/task';

/** Cuántos círculos se dibujan; el resto se resume en «+N». */
const MAX_CIRCULOS = 4;

/** Iniciales para el círculo: primera letra del primer nombre y de la última palabra («Juan Carlos Pérez» → JP). */
export function inicialesDe(nombre: string): string {
  // Lo que va entre paréntesis (un cargo, un apodo) no cuenta: «Ana Pérez (Ventas)» → AP.
  const palabras = nombre.replace(/\([^)]*\)/g, " ").trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return '?';
  const a = palabras[0].charAt(0);
  const b = palabras.length > 1 ? palabras[palabras.length - 1].charAt(0) : '';
  return (a + b).toLocaleUpperCase('es');
}

/** El papel de la persona, de más a menos fuerte: quien la hace (Responsable) manda sobre quien solo la creó o está En copia. */
function papelPrincipal(p: PersonaDeTarea): 'resp' | 'creo' | 'copia' {
  return p.responsable ? 'resp' : p.creo ? 'creo' : 'copia';
}

/** Cómo se llama el papel en el tooltip: «Responsable · la creó» si tiene los dos. */
function textoPapeles(p: PersonaDeTarea): string {
  const partes: string[] = [];
  if (p.responsable) partes.push('Responsable');
  if (p.creo) partes.push(p.responsable ? 'la creó' : 'La creó');
  if (p.enCopia && !p.responsable) partes.push(p.creo ? 'en copia' : 'En copia');
  return partes.join(' · ');
}

/** Un círculo con iniciales; el papel se distingue SOLO por el color de relleno. De tamaño fijo y sin encogerse: nunca sale ovalado, por estrecha que sea la celda. */
export function CirculoPersona({ persona }: { persona: PersonaDeTarea }) {
  // La persona conectada lleva un anillo naranja encima del color de su papel.
  const soyYo = persona.id === getUser()?.id;
  return (
    <span
      className={`pt-av pt-av--${papelPrincipal(persona)}${soyYo ? ' pt-av--yo' : ''}`}
      aria-label={`${soyYo ? 'Tú — ' : ''}${persona.fullName} · ${textoPapeles(persona)}`}
    >
      {inicialesDe(persona.fullName)}
    </span>
  );
}

interface Posicion { top: number; left: number; arriba: boolean }

/**
 * Columna «Personas»: círculos con iniciales; el papel de cada quien se ve por el color de relleno y por el orden. Primero los
 * Responsables (azul oscuro), luego quien la creó (naranja suave) y al final los En copia (gris). Una persona con dos papeles
 * sale una sola vez, con el color más fuerte. Al pasar el mouse (o tocar, en el celular) sale la lista con nombres y papeles.
 */
export function CeldaPersonasTarea({ task }: { task: Task }) {
  const personas = personasDeTarea(task);
  const [pos, setPos] = useState<Posicion | null>(null);
  const raiz = useRef<HTMLSpanElement>(null);

  const mostrar = () => {
    const r = raiz.current?.getBoundingClientRect();
    if (!r) return;
    // Si no cabe debajo (la fila está al pie de la pantalla), se abre hacia arriba.
    // Alto aproximado de la lista (una fila por persona); si no cabe debajo, se abre hacia arriba.
    const abajo = window.innerHeight - r.bottom > personas.length * 26 + 30;
    setPos({ top: abajo ? r.bottom + 6 : r.top - 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 328)), arriba: !abajo });
  };
  const ocultar = () => setPos(null);

  // Mientras la lista está abierta, cualquier desplazamiento la cierra (si no, quedaría flotando fuera de su fila).
  useEffect(() => {
    if (!pos) return;
    window.addEventListener('scroll', ocultar, true);
    return () => window.removeEventListener('scroll', ocultar, true);
  }, [pos]);

  const miId = getUser()?.id;
  const visibles = personas.slice(0, MAX_CIRCULOS);
  // Si yo participo pero quedé dentro del «+N», ocupo el último círculo: lo mío siempre se ve.
  const yo = personas.find((p) => p.id === miId);
  if (yo && !visibles.includes(yo)) visibles[visibles.length - 1] = yo;
  const ocultas = personas.length - visibles.length;

  return (
    <span
      ref={raiz}
      className="pt-pila"
      tabIndex={0}
      role="group"
      aria-label={`Personas de la tarea: ${personas.map((p) => `${p.fullName} (${textoPapeles(p)})`).join('; ')}`}
      onMouseEnter={mostrar}
      onMouseLeave={ocultar}
      onFocus={mostrar}
      onBlur={ocultar}
      onClick={(e) => {
        // En pantallas táctiles (sin «hover») un toque abre la lista en vez de abrir la tarea.
        if (window.matchMedia('(hover: none)').matches) {
          e.stopPropagation();
          if (pos) ocultar();
          else mostrar();
        }
      }}
    >
      {!personas.some((p) => p.responsable) && <span className="pt-av pt-av--nadie" aria-hidden>?</span>}
      {visibles.map((p) => (
        <CirculoPersona key={p.id} persona={p} />
      ))}
      {ocultas > 0 && <span className="pt-mas" aria-hidden>+{ocultas}</span>}

      {pos && createPortal(
        <div
          className="pt-tip"
          role="tooltip"
          style={{ top: pos.top, left: pos.left, transform: pos.arriba ? 'translateY(-100%)' : undefined }}
        >
          {personas.length === 0 && <p>Nadie todavía</p>}
          {personas.map((p) => (
            <p key={p.id} className="pt-tip-fila">
              <span className={`pt-punto pt-punto--${papelPrincipal(p)}`} aria-hidden />
              <span className="pt-tip-nombre">{p.id === miId ? `Tú — ${p.fullName}` : p.fullName}</span>
              <span className="pt-tip-papel">{textoPapeles(p)}</span>
            </p>
          ))}
        </div>,
        document.body,
      )}
    </span>
  );
}

/** Mini leyenda de la columna «Personas», para ponerla bajo la tabla: tres puntos de color, uno por papel. */
export function LeyendaPersonas() {
  return (
    <p className="pt-leyenda">
      <span className="pt-leyenda-titulo">Personas:</span>
      <span className="pt-leyenda-item"><span className="pt-punto pt-punto--yo" aria-hidden /> Tú</span>
      <span className="pt-leyenda-item"><span className="pt-punto pt-punto--resp" aria-hidden /> Responsable (la hace)</span>
      <span className="pt-leyenda-item"><span className="pt-punto pt-punto--creo" aria-hidden /> La creó</span>
      <span className="pt-leyenda-item"><span className="pt-punto pt-punto--copia" aria-hidden /> En copia (solo está al tanto)</span>
    </p>
  );
}

/** Avance 0-100 con su barrita; «—» si todavía nadie lo reportó. */
export function CeldaAvance({ progress }: { progress?: number | null }) {
  if (progress == null) return <span className="complejidad-sin">—</span>;
  return (
    <span className="avance-celda" title={`Avance: ${progress} %`}>
      <span className="avance-barra" aria-hidden>
        <span style={{ width: `${progress}%` }} />
      </span>
      <span className="avance-numero">{progress} %</span>
    </span>
  );
}

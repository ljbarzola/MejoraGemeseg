import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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

/** Cómo se dibuja la persona: relleno azul si es Responsable, gris punteado si solo está En copia; borde naranja si la creó. */
function claseCirculo(p: PersonaDeTarea, esYo: boolean): string {
  const base = p.responsable ? 'pt-av--resp' : p.creo ? 'pt-av--solo-creo' : 'pt-av--copia';
  return `pt-av ${base}${p.creo ? ' pt-av--creo' : ''}${esYo ? ' pt-av--yo' : ''}`;
}

/** Texto de un círculo suelto, para lectores de pantalla: «Tú · Responsable · La creaste». */
function descripcionPersona(p: PersonaDeTarea, esYo: boolean): string {
  const papeles = [p.responsable ? 'Responsable' : '', p.creo ? (esYo ? 'La creaste' : 'La creó') : '', p.enCopia ? 'En copia' : ''].filter(Boolean);
  return `${esYo ? 'Tú' : p.fullName} · ${papeles.join(' · ')}`;
}

/** Un círculo con iniciales. De tamaño fijo y sin encogerse: nunca sale ovalado, por estrecha que sea la celda. */
export function CirculoPersona({ persona, esYo }: { persona: PersonaDeTarea; esYo: boolean }) {
  return (
    <span className={claseCirculo(persona, esYo)} aria-label={descripcionPersona(persona, esYo)}>
      {inicialesDe(persona.fullName)}
    </span>
  );
}

interface Posicion { top: number; left: number; arriba: boolean }

/**
 * Columna «Personas»: círculos con iniciales y el papel de cada quien por color y por orden. Primero los
 * Responsables (azul), luego quien la creó (borde naranja) y al final los que están En copia (gris punteado).
 * Tu círculo lleva un aro y dice «Tú». Al pasar el mouse (o tocar, en el celular) sale la lista completa con nombres.
 */
export function CeldaPersonasTarea({ task, miId }: { task: Task; miId?: number }) {
  const personas = personasDeTarea(task);
  const [pos, setPos] = useState<Posicion | null>(null);
  const raiz = useRef<HTMLSpanElement>(null);

  const mostrar = () => {
    const r = raiz.current?.getBoundingClientRect();
    if (!r) return;
    // Si no cabe debajo (la fila está al pie de la pantalla), se abre hacia arriba.
    const abajo = window.innerHeight - r.bottom > 150;
    setPos({ top: abajo ? r.bottom + 6 : r.top - 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 268)), arriba: !abajo });
  };
  const ocultar = () => setPos(null);

  // Mientras la lista está abierta, cualquier desplazamiento la cierra (si no, quedaría flotando fuera de su fila).
  useEffect(() => {
    if (!pos) return;
    window.addEventListener('scroll', ocultar, true);
    return () => window.removeEventListener('scroll', ocultar, true);
  }, [pos]);

  const nombre = (p: PersonaDeTarea) => (p.id === miId ? 'Tú' : p.fullName);
  const responsables = personas.filter((p) => p.responsable);
  const creador = personas.find((p) => p.creo);
  const enCopia = personas.filter((p) => p.enCopia && !p.responsable);

  const visibles = personas.slice(0, MAX_CIRCULOS);
  const ocultas = personas.length - visibles.length;

  return (
    <span
      ref={raiz}
      className="pt-pila"
      tabIndex={0}
      role="group"
      aria-label={`Personas de la tarea: ${personas.map((p) => descripcionPersona(p, p.id === miId)).join('; ')}`}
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
      {responsables.length === 0 && <span className="pt-av pt-av--nadie" aria-hidden>?</span>}
      {visibles.map((p) => (
        <CirculoPersona key={p.id} persona={p} esYo={p.id === miId} />
      ))}
      {ocultas > 0 && <span className="pt-mas" aria-hidden>+{ocultas}</span>}

      {pos && createPortal(
        <div
          className="pt-tip"
          role="tooltip"
          style={{ top: pos.top, left: pos.left, transform: pos.arriba ? 'translateY(-100%)' : undefined }}
        >
          <p><strong>Responsables:</strong> {responsables.length > 0 ? responsables.map(nombre).join(', ') : 'nadie todavía'}</p>
          <p><strong>Creada por:</strong> {creador ? nombre(creador) : 'sin dato'}</p>
          <p><strong>En copia:</strong> {enCopia.length > 0 ? enCopia.map(nombre).join(', ') : 'nadie'}</p>
        </div>,
        document.body,
      )}
    </span>
  );
}

/** Mini leyenda de la columna «Personas», para ponerla bajo la tabla. */
export function LeyendaPersonas() {
  const ejemplo = (clase: string, letras: string) => <span className={`pt-av ${clase}`} aria-hidden>{letras}</span>;
  return (
    <p className="pt-leyenda">
      <span className="pt-leyenda-titulo">Personas:</span>
      <span className="pt-leyenda-item">{ejemplo('pt-av--resp', 'AB')} Responsable (la hace)</span>
      <span className="pt-leyenda-item">{ejemplo('pt-av--solo-creo pt-av--creo', 'AB')} Quien la creó</span>
      <span className="pt-leyenda-item">{ejemplo('pt-av--copia', 'AB')} En copia (solo está al tanto)</span>
      <span className="pt-leyenda-item">{ejemplo('pt-av--resp pt-av--yo', 'Tú')} Aro azul: eres tú</span>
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

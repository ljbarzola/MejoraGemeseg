import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleHelp, SearchX, X } from 'lucide-react';
import './cacao-ux.css';

/**
 * Piezas visuales del módulo Cacao (2026-12-21). Todas las pantallas las usan para verse igual:
 * secciones de formulario, campos en cuadrícula, datos calculados, fichas de detalle, estados, códigos y cifras.
 * Estilos en `cacao-ux.css`.
 */

export type Tono = 'neutro' | 'espera' | 'info' | 'ok' | 'alerta' | 'naranja' | 'morado';

/** Pastilla de estado. El color solo dice algo: espera (amarillo), ok (verde), alerta (rojo), info (azul). */
export function Estado({ tono = 'neutro', children, title }: { tono?: Tono; children: ReactNode; title?: string }) {
  return <span className={`cc-estado cc-estado--${tono}`} title={title}>{children}</span>;
}

/** Código o id (LIQ-0013, LOTE-2026-00001, #12) en letra monoespaciada. */
export function Codigo({ children, title }: { children: ReactNode; title?: string }) {
  if (children === null || children === undefined || children === '') return <span className="cc-vacio">—</span>;
  return <span className="cc-id" title={title}>{children}</span>;
}

/** Bloque de un formulario con su título (Proveedor · Peso · Calidad…). */
export function Seccion({ titulo, nota, children }: { titulo: string; nota?: ReactNode; children: ReactNode }) {
  return (
    <section className="cc-seccion">
      <div className="cc-seccion-cab">
        <h4 className="cc-seccion-titulo">{titulo}</h4>
        {nota && <span className="cc-seccion-nota">{nota}</span>}
      </div>
      {children}
    </section>
  );
}

/** Cuadrícula de 12 columnas; cada campo dice cuántas ocupa (`ancho`). */
export function Rejilla({ children }: { children: ReactNode }) {
  return <div className="cc-grid">{children}</div>;
}

export type Ancho = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;

/** Un campo con su etiqueta, ayuda corta y error, dentro de la cuadrícula. */
export function Campo({ etiqueta, htmlFor, ancho = 6, obligatorio, ayuda, error, children }: {
  etiqueta: ReactNode; htmlFor?: string; ancho?: Ancho; obligatorio?: boolean; ayuda?: ReactNode; error?: string | false; children: ReactNode;
}) {
  return (
    <div className={`form-group cc-c${ancho}`}>
      <label htmlFor={htmlFor}>{etiqueta}{obligatorio && ' *'}</label>
      {children}
      {error ? <span className="field-error">{error}</span> : ayuda ? <p className="cc-ayuda">{ayuda}</p> : null}
    </div>
  );
}

/** Dato calculado de solo lectura con el mismo alto que un campo (peso neto, total). */
export function Calculado({ etiqueta, valor, sub, ancho = 4 }: { etiqueta: string; valor: ReactNode; sub?: ReactNode; ancho?: Ancho }) {
  return (
    <div className={`cc-calculado cc-c${ancho}`}>
      <span className="cc-campo-etiqueta">{etiqueta}</span>
      <output className="cc-calculado-valor">{valor}{sub && <small>{sub}</small>}</output>
    </div>
  );
}

/** Casilla con su texto y una línea de ayuda opcional. */
export function Casilla({ checked, onChange, children, ayuda, ancho = 12 }: {
  checked: boolean; onChange: (v: boolean) => void; children: ReactNode; ayuda?: ReactNode; ancho?: Ancho;
}) {
  return (
    <label className={`cc-check cc-c${ancho}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}{ayuda && <small>{ayuda}</small>}</span>
    </label>
  );
}

/** Un dato del resumen fijo de la barra de botones de la ventana. */
export function ResumenItem({ etiqueta, valor, fuerte }: { etiqueta: string; valor: ReactNode; fuerte?: boolean }) {
  return (
    <div className={`cc-resumen-item${fuerte ? ' cc-resumen-item--fuerte' : ''}`}>
      <span>{etiqueta}</span>
      <strong>{valor}</strong>
    </div>
  );
}

/** Ficha de detalle: etiquetas y valores en pares, en dos (o tres) columnas. */
export function Ficha({ children, columnas = 2 }: { children: ReactNode; columnas?: 2 | 3 }) {
  return <dl className={columnas === 3 ? 'cc-ficha cc-ficha--3' : 'cc-ficha'}>{children}</dl>;
}

export function Par({ etiqueta, children, total, ayuda }: { etiqueta: string; children: ReactNode; total?: boolean; ayuda?: string }) {
  return (
    <div className={total ? 'cc-par cc-par--total' : 'cc-par'}>
      <dt>{etiqueta}{ayuda && <Ayuda texto={ayuda} />}</dt>
      <dd>{children === null || children === undefined || children === '' ? <span className="cc-vacio">—</span> : children}</dd>
    </div>
  );
}

/** Tarjeta blanca de una pantalla de detalle, con su título. */
export function Tarjeta({ titulo, acciones, children }: { titulo?: string; acciones?: ReactNode; children: ReactNode }) {
  return (
    <section className="cc-ficha-tarjeta">
      {titulo && (acciones ? (
        <div className="cc-seccion-cab" style={{ marginBottom: 12 }}><h2>{titulo}</h2>{acciones}</div>
      ) : <h2>{titulo}</h2>)}
      {children}
    </section>
  );
}

/**
 * Aviso de éxito ÚNICO del módulo (2026-12-21): toda acción que guarda (recepción, cliente, anticipo, precio, pago,
 * liquidación, embarque) lo muestra igual, arriba de la tabla: «✓ Recepción registrada» + enlace opcional + cerrar.
 * Se cierra solo a los 8 s. Uso: `const exito = useAvisoExito();` … `exito.mostrar('Pago registrado')` … `{exito.aviso}`.
 */
export function useAvisoExito() {
  const [msg, setMsg] = useState<{ texto: ReactNode; accion?: ReactNode; n: number } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = window.setTimeout(() => setMsg(null), 8000);
    return () => window.clearTimeout(t);
  }, [msg]);
  const aviso = msg ? (
    <div className="cc-exito" role="status" key={msg.n}>
      <CheckCircle2 size={16} aria-hidden className="cc-exito-icono" />
      <span>{msg.texto}</span>
      {msg.accion}
      <button type="button" className="cc-exito-cerrar" onClick={() => setMsg(null)} title="Cerrar aviso" aria-label="Cerrar aviso"><X size={14} aria-hidden /></button>
    </div>
  ) : null;
  return { aviso, mostrar: (texto: ReactNode, accion?: ReactNode) => setMsg({ texto, accion, n: Date.now() }), cerrar: () => setMsg(null) };
}

/**
 * Icono de ayuda con una línea simple que explica un término técnico (Tara, Castigo, Kárdex…). Va junto a una
 * etiqueta o una cabecera de tabla; el texto sale al pasar el mouse (title) y lo lee el lector de pantalla.
 */
export function Ayuda({ texto }: { texto: string }) {
  return (
    <span className="cc-ayuda-icono" title={texto} aria-label={texto} role="img" tabIndex={0} onClick={(e) => e.stopPropagation()}>
      <CircleHelp size={13} aria-hidden />
    </span>
  );
}

/** Pantalla de detalle cuyo registro no existe (id inventado o ya borrado): tarjeta con el mensaje y el camino de vuelta. */
export function NoEncontrado({ titulo, mensaje, volverA, volverTexto }: { titulo: string; mensaje: string; volverA: string; volverTexto: string }) {
  return (
    <div className="page-container">
      <section className="cc-ficha-tarjeta cc-no-encontrado" role="alert">
        <SearchX size={30} aria-hidden className="cc-no-encontrado-icono" />
        <h2>{titulo}</h2>
        <p>{mensaje}</p>
        <Link to={volverA} className="auth-btn">{volverTexto}</Link>
      </section>
    </div>
  );
}

/** ¿El id de la ruta es un número entero positivo? Si no, ni se le pide ese registro al servidor. */
export const esIdValido = (id: string | undefined): id is string => !!id && /^\d+$/.test(id) && Number(id) > 0;

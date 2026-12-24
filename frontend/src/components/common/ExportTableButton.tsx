import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, GripVertical, X } from 'lucide-react';
import { exportarTablaVentas, getHistorialesParaExportar, libroAPdf, type HistorialFilaPedido } from '../../services/ventas.service';

export interface ExportableColumn {
  key: string;
  label: string;
}

type Valor = string | number | null | undefined;

/** Una tabla que se puede elegir en la ventana (además de la principal del botón). */
export interface TablaExportar<T = any> { // eslint-disable-line @typescript-eslint/no-explicit-any
  /** Cómo se llama en «¿Qué quieres descargar?». */
  nombre: string;
  columns: ExportableColumn[];
  defaultKeys: string[];
  rows: T[];
  getValue: (row: T, key: string) => Valor;
  historial?: (row: T) => Omit<HistorialFilaPedido, 'fila'>;
  excel?: (columnas: ExportableColumn[], filas: T[]) => Promise<void>;
}

/**
 * Archivo ya diseñado (informe de varias hojas, rol, horario...): no se eligen columnas, solo el formato. Sin `pdf`
 * propio, el PDF se saca del mismo Excel en el servidor.
 */
export interface DocumentoExportar {
  nombre: string;
  detalle: string;
  excel: () => Promise<{ blob: Blob; nombre: string }>;
  pdf?: () => Promise<{ blob: Blob; nombre: string }>;
}

/** Arma una tabla para la ventana a partir de «título → valor» (los montos y cantidades, como número). */
export function tablaExportar<T>(nombre: string, rows: T[], columnas: [string, (fila: T) => Valor][]): TablaExportar<T> {
  const valores = new Map(columnas);
  return {
    nombre,
    rows,
    columns: columnas.map(([label]) => ({ key: label, label })),
    defaultKeys: columnas.map(([label]) => label),
    getValue: (fila, key) => valores.get(key)?.(fila),
  };
}

/** Columna extra con lo que se hizo (etapas, notas, llamadas...); la arma el servidor al exportar. */
const CLAVE_HISTORIAL = 'historial';
const COLUMNA_HISTORIAL: ExportableColumn = { key: CLAVE_HISTORIAL, label: 'Historial (etapas, notas, llamadas)' };
type Formato = 'xlsx' | 'pdf' | 'csv';

const FORMATOS: { key: Formato; label: string; ayuda: string }[] = [
  { key: 'xlsx', label: 'Excel', ayuda: '.xlsx' },
  { key: 'pdf', label: 'PDF', ayuda: 'para imprimir' },
  { key: 'csv', label: 'CSV', ayuda: 'para pasar a otro sistema' },
];

// Los mismos límites que valida el servidor (ExportarTablaDto); el CSV se arma aquí y no los tiene.
const MAX_FILAS = 20000;
const MAX_COLUMNAS = 60;
const miles = (n: number) => n.toLocaleString('es-EC');

const hoyArchivo = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const nombreArchivo = (titulo: string, ext: string) =>
  `${titulo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')}_${hoyArchivo()}.${ext}`;

const descargar = (blob: Blob, nombre: string) => {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
};

// BOM al inicio: sin él Excel abre el CSV con las tildes y la ñ rotas.
const aCsv = (cols: ExportableColumn[], filas: Record<string, string | number>[]) => {
  const celda = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lineas = [cols.map((c) => celda(c.label)).join(',')];
  for (const f of filas) lineas.push(cols.map((c) => celda(f[c.key])).join(','));
  return '﻿' + lineas.join('\r\n');
};

/**
 * Botón "Exportar" (flechita hacia abajo) para cualquier tabla de listado.
 * ÚSALO junto a "Columnas" y "Limpiar filtros" en la barra de filtros: abre una
 * ventana donde se eligen las columnas, su orden y el formato (Excel, PDF o
 * CSV). Es LA ventana de exportar de la app: ningún botón descarga sin pasar
 * por ella (2026-12-24). Exporta EXACTAMENTE las filas que la tabla muestra con los filtros y el
 * orden de ese momento.
 *
 *  - `columns`: todas las columnas que se pueden exportar (incluida la
 *    principal, que en la pantalla es fija) y `defaultKeys` las que vienen
 *    marcadas, en su orden: normalmente las que la persona ya ve.
 *  - `historial` (opcional): si se pasa, aparece la columna «Historial» con los
 *    cambios de etapa, notas, llamadas, reuniones y motivos de cierre. Dice, por
 *    fila, de qué oportunidad, posible cliente o empresa/persona es.
 *  - `getValue` devuelve el valor de una celda como TEXTO PLANO (la tabla
 *    dibuja JSX, aquí solo sirve lo que se pueda escribir en un archivo).
 *  - `excel` (opcional): arma el Excel en el navegador cuando la tabla necesita
 *    celdas con formato propio (fechas, dinero). PDF y CSV usan `getValue`.
 *  - `otrasTablas` y `documento`: si la pantalla tiene varias tablas o un informe ya armado, se eligen dentro de la
 *    misma ventana. Con solo `documento` (sin `columns`) la ventana pide nada más el formato.
 *
 * El Excel y el PDF los arma el servidor (`POST /exportar-tabla`, que no pide permiso de ningún módulo); el CSV
 * se genera aquí mismo.
 */
export default function ExportTableButton<T>({
  titulo,
  columns,
  defaultKeys,
  rows,
  getValue,
  historial,
  disabled,
  disabledTitle,
  etiqueta,
  ruta,
  excel,
  nombreTabla,
  otrasTablas,
  documento,
  className = 'btn-secondary',
}: {
  /** Nombre del listado: va en el título del archivo y del PDF («Oportunidades»). */
  titulo: string;
  columns?: ExportableColumn[];
  defaultKeys?: string[];
  rows?: T[];
  getValue?: (row: T, key: string) => Valor;
  historial?: (row: T) => Omit<HistorialFilaPedido, 'fila'>;
  disabled?: boolean;
  /** Por qué está deshabilitado (si lo está por otra razón que no haber filas). */
  disabledTitle?: string;
  /** Ruta que arma el Excel y el PDF, si quien exporta puede no tener permiso de Ventas. */
  ruta?: string;
  /** Texto visible junto al icono («Exportar»): sin él el botón es solo el icono. */
  etiqueta?: string;
  excel?: (columnas: ExportableColumn[], filas: T[]) => Promise<void>;
  /** Cómo se llama la tabla principal cuando hay más de una opción. */
  nombreTabla?: string;
  otrasTablas?: TablaExportar[];
  documento?: DocumentoExportar;
  className?: string;
}) {
  const [abierto, setAbierto] = useState(false);
  const tablas: TablaExportar[] = [
    ...(columns && rows && getValue
      ? [{ nombre: nombreTabla ?? 'La tabla que ves', columns, defaultKeys: defaultKeys ?? columns.map((c) => c.key), rows, getValue, historial, excel } as TablaExportar]
      : []),
    ...(otrasTablas ?? []),
  ];
  const sinFilas = !documento && tablas.every((t) => t.rows.length === 0);
  return (
    <>
      <button
        type="button"
        className={`${className}${etiqueta ? '' : ' icon-btn'} btn-exportar`}
        style={etiqueta ? { display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' } : undefined}
        onClick={() => setAbierto(true)}
        disabled={disabled || sinFilas}
        title={disabled ? disabledTitle ?? 'No se puede exportar ahora' : sinFilas ? 'No hay filas para exportar' : 'Descargar en Excel o PDF'}
        aria-label={etiqueta ?? 'Exportar'}
      >
        <ArrowDownToLine size={16} />{etiqueta && <span className="btn-exportar-txt">{etiqueta}</span>}
      </button>
      {abierto && <ExportModal titulo={titulo} tablas={tablas} documento={documento} ruta={ruta} onClose={() => setAbierto(false)} />}
    </>
  );
}

const TABLA_VACIA: TablaExportar = { nombre: '', columns: [], defaultKeys: [], rows: [], getValue: () => '' };

function ExportModal({
  titulo,
  tablas,
  documento,
  ruta,
  onClose,
}: {
  titulo: string;
  tablas: TablaExportar[];
  documento?: DocumentoExportar;
  ruta?: string;
  onClose: () => void;
}) {
  // Qué se descarga: el índice de la tabla, o `tablas.length` para el documento ya armado.
  const [opcion, setOpcion] = useState(() => {
    const conFilas = tablas.findIndex((t) => t.rows.length > 0);
    return conFilas >= 0 ? conFilas : tablas.length;
  });
  const esDocumento = !!documento && opcion >= tablas.length;
  const tabla = tablas[opcion] ?? TABLA_VACIA;
  const { rows, getValue, historial, excel } = tabla;
  const columns = historial ? [...tabla.columns, COLUMNA_HISTORIAL] : tabla.columns;
  // Cada tabla recuerda sus columnas elegidas mientras la ventana está abierta.
  const [elegidas, setElegidas] = useState<Record<number, string[]>>({});
  const seleccion = elegidas[opcion] ?? tabla.defaultKeys.filter((k) => columns.some((c) => c.key === k));
  const setSeleccion = (cambio: (prev: string[]) => string[]) => setElegidas((todas) => ({ ...todas, [opcion]: cambio(todas[opcion] ?? seleccion) }));
  const [formato, setFormato] = useState<Formato>('xlsx');
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState('');
  const [arrastrando, setArrastrando] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  // El cuerpo de la ventana tiene scroll: si el aviso sale arriba y la persona ya
  // bajó al botón, no lo vería y creería que no pasó nada.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // La ventana puede abrirse sobre otra (una lista en un modal): Escape cierra solo esta.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose]);

  const porClave = new Map(columns.map((c) => [c.key, c]));
  const activas = seleccion.map((k) => porClave.get(k)).filter((c): c is ExportableColumn => !!c);
  const disponibles = columns.filter((c) => !seleccion.includes(c.key));

  const mover = (desde: number, hasta: number) => {
    if (desde === hasta || hasta < 0 || hasta >= seleccion.length) return;
    setSeleccion((prev) => {
      const next = [...prev];
      const [x] = next.splice(desde, 1);
      next.splice(hasta, 0, x);
      return next;
    });
  };

  const armarFilas = async (): Promise<Record<string, string | number>[]> => {
    // El historial no está en la tabla: se pide al servidor solo si se eligió esa columna.
    let historiales: Record<string, string> = {};
    if (historial && activas.some((c) => c.key === CLAVE_HISTORIAL)) {
      historiales = await getHistorialesParaExportar(rows.map((r, i) => ({ fila: String(i), ...historial(r) })));
    }
    return rows.map((r, i) => {
      const fila: Record<string, string | number> = {};
      for (const c of activas) fila[c.key] = c.key === CLAVE_HISTORIAL ? historiales[String(i)] ?? '' : getValue(r, c.key) ?? '';
      return fila;
    });
  };

  const bajarDocumento = async (doc: DocumentoExportar) => {
    if (formato === 'pdf' && doc.pdf) {
      const a = await doc.pdf();
      descargar(a.blob, a.nombre);
      return;
    }
    const a = await doc.excel();
    if (formato === 'pdf') descargar(await libroAPdf(a.blob, titulo), a.nombre.replace(/\.xlsx$/i, '.pdf'));
    else descargar(a.blob, a.nombre);
  };

  const exportar = async () => {
    if (esDocumento) {
      setError('');
      setExportando(true);
      try {
        await bajarDocumento(documento);
        onClose();
      } catch {
        setError('No se pudo generar el archivo. Inténtalo de nuevo.');
      } finally {
        setExportando(false);
      }
      return;
    }
    if (activas.length === 0) { setError('Elige al menos una columna.'); return; }
    const loArmaElServidor = formato === 'pdf' || (formato === 'xlsx' && !excel);
    if (loArmaElServidor && rows.length > MAX_FILAS) {
      setError(`Son ${miles(rows.length)} filas y un Excel o PDF admite hasta ${miles(MAX_FILAS)}. Filtra la tabla y vuelve a exportar.`);
      return;
    }
    if (loArmaElServidor && activas.length > MAX_COLUMNAS) {
      setError(`Elegiste ${activas.length} columnas y un Excel o PDF admite hasta ${MAX_COLUMNAS}. Quita algunas.`);
      return;
    }
    setError('');
    setExportando(true);
    try {
      if (formato === 'xlsx' && excel) {
        await excel(activas, rows);
        onClose();
        return;
      }
      const filas = await armarFilas();
      if (formato === 'csv') {
        descargar(new Blob([aCsv(activas, filas)], { type: 'text/csv;charset=utf-8' }), nombreArchivo(titulo, 'csv'));
      } else {
        const blob = await exportarTablaVentas(formato, titulo, activas, filas, ruta);
        descargar(blob, nombreArchivo(titulo, formato));
      }
      onClose();
    } catch (e) {
      const muyGrande = (e as { response?: { status?: number } })?.response?.status === 413;
      setError(muyGrande
        ? 'El archivo es demasiado grande. Filtra la tabla o quita columnas y vuelve a exportar.'
        : 'No se pudo generar el archivo. Inténtalo de nuevo.');
    } finally {
      setExportando(false);
    }
  };

  const vista = rows.slice(0, 5);

  return createPortal(
    // stopPropagation: en React el clic del fondo sube hasta el modal que abrió esta ventana y lo cerraría también.
    <div className="modal-overlay" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal modal-lg" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ArrowDownToLine size={17} /> Exportar {titulo.toLowerCase()}
          </h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>

        <div className="modal-body">
          {tablas.length + (documento ? 1 : 0) > 1 && (
            <div role="radiogroup" aria-label="¿Qué quieres descargar?" style={{ marginBottom: 14 }}>
              <p style={{ margin: '0 0 8px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>¿Qué quieres descargar?</p>
              <div style={{ display: 'flex', gap: '8px 18px', flexWrap: 'wrap' }}>
                {[...tablas.map((t) => ({ nombre: t.nombre, vacia: t.rows.length === 0 })), ...(documento ? [{ nombre: documento.nombre, vacia: false }] : [])].map((o, i) => (
                  <label key={o.nombre} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', cursor: o.vacia ? 'default' : 'pointer', opacity: o.vacia ? 0.5 : 1 }}>
                    <input type="radio" name="contenido-exportar" checked={opcion === i} disabled={o.vacia}
                      onChange={() => { setOpcion(i); setError(''); if (documento && i >= tablas.length && formato === 'csv') setFormato('xlsx'); }} />
                    {o.nombre}
                  </label>
                ))}
              </div>
            </div>
          )}

          <p style={{ margin: '0 0 14px', fontSize: '0.85rem', color: '#718096' }}>
            {esDocumento ? documento.detalle : (
              <>Se exportan las <strong>{rows.length}</strong> fila(s) que ves ahora en la tabla, con los filtros y el orden aplicados. Elige las columnas y arrástralas para cambiar su orden.</>
            )}
          </p>

          {error && <div ref={errorRef} className="form-error" style={{ marginBottom: 12 }}>{error}</div>}

          {!esDocumento && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 18 }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, margin: '0 0 8px' }}>
                <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>Disponibles</p>
                {disponibles.length > 1 && (
                  <button type="button" className="enlace-tabla" style={{ fontSize: '0.78rem', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                    onClick={() => setSeleccion((prev) => [...prev, ...disponibles.map((c) => c.key)])}>
                    Agregar todas
                  </button>
                )}
              </div>
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, minHeight: 160, maxHeight: 220, overflowY: 'auto', padding: 6 }}>
                {disponibles.length === 0 ? (
                  <p style={{ fontSize: '0.78rem', color: '#a0aec0', padding: 8 }}>Ya agregaste todas las columnas.</p>
                ) : (
                  disponibles.map((c) => (
                    <button
                      key={c.key}
                      type="button"
                      onClick={() => setSeleccion((prev) => [...prev, c.key])}
                      className="btn-secondary"
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '6px 8px', marginBottom: 2, border: 'none', background: 'none', fontSize: '0.82rem' }}
                    >
                      + {c.label}
                    </button>
                  ))
                )}
              </div>
            </div>

            <div>
              <p style={{ margin: '0 0 8px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>
                Se exportan <span style={{ fontWeight: 400, color: '#a0aec0' }}>(arrastra para ordenar)</span>
              </p>
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 8, minHeight: 160, maxHeight: 220, overflowY: 'auto', padding: 6 }}>
                {activas.length === 0 ? (
                  <p style={{ fontSize: '0.78rem', color: '#a0aec0', padding: 8 }}>Agrega columnas desde la izquierda.</p>
                ) : (
                  activas.map((c, i) => (
                    <div
                      key={c.key}
                      draggable
                      onDragStart={() => setArrastrando(i)}
                      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                      onDrop={(e) => { e.preventDefault(); if (arrastrando !== null) mover(arrastrando, i); setArrastrando(null); }}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', marginBottom: 2, background: 'white', border: '1px solid #e2e8f0', borderRadius: 6, cursor: 'grab', fontSize: '0.82rem' }}
                    >
                      <span
                        tabIndex={0}
                        role="button"
                        aria-label={`Mover ${c.label}`}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowUp') { e.preventDefault(); mover(i, i - 1); }
                          if (e.key === 'ArrowDown') { e.preventDefault(); mover(i, i + 1); }
                        }}
                        style={{ display: 'inline-flex' }}
                      >
                        <GripVertical size={13} color="#a0aec0" style={{ flexShrink: 0 }} />
                      </span>
                      <span style={{ flex: 1 }}>{c.label}</span>
                      <button
                        type="button"
                        onClick={() => setSeleccion((prev) => prev.filter((k) => k !== c.key))}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#a0aec0', padding: 0, display: 'inline-flex' }}
                        title="Quitar"
                        aria-label={`Quitar ${c.label}`}
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>}

          <div style={{ marginBottom: 18 }}>
            <p style={{ margin: '0 0 8px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>Formato</p>
            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
              {FORMATOS.filter((f) => !esDocumento || f.key !== 'csv').map((f) => (
                <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.85rem', cursor: 'pointer' }}>
                  <input type="radio" name="formato-exportar" checked={formato === f.key} onChange={() => setFormato(f.key)} />
                  {f.label} <span style={{ color: '#a0aec0', fontSize: '0.75rem' }}>({f.ayuda})</span>
                </label>
              ))}
            </div>
          </div>

          {!esDocumento && <div>
            <p style={{ margin: '0 0 8px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>
              Vista previa {rows.length > 5 && <span style={{ fontWeight: 400, color: '#a0aec0' }}>(primeras 5 filas de {rows.length})</span>}
            </p>
            {activas.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: '#a0aec0' }}>Elige al menos una columna para ver la vista previa.</p>
            ) : (
              <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.75rem' }}>
                  <thead>
                    <tr style={{ background: '#f7fafc' }}>
                      {activas.map((c) => (
                        <th key={c.key} style={{ padding: '6px 10px', textAlign: 'left', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {vista.map((r, i) => (
                      <tr key={i}>
                        {activas.map((c) => (
                          <td key={c.key} style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {c.key === CLAVE_HISTORIAL ? 'Se completa al exportar' : String(getValue(r, c.key) ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>}
        </div>

        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="auth-btn" onClick={exportar} disabled={exportando || (!esDocumento && activas.length === 0)}>
            {exportando ? 'Generando...' : `Descargar ${FORMATOS.find((f) => f.key === formato)!.label}`}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

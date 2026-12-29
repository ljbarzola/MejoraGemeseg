import { useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, X } from 'lucide-react';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ErrorBanner from '../../components/common/ErrorBanner';
import type { FilaImportacion, ResultadoImportacionCacao } from '../../services/cacao.service';
import { apiErrorMessage } from './utils';
import { useTablaCacao } from './useTablaCacao';
import { Estado, type Tono } from './ui';

const MAX_MB = 2;

const ESTADO: Record<FilaImportacion['estado'], { label: string; tono: Tono; orden: number }> = {
  ERROR: { label: 'Con error', tono: 'alerta', orden: 0 },
  DUPLICADA: { label: 'Duplicada', tono: 'espera', orden: 1 },
  VALIDA: { label: 'Válida', tono: 'ok', orden: 2 },
};

interface Props {
  titulo: string;
  /** Qué hace la importación, en una frase. */
  descripcion: string;
  /** Una clave corta única para guardar las columnas de la vista previa por persona. */
  clave: string;
  /** Cómo se llaman lo principal y el detalle de cada fila en la vista previa. */
  etiquetaReferencia: string;
  etiquetaDetalle: string;
  /** «proveedores», «tickets»: para los textos de los botones. */
  plural: string;
  nombrePlantilla: string;
  descargarPlantilla: () => Promise<Blob>;
  importar: (archivo: File, confirmar: boolean) => Promise<ResultadoImportacionCacao>;
  onClose: () => void;
  /** Se llama cuando ya se crearon (para que la lista se recargue). */
  onDone: () => void;
}

/**
 * Importa desde una hoja de cálculo en dos pasos, igual para proveedores y para tickets: 1) se elige el archivo y se ve
 * una vista previa (válidas / con error / duplicadas, con el motivo de cada fila) sin guardar nada;
 * 2) se confirma y se crean solo las válidas, todas o ninguna.
 */
export default function ImportarCacaoModal(p: Props) {
  const [archivo, setArchivo] = useState<File | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacionCacao | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const hecho = !!resultado?.confirmado;

  async function descargar() {
    setError('');
    try {
      const blob = await p.descargarPlantilla();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = p.nombrePlantilla;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(apiErrorMessage(err, 'No se pudo descargar la plantilla. Inténtalo de nuevo.'));
    }
  }

  async function elegir(f: File | null) {
    setResultado(null);
    setError('');
    setArchivo(f);
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) {
      setError(`El archivo pesa ${(f.size / 1024 / 1024).toFixed(1)} MB y el máximo es ${MAX_MB} MB. Divídelo en partes más chicas.`);
      return;
    }
    if (!/\.(xlsx|csv)$/i.test(f.name)) {
      setError('El archivo debe ser una hoja de cálculo .xlsx (o un CSV). Descarga la plantilla y copia tus datos en ella.');
      return;
    }
    setCargando(true);
    try {
      setResultado(await p.importar(f, false));
    } catch (err) {
      setError(apiErrorMessage(err, 'No se pudo leer el archivo. Revisa que sea la plantilla.'));
    } finally {
      setCargando(false);
    }
  }

  async function confirmar() {
    if (!archivo) return;
    setCargando(true);
    setError('');
    try {
      setResultado(await p.importar(archivo, true));
      p.onDone();
    } catch (err) {
      setError(apiErrorMessage(err, `No se pudo importar. No se guardó ningún ${p.plural === 'tickets' ? 'ticket' : 'registro'}.`));
    } finally {
      setCargando(false);
    }
  }

  const r = resultado;
  const filas = r?.filas ?? [];

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<FilaImportacion>({
    recordar: false, // ventana: cada vez puede ser de otra cosa
    clave: p.clave,
    filas,
    idFila: (f) => f.fila,
    ordenInicial: 'estado',
    principal: { key: 'fila', filtro: { tipo: 'numero', getValue: (f) => f.fila }, ancho: 70, label: 'Fila', orden: (f) => f.fila, celda: (f) => <span className="cc-num">{f.fila}</span> },
    columnas: [
      {
        key: 'estado', filtro: { tipo: 'valores', orden: ['Con error', 'Duplicada', 'Válida'], getValues: (f) => ESTADO[f.estado].label },
        excel: { valor: (f) => ESTADO[f.estado].label }, ancho: 140, label: 'Estado', orden: (f) => ESTADO[f.estado].orden,
        celda: (f) => <Estado tono={ESTADO[f.estado].tono}>{ESTADO[f.estado].label}</Estado>,
      },
      { key: 'referencia', filtro: { tipo: 'texto', getValue: (f) => f.referencia }, ancho: 150, label: p.etiquetaReferencia, orden: (f) => f.referencia, celda: (f) => f.referencia },
      { key: 'detalle', filtro: { tipo: 'texto', getValue: (f) => f.detalle }, ancho: 220, label: p.etiquetaDetalle, orden: (f) => f.detalle, celda: (f) => f.detalle || <span className="cc-vacio">—</span> },
      { key: 'mensaje', filtro: { tipo: 'texto', getValue: (f) => f.mensaje }, ancho: 340, label: 'Qué pasa', orden: (f) => f.mensaje, celda: (f) => f.mensaje || <span className="cc-vacio">—</span> },
    ],
  });

  return (
    <div className="modal-overlay" onClick={() => { if (!cargando) p.onClose(); }}>
      <div className="modal modal-ventas-lg cc-modal" role="dialog" aria-modal="true" aria-label={p.titulo} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{p.titulo}</h3>
          <button type="button" className="modal-close" onClick={p.onClose} disabled={cargando} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />

          {!hecho && (
            <>
              <p style={{ margin: '0 0 12px', color: '#4a5568', fontSize: '0.9rem' }}>{p.descripcion}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <button type="button" className="btn-secondary" onClick={descargar} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Download size={16} aria-hidden /> 1. Descargar plantilla
                </button>
                <label className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <FileSpreadsheet size={16} aria-hidden /> {archivo ? '2. Elegir otro archivo' : '2. Subir archivo'}
                  <input type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={(e) => { void elegir(e.target.files?.[0] ?? null); e.target.value = ''; }} />
                </label>
                {archivo && <span style={{ fontSize: '0.85rem', color: '#718096' }}>{archivo.name}</span>}
              </div>
            </>
          )}

          {cargando && <div className="loading-state" style={{ marginTop: 16 }}>{hecho ? 'Guardando…' : 'Revisando el archivo…'}</div>}

          {r && !cargando && (
            <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              {hecho ? (
                <div className="cc-pos" style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 600 }}>
                  <CheckCircle2 size={18} /> Listo: se {r.resumen.creadas === 1 ? 'creó' : 'crearon'} {r.resumen.creadas} {r.resumen.creadas === 1 ? p.plural.replace(/s$/, '') : p.plural}.
                  {r.resumen.conError + r.resumen.duplicadas > 0 && <span style={{ fontWeight: 400, color: '#718096' }}> Las demás filas no se guardaron (ver abajo).</span>}
                </div>
              ) : (
                <div style={{ fontSize: '0.9rem', color: '#2d3748' }}>
                  Vista previa: <strong>nada se ha guardado todavía</strong>. Revisa las filas y confirma para crear solo las válidas.
                </div>
              )}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <Estado>{r.resumen.total} filas en el archivo</Estado>
                <Estado tono={ESTADO.VALIDA.tono}>{r.resumen.validas} válidas</Estado>
                <Estado tono={ESTADO.ERROR.tono}>{r.resumen.conError} con error</Estado>
                <Estado tono={ESTADO.DUPLICADA.tono}>{r.resumen.duplicadas} duplicadas</Estado>
              </div>
              {r.columnasIgnoradas.length > 0 && (
                <div style={{ fontSize: '0.82rem', color: '#718096' }}>Columnas que no son de la plantilla y se ignoraron: {r.columnasIgnoradas.join(', ')}.</div>
              )}
              <div className="filter-bar">
                <div className="filter-bar-fields">{buscador}</div>
                <div className="filter-bar-actions">
                  {selectorColumnas}
                  {botonExportar}
                  <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
                </div>
              </div>
              {tabla}
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={p.onClose} disabled={cargando}>{hecho ? 'Cerrar' : 'Cancelar'}</button>
          {!hecho && (
            <button type="button" className="auth-btn" disabled={!r || cargando || r.resumen.validas === 0} onClick={confirmar}>
              {r && r.resumen.validas === 0 ? `No hay ${p.plural} válidos para crear` : `Crear ${r?.resumen.validas ?? ''} ${p.plural} válidos`.replace('  ', ' ')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

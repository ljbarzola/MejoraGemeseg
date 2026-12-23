import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Upload, X } from 'lucide-react';
import { formatBytes } from '../../utils/formatoCampo';
import '../documentos/biblioteca/documentos.css';
import ErrorBanner from '../common/ErrorBanner';
import HistorialEntrega from './HistorialEntrega';
import { getVigentes } from '../../services/documentos.service';
import type { DocumentoVigente } from '../../types/documentos';
import { entregarDocumento, pedirRevisionIA, subirArchivoEntrega } from '../../services/contratacion-publica.service';
import type { CPEstadoEntrega, CPSolicitudMensual } from '../../types/contratacion-publica';
import { ARCHIVOS_ACEPTADOS, formatoFecha, mensajeError } from '../../utils/entregasCp';

/** Lo mínimo que hace falta para entregar un documento (sirve para el detalle de la entidad y para "Por entregar"). */
export interface DocumentoPorEntregar {
  id: number;
  nombre: string;
  descripcion: string | null;
  fechaLimite: string;
  estado: CPEstadoEntrega;
  motivoRechazo: string | null;
  /** 'ARCHIVO' = ya hay un archivo entregado antes en Drive (se pregunta si se reemplaza). */
  origen?: 'ARCHIVO' | 'ENLACE' | 'NOTA' | null;
  /** Datos de «Documentos»: de qué tipo es lo pedido, si exige archivo y si es la renovación de un documento. */
  tipoId?: number | null;
  tipoNombre?: string | null;
  tipoExigeArchivo?: boolean;
  renovacion?: boolean;
}

/** Mismo límite que «Subir documento» y que el servidor (2026-12-21). */
const MAX_ENTREGA_BYTES = 10 * 1024 * 1024;

export default function EntregarModal({
  entrega,
  onCancel,
  onEntregada,
}: {
  entrega: DocumentoPorEntregar;
  onCancel: () => void;
  onEntregada: (s: CPSolicitudMensual) => void;
}) {
  const [url, setUrl] = useState('');
  const [modo, setModo] = useState<'archivo' | 'nota' | 'vigente'>('archivo');
  const [nota, setNota] = useState('');
  const [vigentes, setVigentes] = useState<DocumentoVigente[]>([]);
  const [versionElegida, setVersionElegida] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // Entregar sin archivo (solo una nota) vale cuando el tipo de documento no exige archivo; «Usar el vigente», cuando ya hay uno
  // de ese tipo (no en una renovación: ahí hay que traer el documento nuevo).
  const puedeNota = !entrega.tipoExigeArchivo;
  const puedeVigente = !!entrega.tipoId && !entrega.renovacion && vigentes.length > 0;
  const [origen, setOrigen] = useState<'ARCHIVO' | 'ENLACE'>('ARCHIVO');
  // Subir archivo o pegar enlace (2026-12-21): el mismo botón «Elegir archivo» de «Subir documento», sin el campo del navegador.
  const [subido, setSubido] = useState<{ nombre: string; peso: number } | null>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [errorArchivo, setErrorArchivo] = useState('');
  const archivoRef = useRef<HTMLInputElement>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  // Con un archivo anterior en Drive hay que decidir qué hacer con él. Sin opción
  // marcada de entrada: una de ellas borra un archivo, así que se elige a propósito.
  const hayAnterior = entrega.origen === 'ARCHIVO';
  const [queHacerConAnterior, setQueHacerConAnterior] = useState<'reemplazar' | 'conservar' | null>(null);

  useEffect(() => {
    if (!entrega.tipoId || entrega.renovacion) return;
    getVigentes(entrega.tipoId).then(setVigentes).catch((err) => console.error(err));
  }, [entrega.tipoId, entrega.renovacion]);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const entregar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (modo === 'archivo' && !url.trim()) { setErrorArchivo(origen === 'ARCHIVO' ? 'Elige el archivo que entregas.' : 'Pega el enlace del documento.'); return; }
    if (modo === 'nota' && nota.trim().length < 3) { setError('Escribe una nota que diga qué entregas (por ejemplo «Carpeta lista en la oficina»).'); return; }
    if (modo === 'vigente' && versionElegida === null) { setError('Elige cuál documento vigente entregas.'); return; }
    if (hayAnterior && !queHacerConAnterior) {
      setError('Elige qué hacer con el archivo anterior: reemplazarlo o conservar ambos.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      const base = modo === 'nota' ? { origen: 'NOTA' as const, nota: nota.trim() }
        : modo === 'vigente' ? { origen: 'ARCHIVO' as const, usarVersionId: versionElegida ?? undefined }
        : { origen, url: url.trim() };
      const entregada = await entregarDocumento(entrega.id, {
        ...base,
        ...(hayAnterior ? { reemplazarAnterior: queHacerConAnterior === 'reemplazar' } : {}),
      });
      // El agente revisor lee el archivo mientras la persona sigue con lo suyo: es una petición
      // aparte (no frena la entrega) y si falla no importa, quien aprueba la puede pedir desde su panel.
      if (modo === 'archivo' && origen === 'ARCHIVO') void pedirRevisionIA(entrega.id).catch(() => undefined);
      onEntregada(entregada);
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo registrar la entrega.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Entregar documento</h3>
          <button className="modal-close" onClick={onCancel}><X size={16} /></button>
        </div>
        <form onSubmit={entregar}>
          <div className="modal-body">
            <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
            <p style={{ margin: '0 0 4px', fontWeight: 700 }}>{entrega.nombre}</p>
            {entrega.descripcion && <p style={{ margin: '0 0 8px', fontSize: '0.85rem', color: '#4a5568' }}>{entrega.descripcion}</p>}
            <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: '#718096' }}>Fecha límite: {formatoFecha(entrega.fechaLimite)}</p>
            {entrega.estado === 'RECHAZADO' && entrega.motivoRechazo && (
              <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: 8, padding: '8px 12px', fontSize: '0.82rem', marginBottom: 12 }}>
                Fue rechazado: {entrega.motivoRechazo}
              </div>
            )}
            <HistorialEntrega entregaId={entrega.id} ocultarSiVacio />
            {(puedeNota || puedeVigente) && (
              <div role="group" aria-label="Cómo entregarlo" className="doc-seg" style={{ margin: '12px 0' }}>
                <button type="button" aria-pressed={modo === 'archivo'} onClick={() => { setModo('archivo'); setError(''); }}>Archivo o enlace</button>
                {puedeVigente && <button type="button" aria-pressed={modo === 'vigente'} onClick={() => { setModo('vigente'); setError(''); }}>Usar el vigente</button>}
                {puedeNota && <button type="button" aria-pressed={modo === 'nota'} onClick={() => { setModo('nota'); setError(''); }}>Solo una nota</button>}
              </div>
            )}
            {modo === 'nota' && (
              <div className="form-group">
                <label htmlFor="ent-nota">Nota de entrega *</label>
                <textarea id="ent-nota" rows={3} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={1000} placeholder="Ej.: La carpeta está lista en la oficina de Quito." />
                <p style={{ fontSize: '0.75rem', color: '#718096', margin: '6px 0 0' }}>Sin archivo: quien lo pidió lo revisa con tu nota y lo aprueba o lo rechaza.</p>
              </div>
            )}
            {modo === 'vigente' && (
              <div className="form-group">
                <label>Documento vigente a entregar *</label>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 8 }}>
                  {vigentes.map((v) => (
                    <label key={v.versionId} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 10px', fontWeight: 400, cursor: 'pointer' }}>
                      <input type="radio" name="ent-vigente" checked={versionElegida === v.versionId} onChange={() => setVersionElegida(v.versionId)} style={{ marginTop: 3 }} />
                      <span>
                        {v.nombre}{v.aplicaA && v.aplicaA !== 'General' && !v.nombre.includes(v.aplicaA) ? ` · ${v.aplicaA}` : ''}
                        <span style={{ display: 'block', fontSize: '0.76rem', color: '#718096' }}>{v.venceEl ? `Vence ${formatoFecha(v.venceEl)}` : 'No vence'} · {v.tipo === 'ARCHIVO' ? 'Archivo' : v.tipo === 'ENLACE' ? 'Enlace' : 'Nota'}</span>
                      </span>
                    </label>
                  ))}
                </div>
                <p style={{ fontSize: '0.75rem', color: '#718096', margin: '6px 0 0' }}>Se entrega una copia del documento que ya está cargado en «Documentos».</p>
              </div>
            )}
            <div className="form-group" style={modo === 'archivo' ? undefined : { display: 'none' }}>
              <label htmlFor="entregar-archivo">{origen === 'ARCHIVO' ? 'Archivo *' : 'Enlace *'}</label>
              <div className="doc-seg" role="group" aria-label="Archivo o enlace" style={{ marginBottom: 8, maxWidth: 320 }}>
                <button type="button" aria-pressed={origen === 'ARCHIVO'} onClick={() => { if (origen !== 'ARCHIVO') { setOrigen('ARCHIVO'); setUrl(''); setErrorArchivo(''); } }}>Subir archivo</button>
                <button type="button" aria-pressed={origen === 'ENLACE'} onClick={() => { if (origen !== 'ENLACE') { setOrigen('ENLACE'); setUrl(''); setSubido(null); setErrorArchivo(''); } }}>Pegar enlace</button>
              </div>
              {origen === 'ARCHIVO' ? (
                <div id="entregar-archivo" tabIndex={-1} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <input
                    ref={archivoRef}
                    type="file"
                    accept={ARCHIVOS_ACEPTADOS}
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const f = e.target.files?.[0] ?? null;
                      e.target.value = '';
                      if (!f) return;
                      if (f.size > MAX_ENTREGA_BYTES) { setErrorArchivo('El archivo pesa más de 10 MB. Reduce su tamaño e inténtalo de nuevo.'); return; }
                      if (f.size === 0) { setErrorArchivo('El archivo está vacío.'); return; }
                      setErrorArchivo('');
                      setSubiendo(true);
                      try {
                        const r = await subirArchivoEntrega(entrega.id, f);
                        setUrl(r.url);
                        setSubido({ nombre: f.name, peso: f.size });
                      } catch (err) {
                        console.error(err);
                        setUrl('');
                        setSubido(null);
                        setErrorArchivo(mensajeError(err, 'No se pudo subir el archivo. Inténtalo de nuevo.'));
                      } finally {
                        setSubiendo(false);
                      }
                    }}
                  />
                  <button type="button" className="btn-secondary" onClick={() => archivoRef.current?.click()} disabled={subiendo}>
                    <Upload size={15} /> {subiendo ? 'Subiendo…' : subido ? 'Cambiar archivo' : 'Elegir archivo'}
                  </button>
                  {subido ? (
                    <>
                      <CheckCircle2 size={15} color="#2f855a" aria-hidden />
                      <span style={{ fontSize: '0.85rem', fontWeight: 600, wordBreak: 'break-all' }}>{subido.nombre}</span>
                      <span style={{ fontSize: '0.78rem', color: '#718096' }}>{formatBytes(subido.peso)}</span>
                    </>
                  ) : (
                    <span style={{ fontSize: '0.78rem', color: '#718096' }}>PDF, Word, Excel, imagen o ZIP, hasta 10 MB.</span>
                  )}
                </div>
              ) : (
                <input id="entregar-archivo" type="url" value={url} onChange={(e) => { setUrl(e.target.value); setErrorArchivo(''); }} maxLength={2000} placeholder="https://…" />
              )}
              {errorArchivo && <div className="form-error" role="alert" style={{ fontSize: '0.8rem', marginTop: 6 }}>{errorArchivo}</div>}
              <p style={{ fontSize: '0.75rem', color: '#718096', margin: '6px 0 0' }}>
                Lo más fácil es subir el archivo: quien lo revisa lo ve en el sistema sin pedir permisos. Si pegas un enlace (por ejemplo de Google Drive), compártelo para que se pueda abrir.
              </p>
            </div>
            {hayAnterior && (
              <fieldset style={{ border: '2px solid var(--borde-input, #e2e8f0)', borderRadius: 10, padding: '10px 14px', margin: 0 }}>
                <legend style={{ fontSize: '0.85rem', fontWeight: 700, padding: '0 6px' }}>
                  {entrega.estado === 'RECHAZADO' ? 'El archivo rechazado, ¿qué hacemos con él? *' : 'Ya hay un archivo entregado, ¿qué hacemos con él? *'}
                </legend>
                {([
                  { valor: 'reemplazar', titulo: 'Reemplazar el anterior', detalle: 'El anterior queda reemplazado en el sistema: solo se revisa el nuevo.' },
                  { valor: 'conservar', titulo: 'Conservar ambos', detalle: 'El archivo anterior se queda en la carpeta de Drive junto al nuevo.' },
                ] as const).map((o) => (
                  <label key={o.valor} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '6px 0', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="que-hacer-con-anterior"
                      checked={queHacerConAnterior === o.valor}
                      onChange={() => { setQueHacerConAnterior(o.valor); setError(''); }}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      <strong style={{ fontSize: '0.88rem' }}>{o.titulo}</strong>
                      <span style={{ display: 'block', fontSize: '0.78rem', color: '#718096' }}>{o.detalle}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onCancel}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={guardando || subiendo}>{guardando ? 'Guardando...' : 'Entregar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

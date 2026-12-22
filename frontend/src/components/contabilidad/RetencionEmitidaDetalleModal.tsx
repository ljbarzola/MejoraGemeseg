import { useEffect, useState } from 'react';
import { Ban, ExternalLink, FileDown, Pencil } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import FormModal from '../common/FormModal';
import RowActionsMenu from '../common/RowActionsMenu';
import { dinero } from '../ventas/dashboard/DashboardBits';
import {
  actualizarAutorizacionRetencion, anularRetencionEmitida, getRetencionEmitida, getRetencionEmitidaPdf, type Retencion,
} from '../../services/contabilidad-retenciones.service';
import { useCatalogosGastos } from '../../utils/gastos';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import { descargarBlob } from '../../utils/archivos';
import '../../pages/contabilidad/gastos.css';

export const ESTADO_RETENCION_COLOR = { EMITIDA: '#2f855a', ANULADA: '#718096' } as const;
export const ESTADO_RETENCION_LABEL = { EMITIDA: 'Emitida', ANULADA: 'Anulada' } as const;

/** Baja el PDF de una retención con el token de sesión; `abrir` lo muestra en una pestaña nueva en vez de descargarlo. */
export async function bajarPdfRetencion(id: number, numero: string, abrir: boolean) {
  // La pestaña se abre ANTES de pedir el PDF para que el navegador no la bloquee por venir de una espera.
  const pestana = abrir ? window.open('', '_blank') : null;
  try {
    const blob = await getRetencionEmitidaPdf(id);
    if (pestana) {
      pestana.location.href = window.URL.createObjectURL(blob);
    } else {
      descargarBlob(blob, `retencion-${numero}.pdf`);
    }
  } catch (e) {
    pestana?.close();
    throw e;
  }
}

/** Anular una retención: se conserva el registro, el número no se reutiliza y el valor vuelve a lo que se le debe al proveedor. */
export function AnularRetencionModal({
  retencion, onClose, onHecho,
}: {
  retencion: { id: number; numero: string; total: number; proveedorNombre: string };
  onClose: () => void;
  onHecho: (r: Retencion) => void;
}) {
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  async function anular() {
    setError('');
    setGuardando(true);
    try { onHecho(await anularRetencionEmitida(retencion.id, motivo.trim())); } catch (e) { setError(mensajeDe(e, 'No se pudo anular la retención. Inténtalo de nuevo.')); } finally { setGuardando(false); }
  }
  return (
    <FormModal avisarAlDescartar
      title="Anular retención"
      descripcion={`La retención ${retencion.numero} de ${retencion.proveedorNombre} (${dinero(retencion.total)}) dejará de descontarse: lo que se le debe al proveedor vuelve a subir. El registro se conserva y el número no se vuelve a usar.`}
      onClose={onClose}
      onSubmit={anular}
      submitLabel="Anular retención"
      saving={guardando}
      error={error}
      tamano="sm"
      faltan={motivo.trim().length < 3 ? [{ id: 'ret-anular-motivo', etiqueta: 'Motivo' }] : []}
    >
      <div className="form-group">
        <label htmlFor="ret-anular-motivo">Motivo *</label>
        <textarea id="ret-anular-motivo" className="form-textarea" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej: Se escogió mal el código de retención" />
      </div>
    </FormModal>
  );
}

function AutorizacionModal({ retencion, onClose, onHecho }: { retencion: Retencion; onClose: () => void; onHecho: (r: Retencion) => void }) {
  const [aut, setAut] = useState(retencion.autorizacion ?? '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const valida = aut === '' || [10, 37, 49].includes(aut.length);
  async function guardar() {
    setError('');
    setGuardando(true);
    try { onHecho(await actualizarAutorizacionRetencion(retencion.id, aut)); } catch (e) { setError(mensajeDe(e, 'No se pudo guardar la autorización. Inténtalo de nuevo.')); } finally { setGuardando(false); }
  }
  return (
    <FormModal avisarAlDescartar
      title="Autorización de la retención"
      descripcion={`Número de autorización del SRI de la retención ${retencion.numero}. Si la emitiste en el portal del SRI o en otro sistema, cópialo aquí.`}
      onClose={onClose}
      onSubmit={guardar}
      saving={guardando}
      error={error}
      tamano="sm"
      faltan={valida ? [] : [{ id: 'ret-aut-edit', etiqueta: 'Autorización', tipo: 'revisar' }]}
    >
      <div className="form-group">
        <label htmlFor="ret-aut-edit">Autorización del SRI</label>
        <input id="ret-aut-edit" className={valida ? undefined : 'gasto-campo-error'} value={aut} inputMode="numeric" maxLength={49} style={{ fontFamily: 'monospace' }}
          onChange={(e) => setAut(e.target.value.replace(/\D/g, ''))} placeholder="Ej: 1234567890" />
        <p className={valida ? 'gasto-ayuda' : 'gasto-ayuda gasto-ayuda--error'}>{valida ? 'Déjalo vacío si todavía no la tienes.' : 'Debe tener 10, 37 o 49 dígitos.'}</p>
      </div>
    </FormModal>
  );
}

/**
 * Comprobante de retención emitido: proveedor, comprobante retenido, líneas con su código y valor, y el PDF.
 * Desde aquí se descarga el PDF, se escribe la autorización del SRI y se anula.
 */
export default function RetencionEmitidaDetalleModal({
  retencionId, puedeEscribir, avisos, tituloExito, onClose, onCambio, onVerGasto,
}: {
  retencionId: number;
  puedeEscribir: boolean;
  /** Avisos que dio el servidor al emitirla (no bloquean). */
  avisos?: string[];
  /** Si se acaba de emitir: texto de confirmación arriba. */
  tituloExito?: string;
  onClose: () => void;
  onCambio: (mensaje: string) => void;
  /** Si la pantalla permite ir al gasto de esta retención. */
  onVerGasto?: (gastoId: number) => void;
}) {
  const cat = useCatalogosGastos();
  const [r, setR] = useState<Retencion | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [anulando, setAnulando] = useState(false);
  const [editandoAut, setEditandoAut] = useState(false);

  useEffect(() => {
    getRetencionEmitida(retencionId).then(setR).catch((e) => setError(mensajeDe(e, 'No se pudo abrir la retención. Inténtalo de nuevo.')));
  }, [retencionId]);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !anulando && !editandoAut) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, anulando, editandoAut]);

  async function pdf(abrir: boolean) {
    if (!r) return;
    setOcupado(true);
    setError('');
    try { await bajarPdfRetencion(r.id, r.numero, abrir); } catch (e) { setError(mensajeDe(e, 'No se pudo generar el PDF. Inténtalo de nuevo.')); } finally { setOcupado(false); }
  }

  const vigente = r?.estado === 'EMITIDA';
  const mas = r && puedeEscribir && vigente ? [
    { label: r.autorizacion ? 'Cambiar autorización' : 'Escribir autorización', icon: <Pencil size={14} />, onClick: () => setEditandoAut(true) },
    { label: 'Anular retención', icon: <Ban size={14} />, danger: true, onClick: () => setAnulando(true) },
  ] : [];
  const fila = (etiqueta: string, valor: React.ReactNode) => <div><dt>{etiqueta}</dt><dd>{valor || '—'}</dd></div>;

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Retención emitida" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {r ? `Retención ${r.numero}` : 'Retención'}
              {r && <span className="gasto-pastilla" style={{ background: ESTADO_RETENCION_COLOR[r.estado] }}>{ESTADO_RETENCION_LABEL[r.estado]}</span>}
            </h3>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
          <div className="modal-body">
            <ErrorBanner mensaje={error} />
            {!r && !error && <div className="loading-state">Cargando...</div>}
            {r && (
              <>
                {tituloExito && <div className="gasto-nota">{tituloExito}</div>}
                {(avisos ?? []).map((a) => <div key={a} className="gasto-nota gasto-nota--aviso">{a}</div>)}
                {r.estado === 'ANULADA' && <div className="gasto-nota gasto-nota--error">Anulada. Motivo: {r.anuladoMotivo}</div>}
                <dl className="gasto-ficha" style={{ margin: 0 }}>
                  {fila('Proveedor (sujeto retenido)', <>{r.proveedorNombre}<div style={{ color: '#718096', fontFamily: 'monospace' }}>{r.proveedorIdentificacion}</div></>)}
                  {fila('Fecha de emisión', textoDia(r.fecha))}
                  {fila('Ejercicio fiscal', r.ejercicioFiscal)}
                  {fila('Comprobante retenido', <>{cat?.tiposComprobante[r.gasto.tipoComprobante] ?? 'Comprobante'}<div style={{ color: '#718096', fontFamily: 'monospace' }}>{r.gastoNumero}</div></>)}
                  {fila('Fecha del comprobante', textoDia(r.gasto.fechaEmision))}
                  {fila('Autorización', r.autorizacion ? <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{r.autorizacion}</span> : <span style={{ color: '#975a16' }}>Sin autorización (documento interno)</span>)}
                </dl>

                <div className="gasto-seccion">Lo retenido</div>
                <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
                  <table className="tasks-table">
                    <thead><tr><th>Impuesto</th><th>Código</th><th style={{ textAlign: 'right' }}>Base</th><th style={{ textAlign: 'right' }}>%</th><th style={{ textAlign: 'right' }}>Valor</th></tr></thead>
                    <tbody>
                      {r.lineas.map((l, i) => (
                        <tr key={i}>
                          <td>{l.impuesto === 'RENTA' ? 'Renta' : 'IVA'}</td>
                          <td><span className="truncate" title={l.descripcion}>{l.codigo}{l.descripcion ? ` · ${l.descripcion}` : ''}</span></td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(l.base)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{Number(l.porcentaje)} %</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(l.valor)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="gasto-totales">
                  <span>Renta <strong>{dinero(r.totalRenta)}</strong></span>
                  <span>IVA <strong>{dinero(r.totalIva)}</strong></span>
                  <span className="gasto-total">Total retenido <strong>{dinero(r.total)}</strong></span>
                </div>
              </>
            )}
          </div>
          <div className="modal-actions gasto-acciones">
            {mas.length > 0 && <RowActionsMenu actions={mas} boton={{ texto: 'Más acciones', className: 'btn-secondary' }} />}
            {r && onVerGasto && <button type="button" className="btn-secondary" onClick={() => onVerGasto(r.gastoId)}>Ver el gasto</button>}
            <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
            {r && (
              <>
                <button type="button" className="btn-secondary" onClick={() => pdf(false)} disabled={ocupado} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FileDown size={15} /> Descargar PDF
                </button>
                <button type="button" className="auth-btn" onClick={() => pdf(true)} disabled={ocupado} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <ExternalLink size={15} /> Abrir PDF
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {anulando && r && (
        <AnularRetencionModal retencion={r} onClose={() => setAnulando(false)}
          onHecho={(d) => { setAnulando(false); setR(d); onCambio('Retención anulada'); }} />
      )}
      {editandoAut && r && (
        <AutorizacionModal retencion={r} onClose={() => setEditandoAut(false)}
          onHecho={(d) => { setEditandoAut(false); setR(d); onCambio('Autorización guardada'); }} />
      )}
    </>
  );
}

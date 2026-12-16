import { useEffect, useState } from 'react';
import { BadgeDollarSign } from 'lucide-react';
import { getBitacoraCobro, TEXTO_AVISO, type CambioBitacora, type FilaCobro } from '../../services/contabilidad-cobro-viajes.service';
import { fechaHoraEC } from '../../utils/formatoCampo';
import { textoDia } from '../../utils/facturacion';
import { NovedadesCobroLista, PrecioCobroModal } from './HojaCobroModales';

const rotulo: React.CSSProperties = { fontSize: '0.72rem', color: '#718096', fontWeight: 700, textTransform: 'uppercase' };
const usd = (n: number | null) => (n === null ? '—' : `$ ${n.toFixed(2)}`);
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };

function Dato({ etiqueta, valor }: { etiqueta: string; valor: React.ReactNode }) {
  return (
    <div>
      <div style={rotulo}>{etiqueta}</div>
      <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>{valor === '' || valor === null || valor === undefined ? '—' : valor}</div>
    </div>
  );
}

/** Todo lo que se sabe de un viaje para cobrarlo: sus novedades para cobrar, el precio y la bitácora de cambios. */
export default function HojaCobroDetalleModal({ fila: f, puedeEscribir, onClose, onCambio }: { fila: FilaCobro; puedeEscribir: boolean; onClose: () => void; onCambio: () => void }) {
  const [bitacora, setBitacora] = useState<CambioBitacora[] | null>(null);
  const [errorBit, setErrorBit] = useState(false);
  const [sub, setSub] = useState<'precio' | null>(null);

  useEffect(() => {
    setBitacora(null);
    getBitacoraCobro(f.id).then((b) => { setBitacora(b); setErrorBit(false); }).catch(() => setErrorBit(true));
  }, [f.id, f.precioBase, f.precioExtras, f.precioActualizadoEn]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-labelledby="hc-detalle-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="hc-detalle-titulo">Cobro del viaje {f.numeroGuia}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        <div className="modal-body" style={{ display: 'grid', gap: 14 }}>
          {f.avisos.length > 0 && (
            <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '8px 12px', fontSize: '0.84rem' }}>
              {f.avisos.map((a) => TEXTO_AVISO[a]).join(' · ')}. {f.avisos.includes('SIN_FIRMA') && 'La guía firmada es solo un aviso: no impide cobrar ni facturar.'}
            </div>
          )}
          <div style={{ padding: 12, background: '#f8fafc', borderRadius: 10 }}>
            <div style={{ ...rotulo, color: '#1e3a5f', marginBottom: 8 }}>El viaje</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <Dato etiqueta="Cliente" valor={f.clienteFacturable ? `${f.clienteFacturable.nombre}${f.clienteFacturable.identificacion ? ` · ${f.clienteFacturable.identificacion}` : ''}` : `${f.cliente} (sin vincular: se elige al facturar)`} />
              <Dato etiqueta="Tipo" valor={TIPO_LABEL[f.tipo] ?? f.tipo} />
              <Dato etiqueta="Fecha" valor={textoDia(f.fecha)} />
              <Dato etiqueta="Contenedor / lote" valor={[f.contenedores, f.lotes && `lote ${f.lotes}`].filter(Boolean).join(' · ')} />
              <Dato etiqueta="Origen" valor={f.origen} />
              <Dato etiqueta="Destino" valor={f.destino} />
              <Dato etiqueta="Hora solicitada" valor={f.horaProgramada ? fechaHoraEC(f.horaProgramada) : 'No guardada'} />
              <Dato etiqueta="Salida real" valor={fechaHoraEC(f.salida)} />
              <Dato etiqueta="Llegada" valor={fechaHoraEC(f.llegada)} />
            </div>
          </div>
          <div style={{ padding: 12, background: '#f8fafc', borderRadius: 10 }}>
            <div style={{ ...rotulo, color: '#975a16', marginBottom: 8 }}>Novedades para cobrar (de Operaciones)</div>
            <NovedadesCobroLista f={f} />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginTop: 10 }}>
              <Dato etiqueta="Retraso en la salida" valor={f.esperaOrigen === 'CALCULADA' && f.esperaHoras !== null ? `${f.esperaHoras.toFixed(2).replace('.', ',')} h (calculado)` : '—'} />
              <Dato etiqueta="Guía firmada" valor={f.firmada ? (f.firmaOrigen === 'DIGITAL' ? 'Sí (firma digital)' : 'Sí (confirmada por Operaciones)') : 'No'} />
            </div>
            {f.observacionesOperaciones && (
              <div style={{ marginTop: 10 }}>
                <div style={rotulo}>Observaciones para Contabilidad</div>
                <div style={{ fontSize: '0.86rem', whiteSpace: 'pre-wrap' }}>{f.observacionesOperaciones}</div>
              </div>
            )}
          </div>
          <div style={{ padding: 12, background: '#f8fafc', borderRadius: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
              <div style={{ ...rotulo, color: '#1e3a5f' }}>Cobro (sin IVA)</div>
              {puedeEscribir && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="auth-btn" onClick={() => setSub('precio')} disabled={!!f.facturaId} title={f.facturaId ? 'Ya está facturado: su precio no se cambia' : undefined} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', fontSize: '0.82rem' }}>
                    <BadgeDollarSign size={14} /> {f.precioBase === null ? 'Poner precio' : 'Ajustar precio'}
                  </button>
                </div>
              )}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
              <Dato etiqueta="Valor base" valor={usd(f.precioBase)} />
              <Dato etiqueta="Adicionales" valor={f.precioExtras > 0 ? `${usd(f.precioExtras)}${f.extrasDetalle ? ` · ${f.extrasDetalle}` : ''}` : '—'} />
              <Dato etiqueta="Total" valor={usd(f.total)} />
              <Dato etiqueta="Factura" valor={f.facturaNumero ?? (f.facturaId ? 'Borrador' : 'Sin facturar')} />
            </div>
          </div>
          <div style={{ padding: 12, background: '#f8fafc', borderRadius: 10 }}>
            <div style={{ ...rotulo, color: '#1e3a5f', marginBottom: 8 }}>Bitácora de cambios</div>
            {errorBit && <div style={{ fontSize: '0.84rem', color: '#c53030' }}>No se pudo cargar la bitácora. Cierra y vuelve a abrir.</div>}
            {!bitacora && !errorBit && <div style={{ fontSize: '0.84rem', color: '#718096' }}>Cargando…</div>}
            {bitacora && bitacora.length === 0 && <div style={{ fontSize: '0.84rem', color: '#718096' }}>Todavía no hay cambios de precio registrados.</div>}
            {bitacora && bitacora.length > 0 && (
              <table className="tasks-table tabla-compacta" style={{ tableLayout: 'fixed', width: '100%' }}>
                <thead><tr><th style={{ width: 120 }}>Cuándo</th><th style={{ width: 130 }}>Quién</th><th style={{ width: 120 }}>Qué</th><th style={{ width: 190 }}>De → a</th><th>Motivo</th></tr></thead>
                <tbody>
                  {bitacora.map((c) => (
                    <tr key={c.id}>
                      <td>{fechaHoraEC(c.creadaEn)}</td>
                      <td><span className="truncate" title={c.userNombre}>{c.userNombre}</span></td>
                      <td>{c.campo}</td>
                      <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}><span title={`${c.anterior || '—'} → ${c.nuevo || '—'}`}>{c.anterior || '—'} → {c.nuevo || '—'}</span></td>
                      <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{c.motivo || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
      {sub === 'precio' && <PrecioCobroModal viajes={[f]} onClose={() => setSub(null)} onGuardado={() => { setSub(null); onCambio(); }} />}
    </div>
  );
}

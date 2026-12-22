import { useMemo, useState } from 'react';
import { Mail, Send, X } from 'lucide-react';
import ConfirmDialog from '../common/ConfirmDialog';
import FormModal from '../common/FormModal';
import { dinero } from '../ventas/dashboard/DashboardBits';
import {
  emitirFacturasLote, enviarFacturasLote, type Factura, type ResultadoEmisionLote, type ResultadoEnvioLote,
} from '../../services/contabilidad.service';
import { mensajeDe, plural } from '../../utils/facturacion';
import './acciones-lote.css';

type Accion = 'emitir' | 'enviar';
type Resultado =
  | { accion: 'emitir'; filas: ResultadoEmisionLote[]; emitidas: number; conError: number; totalEmitido: number }
  | { accion: 'enviar'; filas: ResultadoEnvioLote[]; enviadas: number; yaEnviadas: number; sinCorreo: number; omitidas: number; conError: number };

const cant = (n: number, s: string) => `${n} ${plural(n, s)}`;

/**
 * Emitir y enviar por correo varias facturas del mes de una vez (2026-12-22). Se marcan con las casillas de la tabla; aquí van la barra con lo
 * marcado, la confirmación (con el total) y el resumen por factura. Una factura con problema no detiene a las demás.
 */
export default function AccionesLoteFacturas({ visibles, seleccion, onSeleccion, onCambio }: {
  /** Facturas que se ven (ya filtradas): de ahí salen «Marcar los borradores» y los totales. */
  visibles: Factura[];
  seleccion: Set<number>;
  onSeleccion: (s: Set<number>) => void;
  onCambio: (mensaje?: string) => void;
}) {
  const [pidiendo, setPidiendo] = useState<Accion | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);

  const marcadas = useMemo(() => visibles.filter((f) => seleccion.has(f.id)), [visibles, seleccion]);
  const borradores = marcadas.filter((f) => f.estado === 'BORRADOR');
  const emitidas = marcadas.filter((f) => f.estado === 'EMITIDA');
  const borradoresVisibles = visibles.filter((f) => f.estado === 'BORRADOR');
  const emitidasVisibles = visibles.filter((f) => f.estado === 'EMITIDA' && f.ultimoEnvio !== 'ENVIADO');
  const total = (l: Factura[]) => l.reduce((s, f) => s + f.total, 0);
  const sinCorreo = emitidas.filter((f) => !(f.clienteEmail ?? '').trim()).length;

  async function ejecutar() {
    if (!pidiendo) return;
    setTrabajando(true);
    setError('');
    try {
      if (pidiendo === 'emitir') {
        const r = await emitirFacturasLote(borradores.map((f) => f.id));
        setResultado({ accion: 'emitir', filas: r.resultados, emitidas: r.emitidas, conError: r.conError, totalEmitido: r.totalEmitido });
      } else {
        const r = await enviarFacturasLote(emitidas.map((f) => f.id));
        setResultado({ accion: 'enviar', filas: r.resultados, enviadas: r.enviadas, yaEnviadas: r.yaEnviadas, sinCorreo: r.sinCorreo, omitidas: r.omitidas, conError: r.conError });
      }
      setPidiendo(null);
    } catch (e) {
      console.error(e);
      setError(mensajeDe(e, 'No se pudo completar. Revisa el estado de las facturas e inténtalo de nuevo.'));
      setPidiendo(null);
    } finally {
      setTrabajando(false);
    }
  }

  function cerrarResultado() {
    setResultado(null);
    onSeleccion(new Set());
    onCambio();
  }

  if (!visibles.length) return null;
  if (!seleccion.size && !borradoresVisibles.length && !emitidasVisibles.length) return null;

  return (
    <>
      <div className="lote-fact-barra" role="region" aria-label="Acciones sobre varias facturas">
        {seleccion.size === 0 ? (
          <>
            <span>
              {borradoresVisibles.length > 0 && <>Hay <strong>{cant(borradoresVisibles.length, 'borrador')}</strong> por emitir ({dinero(total(borradoresVisibles))}). </>}
              Marca varias facturas con las casillas para emitirlas o enviarlas por correo de una vez.
            </span>
            {borradoresVisibles.length > 0 && (
              <button type="button" className="btn-secondary" onClick={() => onSeleccion(new Set(borradoresVisibles.map((f) => f.id)))}>Marcar los borradores</button>
            )}
            {emitidasVisibles.length > 0 && (
              <button type="button" className="btn-secondary" onClick={() => onSeleccion(new Set(emitidasVisibles.map((f) => f.id)))} title="Las emitidas a las que aún no se les ha enviado la factura">
                Marcar las emitidas sin enviar
              </button>
            )}
          </>
        ) : (
          <>
            <span><strong>{cant(seleccion.size, 'factura')} {seleccion.size === 1 ? 'marcada' : 'marcadas'}</strong>
              {borradores.length > 0 && <> · {cant(borradores.length, 'borrador')} ({dinero(total(borradores))})</>}
              {emitidas.length > 0 && <> · {cant(emitidas.length, 'emitida')} ({dinero(total(emitidas))})</>}
            </span>
            <button type="button" className="auth-btn" disabled={!borradores.length} onClick={() => setPidiendo('emitir')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title={borradores.length ? 'Emite los borradores marcados, en orden de fecha' : 'Marca al menos un borrador'}>
              <Send size={15} /> Emitir seleccionadas
            </button>
            <button type="button" className="btn-secondary" disabled={!emitidas.length} onClick={() => setPidiendo('enviar')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title={emitidas.length ? 'Envía por correo las facturas emitidas que marcaste' : 'Marca al menos una factura emitida'}>
              <Mail size={15} /> Enviar por correo
            </button>
            <button type="button" className="btn-secondary" onClick={() => onSeleccion(new Set())} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><X size={14} /> Quitar marcas</button>
          </>
        )}
      </div>
      {error && <div className="gasto-nota gasto-nota--error" role="alert" style={{ marginTop: 8 }}>{error}</div>}

      {pidiendo === 'emitir' && (
        <ConfirmDialog
          title="Emitir las facturas marcadas"
          message={(
            <div>
              <p style={{ margin: '0 0 8px' }}>Se emitirán <strong>{cant(borradores.length, 'factura')}</strong> por un total de <strong>{dinero(total(borradores))}</strong>, en orden de fecha. Cada una toma su número de la serie de la empresa que factura.</p>
              <p style={{ margin: 0 }}>Una factura emitida no se edita; si hay un error, se anula. Si alguna tiene un problema (sin líneas, total en cero…), se te dice cuál y las demás se emiten igual.</p>
              {emitidas.length > 0 && <p style={{ margin: '8px 0 0', color: '#975a16' }}>Las {cant(emitidas.length, 'factura')} que ya estaban emitidas entre las marcadas no se tocan.</p>}
            </div>
          )}
          confirmLabel={trabajando ? 'Emitiendo...' : `Emitir ${cant(borradores.length, 'factura')}`}
          onConfirm={() => { if (!trabajando) void ejecutar(); }}
          onCancel={() => { if (!trabajando) setPidiendo(null); }}
        />
      )}
      {pidiendo === 'enviar' && (
        <ConfirmDialog
          title="Enviar las facturas por correo"
          message={(
            <div>
              <p style={{ margin: '0 0 8px' }}>Se enviará la factura en PDF a <strong>{cant(emitidas.length, 'cliente')}</strong> ({dinero(total(emitidas))} en total) por la casilla de Contabilidad.</p>
              <p style={{ margin: 0 }}>A quienes ya se les envió esa factura no se les repite el correo, y los clientes sin correo se te listan al final.</p>
              {sinCorreo > 0 && <p style={{ margin: '8px 0 0', color: '#975a16' }}>{cant(sinCorreo, 'factura')} no tiene un correo del cliente y no saldrá.</p>}
            </div>
          )}
          confirmLabel={trabajando ? 'Enviando...' : `Enviar ${cant(emitidas.length, 'correo')}`}
          onConfirm={() => { if (!trabajando) void ejecutar(); }}
          onCancel={() => { if (!trabajando) setPidiendo(null); }}
        />
      )}
      {resultado && (
        <FormModal soloLectura tamano="lg" onClose={cerrarResultado} onSubmit={cerrarResultado}
          title={resultado.accion === 'emitir' ? 'Resultado de la emisión' : 'Resultado del envío'}
          descripcion={resultado.accion === 'emitir'
            ? `${cant(resultado.emitidas, 'factura')} ${resultado.emitidas === 1 ? 'emitida' : 'emitidas'} por ${dinero(resultado.totalEmitido)}${resultado.conError ? ` · ${resultado.conError} con problema` : ''}.`
            : `${cant(resultado.enviadas, 'correo')} ${resultado.enviadas === 1 ? 'enviado' : 'enviados'}.`}>
          {resultado.accion === 'enviar' && (resultado.yaEnviadas + resultado.sinCorreo + resultado.omitidas + resultado.conError) > 0 && (
            <p className="gasto-ayuda" style={{ margin: 0 }}>
              {resultado.yaEnviadas > 0 && <>{resultado.yaEnviadas} ya se habían enviado. </>}
              {resultado.sinCorreo > 0 && <>{resultado.sinCorreo} sin correo del cliente. </>}
              {resultado.omitidas > 0 && <>{resultado.omitidas} omitidas porque este es un entorno de pruebas. </>}
              {resultado.conError > 0 && <>{resultado.conError} con problema.</>}
            </p>
          )}
          <div className="tasks-table-wrapper" style={{ maxHeight: '50vh', overflow: 'auto' }}>
            <table className="tasks-table tabla-compacta">
              <thead>
                <tr><th style={{ width: 170 }}>Factura</th><th style={{ width: 230 }}>Cliente</th><th style={{ width: 120 }}>Resultado</th><th>Detalle</th></tr>
              </thead>
              <tbody>
                {resultado.accion === 'emitir'
                  ? resultado.filas.map((r) => (
                    <tr key={r.facturaId}>
                      <td style={{ fontFamily: 'monospace' }}>{r.numero ?? 'Borrador'}</td>
                      <td><span className="truncate" title={r.cliente}>{r.cliente || '—'}</span></td>
                      <td><span className="gasto-pastilla" style={{ background: r.estado === 'EMITIDA' ? '#2f855a' : '#c53030' }}>{r.estado === 'EMITIDA' ? 'Emitida' : 'Con problema'}</span></td>
                      <td>{r.estado === 'EMITIDA' ? dinero(r.total) : r.mensaje}</td>
                    </tr>
                  ))
                  : resultado.filas.map((r) => (
                    <tr key={r.facturaId}>
                      <td style={{ fontFamily: 'monospace' }}>{r.numero ?? '—'}</td>
                      <td><span className="truncate" title={r.cliente}>{r.cliente || '—'}</span></td>
                      <td><span className="gasto-pastilla" style={{ background: r.estado === 'ENVIADA' ? '#2f855a' : r.estado === 'ERROR' ? '#c53030' : '#b7791f' }}>
                        {{ ENVIADA: 'Enviada', YA_ENVIADA: 'Ya enviada', SIN_CORREO: 'Sin correo', OMITIDA: 'Omitida', ERROR: 'Con problema' }[r.estado]}</span></td>
                      <td>{r.estado === 'ENVIADA' ? r.destinatario : r.mensaje}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </FormModal>
      )}
    </>
  );
}

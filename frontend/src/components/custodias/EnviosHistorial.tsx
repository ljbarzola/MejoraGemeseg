import { DOCUMENTOS_CUSTODIA, type EnvioCustodia, type EstadoEnvio } from '../../types/custodiaDocumentos';

const formatFechaHora = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
};

const ESTADOS: Record<EstadoEnvio, { texto: string; fondo: string; color: string }> = {
  ENVIADO: { texto: 'Enviado', fondo: '#2f855a1f', color: '#2f855a' },
  ERROR: { texto: 'No se envió', fondo: '#c530301f', color: '#c53030' },
  SIN_DESTINATARIO: { texto: 'Sin correo del cliente', fondo: '#dd6b201f', color: '#c05621' },
  OMITIDO_LOCAL: { texto: 'Omitido en pruebas', fondo: '#d69e2e24', color: '#975a16' },
  PENDIENTE: { texto: 'Pendiente', fondo: '#3182ce1f', color: '#2b6cb0' },
};

/** Los envíos anteriores a la Fase D no traen `estado`: se deduce de `ok`. */
const estadoDe = (e: EnvioCustodia): EstadoEnvio => e.estado ?? (e.ok ? 'ENVIADO' : 'ERROR');

const nombresDocumentos = (e: EnvioCustodia): string => {
  // Sin lista (envío de antes) siempre fue solo la guía.
  const tipos = e.documentos?.length ? e.documentos : ['GUIA'];
  return DOCUMENTOS_CUSTODIA
    .filter((d) => tipos.includes(d.tipo))
    .map((d) => (d.tipo === 'TRAZABILIDAD' && e.incluirNoRealizadas ? `${d.etiqueta} (con marcaciones no hechas)` : d.etiqueta))
    .join(' + ');
};

/** Celdas compactas que pueden partir el texto: con layout fijo nada debe desbordar la columna. */
const celda: React.CSSProperties = { padding: '8px 6px', overflowWrap: 'break-word', verticalAlign: 'top' };

/** Un correo largo se parte después de la «@» (y solo en último caso dentro de una palabra). */
const correoCortable = (correo: string) => {
  const i = correo.indexOf('@');
  if (i < 0) return correo;
  return <>{correo.slice(0, i + 1)}<wbr />{correo.slice(i + 1)}</>;
};

/**
 * Historial de envíos al cliente de un viaje: cuándo, quién (o «Automático» si lo mandó el sistema al llegar),
 * qué documentos, a quién y cómo terminó (con el aviso corto cuando algo se omitió o falló).
 */
export default function EnviosHistorial({ envios }: { envios: EnvioCustodia[] }) {
  if (envios.length === 0) {
    return <div style={{ fontSize: '0.82rem', color: '#a0aec0' }}>Este viaje aún no se ha enviado al cliente.</div>;
  }
  return (
    <div className="tasks-table-wrapper" style={{ maxHeight: 260, overflowX: 'hidden' }}>
      {/* Anchos en porcentaje y layout fijo: la tabla siempre cabe en la ventana, sin scroll horizontal. */}
      <table className="tasks-table" style={{ tableLayout: 'fixed', width: '100%', fontSize: '0.76rem' }}>
        <thead>
          <tr>
            <th style={{ width: '17%', ...celda }}>Fecha</th>
            <th style={{ width: '18%', ...celda }}>Quién</th>
            <th style={{ width: '20%', ...celda }}>Documentos</th>
            <th style={{ width: '25%', ...celda }}>A quién</th>
            <th style={{ width: '20%', ...celda }}>Resultado</th>
          </tr>
        </thead>
        <tbody>
          {envios.map((e) => {
            const est = ESTADOS[estadoDe(e)] ?? ESTADOS.ERROR;
            // Una nota acompaña al envío que salió; el error corto, al que falló u omitió.
            const detalle = e.ok ? e.nota : e.error;
            return (
              <tr key={e.id}>
                <td style={celda}>{formatFechaHora(e.enviadoEn)}</td>
                <td style={celda}>
                  {e.enviadoPorNombre || (e.automatico ? 'Envío automático' : '—')}
                  {e.automatico && (
                    <span className="status-badge" style={{ marginLeft: 6, padding: '1px 8px', fontSize: '0.65rem', background: '#edf2f7', color: '#4a5568' }}>Automático</span>
                  )}
                </td>
                <td style={celda}>{nombresDocumentos(e)}</td>
                <td style={celda}>
                  {e.para.length
                    ? e.para.map((c) => <div key={c}>{correoCortable(c)}</div>)
                    : '—'}
                </td>
                <td style={celda}>
                  <span className="status-badge" style={{ background: est.fondo, color: est.color, whiteSpace: 'normal', fontSize: '0.7rem' }}>{est.texto}</span>
                  {detalle && <div style={{ fontSize: '0.72rem', color: '#718096', marginTop: 4 }}>{detalle}</div>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

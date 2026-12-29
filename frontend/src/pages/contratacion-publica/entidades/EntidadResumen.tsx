import { estadoDeContrato } from '../../../utils/estadoContrato';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArchiveRestore, ExternalLink, FolderOpen, Pencil, Trash2 } from 'lucide-react';
import {
  getCamposEntidad,
  getEntidadResumen,
  getInformeEconomista,
  reactivarEntidadPublica,
  type CPEntidadResumen,
} from '../../../services/contratacion-publica.service';
import type { CPEntidadCampo } from '../../../types/contratacion-publica';
import { MESES_ES } from '../../../types/contratacion-publica';
import EliminarEntidadModal from './EliminarEntidadModal';
import DocumentosDeEntidad from '../../../components/documentos/biblioteca/DocumentosDeEntidad';
import EntidadFormModal from '../../../components/entidades/EntidadFormModal';
import AyudaTermino from '../../../components/common/AyudaTermino';
import ChipTipoEntidad from '../../../components/entidades/ChipTipoEntidad';
import { dinero, formatoDia } from '../../../components/ventas/dashboard/DashboardBits';
import { mensajeError } from '../../../utils/entregasCp';

// Resumen de una entidad (2026-12-09): lo primero que se ve al abrirla. Datos y contactos, sus contratos con
// vigencia, monto y estado, los documentos que faltan por resolver y lo último que pasó. Las solicitudes por mes
// (donde se piden y revisan los documentos) están en la otra pestaña.

/** Orden cargada sin fechas reales (número «POR COMPLETAR…» u objeto con «fechas provisionales»): sus fechas no se muestran. */
const esSinFechas = (c: { numero: string; objeto?: string | null }) =>
  /^POR COMPLETAR/i.test(c.numero.trim()) || /fechas provisionales/i.test(c.objeto ?? '');

/** El estado de un contrato en palabras de pantalla: la misma regla que Contratos, Inventario y el Dashboard (utils/estadoContrato.ts). */
function estadoContrato(c: { estado: string; fechaInicio: string; fechaFin: string; numero: string; objeto?: string | null; baja?: boolean }) {
  const e = estadoDeContrato(c);
  return { texto: e.texto, bg: e.bg, fg: e.fg };
}

const ACCION_HISTORIAL: Record<string, string> = { ENTREGADO: 'entregó', APROBADO: 'aprobó', RECHAZADO: 'rechazó' };

const dato = (etiqueta: string, valor?: string | number | null) => (
  <div key={etiqueta} style={{ minWidth: 0 }}>
    <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>{etiqueta}</div>
    <div style={{ fontSize: '0.9rem', color: valor ? '#1a202c' : '#a0aec0', overflowWrap: 'anywhere' }}>{valor || '—'}</div>
  </div>
);

export default function EntidadResumen({
  entidadId,
  onAbrirSolicitud,
  onCambio,
  recargarDocs,
  onNuevoDocumento,
}: {
  /** «Nuevo» de Documentos con esta entidad ya puesta. */
  onNuevoDocumento?: () => void;
  entidadId: number;
  /** Cambia al crear algo con «Nuevo documento» de la cabecera: el bloque de documentos se recarga. */
  recargarDocs?: number;
  /** Abre la solicitud mensual de un documento (cambia a la pestaña de solicitudes). */
  onAbrirSolicitud: (solicitudId: number) => void;
  /** La entidad se editó o se archivó: la pantalla de arriba recarga lo suyo. */
  onCambio: () => void;
}) {
  const navigate = useNavigate();
  const [datos, setDatos] = useState<CPEntidadResumen | null>(null);
  const [campos, setCampos] = useState<CPEntidadCampo[]>([]);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState(false);
  const [eliminando, setEliminando] = useState(false);

  // «$ del mes»: la misma cuenta del Dashboard y de la lista de Entidades (prorrateado de las órdenes con servicio).
  const [delMes, setDelMes] = useState<number | null>(null);
  const hoyMes = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' }).slice(0, 7);
  const nombreMes = new Date(`${hoyMes}-15T12:00:00Z`).toLocaleDateString('es-EC', { month: 'long', timeZone: 'UTC' });
  useEffect(() => {
    let vivo = true;
    setDelMes(null);
    getInformeEconomista({ mes: hoyMes, tipo: '' })
      .then((inf) => { if (vivo) setDelMes(Math.round(inf.resumenMes.activos.filter((a) => a.entidadId === entidadId).reduce((s, a) => s + a.prorrateado, 0) * 100) / 100); })
      .catch((err) => console.error(err));
    return () => { vivo = false; };
  }, [entidadId, hoyMes]);

  const cargar = useCallback(() => {
    setError('');
    return getEntidadResumen(entidadId)
      .then(setDatos)
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar el resumen de la entidad.')));
  }, [entidadId]);

  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => { getCamposEntidad().then(setCampos).catch(() => setCampos([])); }, []);

  if (error && !datos) return <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>;
  if (!datos) return <div className="loading-state">Cargando resumen...</div>;

  const { entidad, contratos, historial } = datos;
  // «Vigentes» = en servicio hoy (la misma regla del Dashboard): no cuenta los que empiezan después ni los terminados o sin fechas.
  const activos = contratos.filter((c) => estadoDeContrato(c).clave === 'VIGENTE');
  const valorVigente = activos.reduce((s, c) => s + (c.valorTotal ?? 0), 0);
  const extras = campos
    .filter((c) => c.activo)
    .map((c) => ({ nombre: c.nombre, valor: entidad.camposExtra?.[String(c.id)] }))
    .filter((x) => x.valor !== undefined && x.valor !== null && x.valor !== '');

  // Solo para entidades ya archivadas: «Reactivar». Archivar y eliminar salen de EliminarEntidadModal.
  const reactivar = async () => {
    setError('');
    try {
      await reactivarEntidadPublica(entidad.id);
      await cargar();
      onCambio();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo reactivar la entidad.'));
    }
  };

  return (
    <div className="dash-pila">
      {error && <div className="form-error">{error}</div>}

      {/* ---------------- datos ---------------- */}
      <div className="admin-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            Datos de la entidad
            <ChipTipoEntidad tipo={entidad.tipo} />
            {entidad.estadoCalculado && (
              <span
                className="status-badge"
                title={entidad.estadoCalculado === 'ACTIVA' ? 'Tiene una orden o contrato vigente hoy (o activo por completar)' : 'Hoy no tiene ninguna orden ni contrato vigente'}
                style={entidad.estadoCalculado === 'ACTIVA' ? { background: '#f0fff4', color: '#276749' } : { background: '#edf2f7', color: '#4a5568' }}
              >
                {entidad.estadoCalculado === 'ACTIVA' ? 'Activa' : 'Inactiva'}
              </span>
            )}
            {entidad.archivada && <span className="status-badge" style={{ background: '#edf2f7', color: '#4a5568' }}>Archivada</span>}
          </h3>
          <div className="acciones-iconos" style={{ display: 'flex', gap: 6 }}>
            {entidad.driveFolderId && (
              <a className="btn-secondary icon-btn" href={`https://drive.google.com/drive/folders/${entidad.driveFolderId}`} target="_blank" rel="noopener noreferrer" title="Abrir carpeta en Drive" aria-label="Abrir carpeta en Drive">
                <FolderOpen size={16} />
              </a>
            )}
            <button type="button" className="btn-secondary icon-btn" title="Editar los datos" aria-label="Editar los datos" onClick={() => setEditando(true)}><Pencil size={16} /></button>
            {entidad.archivada && (
              <button type="button" className="btn-secondary icon-btn" title="Reactivar (volver a mostrarla)" aria-label="Reactivar" onClick={reactivar}><ArchiveRestore size={16} /></button>
            )}
            <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar (o archivar)" aria-label="Eliminar" onClick={() => setEliminando(true)}><Trash2 size={16} /></button>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px 20px' }}>
          {dato('RUC', entidad.ruc)}
          {dato('Sector', entidad.sector)}
          {dato('Provincia', entidad.provincia)}
          {dato('Cantón', entidad.canton)}
          {dato('Dirección', entidad.direccion)}
          {extras.map((x) => dato(x.nombre, x.valor))}
        </div>
        {extras.length === 0 && (
          <p style={{ margin: '12px 0 0', fontSize: '0.82rem', color: '#718096' }}>
            No hay contacto cargado. Los datos de contacto (nombre, teléfono, correo) se llenan con «Editar los datos» y se configuran en Configuración › Campos de la entidad.
          </p>
        )}
      </div>

      {/* Documentos arriba, antes de los contratos (2026-12-21, Leidy). */}
      <DocumentosDeEntidad entidadId={entidad.id} onNuevo={onNuevoDocumento} recargar={recargarDocs} />

      {/* ---------------- contratos ---------------- */}
      <div className="admin-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>
            Contratos <span style={{ fontWeight: 400, fontSize: '0.82rem', color: '#718096' }}>
              {activos.length === 1 ? '1 vigente' : `${activos.length} vigentes`}{valorVigente > 0 ? ` · ${dinero(valorVigente)} en total` : ''}
              {delMes !== null && delMes > 0 && <> · <strong style={{ color: '#1a365d' }}>{dinero(delMes)} en {nombreMes}</strong><AyudaTermino termino={`$ de ${nombreMes}`} texto="La parte de cada orden que corresponde a los días de este mes. Es la misma cuenta del Dashboard y de la lista de Entidades." /></>}
            </span>
          </h3>
          <button type="button" className="btn-secondary" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={() => navigate('/contratacion-publica/contratos')}>Ver todos los contratos →</button>
        </div>
        {contratos.length === 0 ? (
          <div className="empty-state">Esta entidad todavía no tiene contratos. Se crean en <strong>Contratos</strong> («Nuevo contrato») y aquí aparecerán con su vigencia y su valor.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr><th>Contrato</th><th>Vigencia</th><th>Valor</th><th>Puestos</th><th>Estado</th></tr>
              </thead>
              <tbody>
                {contratos.map((c) => {
                  const e = estadoContrato(c);
                  return (
                    <tr key={c.id}>
                      <td>
                        <a className="enlace-tabla" href={`/contratacion-publica/contratos/${c.id}`} onClick={(ev) => { ev.preventDefault(); navigate(`/contratacion-publica/contratos/${c.id}`); }}>
                          <span className="truncate" title={c.numero}>{c.numero}</span>
                        </a>
                        <div style={{ fontSize: '0.75rem', color: '#718096' }}>{c.objeto}{c.tipoCompra ? ` · ${c.tipoCompra}` : ''}</div>
                      </td>
                      <td>{esSinFechas(c) ? <span style={{ color: '#92400e' }}>Sin fechas, por completar</span> : <>{formatoDia(c.fechaInicio)} – {formatoDia(c.fechaFin)}</>}</td>
                      <td>{c.valorTotal ? dinero(c.valorTotal) : <span style={{ color: '#a0aec0' }}>Sin valor</span>}</td>
                      <td>{c.puestos}</td>
                      <td><span className="status-badge" style={{ background: e.bg, color: e.fg }}>{e.texto}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* «Documentos por resolver» salió (2026-12-18, Leidy): lo pendiente se ve en la línea de Documentos de arriba. */}
      <div>
        {/* ---------------- historial ---------------- */}
        <div className="admin-section" style={{ margin: 0 }}>
          <h3 style={{ margin: '0 0 10px' }}>Lo último que pasó</h3>
          {historial.length === 0 ? (
            <div className="empty-state">Todavía no hay movimientos: aquí se ve quién entregó, aprobó o rechazó cada documento de esta entidad.</div>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 13 }}>
              {historial.map((h) => (
                <li key={h.id} style={{ padding: '6px 0', borderBottom: '1px solid #edf2f7' }}>
                  <div>
                    <strong>{h.quien ?? 'Alguien'}</strong> {ACCION_HISTORIAL[h.accion] ?? h.accion.toLowerCase()}{' '}
                    <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer' }} onClick={() => onAbrirSolicitud(h.solicitudId)}>
                      {h.documento} <ExternalLink size={11} aria-hidden style={{ verticalAlign: 'middle' }} />
                    </button>
                  </div>
                  <div style={{ fontSize: '0.75rem', color: '#718096' }}>
                    {MESES_ES[h.mes - 1]} {h.anio} · {new Date(h.cuando).toLocaleString('es-EC', { dateStyle: 'medium', timeStyle: 'short' })}
                    {h.motivo ? ` · «${h.motivo}»` : ''}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {editando && (
        <EntidadFormModal
          entidad={entidad}
          onClose={() => setEditando(false)}
          onSaved={() => { setEditando(false); void cargar(); onCambio(); }}
        />
      )}

      {eliminando && (
        <EliminarEntidadModal
          entidadId={entidad.id}
          nombre={entidad.nombre}
          archivada={entidad.archivada}
          puedeEliminar
          onClose={() => setEliminando(false)}
          onArchivada={() => { setEliminando(false); void cargar(); onCambio(); }}
          onEliminada={() => navigate('/contratacion-publica/entidades')}
        />
      )}
    </div>
  );
}

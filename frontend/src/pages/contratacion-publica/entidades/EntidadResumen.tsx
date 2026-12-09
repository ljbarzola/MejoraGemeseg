import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, ExternalLink, FolderOpen, Pencil, Trash2 } from 'lucide-react';
import {
  archivarEntidadPublica,
  eliminarEntidadPublica,
  getCamposEntidad,
  getEntidadResumen,
  reactivarEntidadPublica,
  type CPEntidadResumen,
} from '../../../services/contratacion-publica.service';
import type { CPEntidadCampo } from '../../../types/contratacion-publica';
import { MESES_ES } from '../../../types/contratacion-publica';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import EntidadFormModal from '../../../components/entidades/EntidadFormModal';
import { dinero, formatoDia } from '../../../components/ventas/dashboard/DashboardBits';
import { ESTADO_COLOR, ESTADO_LABEL, mensajeError } from '../../../utils/entregasCp';

// Resumen de una entidad (2026-12-09): lo primero que se ve al abrirla. Datos y contactos, sus contratos con
// vigencia, monto y estado, los documentos que faltan por resolver y lo último que pasó. Las solicitudes por mes
// (donde se piden y revisan los documentos) están en la otra pestaña.

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** El estado de un contrato en palabras de pantalla (igual que «Contratos por estado» del Dashboard). */
function estadoContrato(c: { estado: string; fechaInicio: string; fechaFin: string }) {
  const hoy = hoyLocal();
  if (c.estado !== 'ACTIVO') return { texto: 'Finalizado', bg: '#edf2f7', fg: '#4a5568' };
  if (c.fechaFin < hoy) return { texto: 'Vencido sin cerrar', bg: '#fff5f5', fg: '#c53030' };
  if (c.fechaInicio > hoy) return { texto: 'Por iniciar', bg: '#ebf8ff', fg: '#2c5282' };
  const d = diasEntre(hoy, c.fechaFin);
  if (d <= 90) return { texto: d === 0 ? 'Vence hoy' : `Vence en ${d} días`, bg: '#fffaf0', fg: '#9c4221' };
  return { texto: 'Vigente', bg: '#f0fff4', fg: '#276749' };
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
}: {
  entidadId: number;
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

  const { entidad, contratos, documentos, historial, dependencias } = datos;
  const activos = contratos.filter((c) => c.estado === 'ACTIVO');
  const valorVigente = activos.reduce((s, c) => s + (c.valorTotal ?? 0), 0);
  const extras = campos
    .filter((c) => c.activo)
    .map((c) => ({ nombre: c.nombre, valor: entidad.camposExtra?.[String(c.id)] }))
    .filter((x) => x.valor !== undefined && x.valor !== null && x.valor !== '');

  const alternarArchivada = async () => {
    setError('');
    try {
      if (entidad.archivada) await reactivarEntidadPublica(entidad.id);
      else await archivarEntidadPublica(entidad.id);
      await cargar();
      onCambio();
    } catch (err) {
      setError(mensajeError(err, entidad.archivada ? 'No se pudo reactivar la entidad.' : 'No se pudo archivar la entidad.'));
    }
  };

  const eliminar = async () => {
    setEliminando(false);
    setError('');
    try {
      await eliminarEntidadPublica(entidad.id);
      navigate('/contratacion-publica/entidades');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo eliminar la entidad.'));
    }
  };

  const textoDependencias = [
    dependencias.contratos ? `${dependencias.contratos} contrato(s)` : '',
    dependencias.documentos ? `${dependencias.documentos} documento(s) pedidos o entregados` : '',
  ].filter(Boolean).join(' y ');

  return (
    <div className="dash-pila">
      {error && <div className="form-error">{error}</div>}

      {/* ---------------- datos ---------------- */}
      <div className="admin-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            Datos de la entidad
            <span className="status-badge" style={entidad.tipo === 'PRIVADA' ? { background: '#fffaf0', color: '#9c4221' } : { background: '#ebf8ff', color: '#2c5282' }}>
              {entidad.tipo === 'PRIVADA' ? 'Privada' : 'Pública'}
            </span>
            {entidad.archivada && <span className="status-badge" style={{ background: '#edf2f7', color: '#4a5568' }}>Archivada</span>}
          </h3>
          <div className="acciones-iconos" style={{ display: 'flex', gap: 6 }}>
            {entidad.driveFolderId && (
              <a className="btn-secondary icon-btn" href={`https://drive.google.com/drive/folders/${entidad.driveFolderId}`} target="_blank" rel="noopener noreferrer" title="Abrir carpeta en Drive" aria-label="Abrir carpeta en Drive">
                <FolderOpen size={16} />
              </a>
            )}
            <button type="button" className="btn-secondary icon-btn" title="Editar los datos" aria-label="Editar los datos" onClick={() => setEditando(true)}><Pencil size={16} /></button>
            <button type="button" className="btn-secondary icon-btn" title={entidad.archivada ? 'Reactivar (volver a mostrarla)' : 'Archivar (ocultarla sin borrar nada)'} aria-label={entidad.archivada ? 'Reactivar' : 'Archivar'} onClick={alternarArchivada}>
              {entidad.archivada ? <ArchiveRestore size={16} /> : <Archive size={16} />}
            </button>
            <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar" aria-label="Eliminar" onClick={() => setEliminando(true)}><Trash2 size={16} /></button>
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

      {/* ---------------- contratos ---------------- */}
      <div className="admin-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>
            Contratos <span style={{ fontWeight: 400, fontSize: '0.82rem', color: '#718096' }}>
              {activos.length} activo(s){valorVigente > 0 ? ` · ${dinero(valorVigente)}` : ''}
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
                      <td>{formatoDia(c.fechaInicio)} – {formatoDia(c.fechaFin)}</td>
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

      <div className="dash-grid dash-grid--2">
        {/* ---------------- documentos por resolver ---------------- */}
        <div className="admin-section" style={{ margin: 0 }}>
          <h3 style={{ margin: '0 0 10px' }}>Documentos por resolver</h3>
          {documentos.length === 0 ? (
            <div className="empty-state">No hay documentos pendientes en solicitudes enviadas. Los pedidos del mes están en la pestaña «Solicitudes por mes».</div>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 13 }}>
              {documentos.map((d) => (
                <li key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 0', borderBottom: '1px solid #edf2f7', alignItems: 'center' }}>
                  <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', minWidth: 0 }} onClick={() => onAbrirSolicitud(d.solicitudId)} title="Abrir la solicitud de este mes">
                    <span className="truncate">{d.nombre}</span>
                    <span style={{ color: '#718096', fontSize: '0.75rem' }}> · {MESES_ES[d.mes - 1]} {d.anio}</span>
                  </button>
                  <span style={{ whiteSpace: 'nowrap', display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ color: d.vencida ? '#c53030' : '#4a5568', fontWeight: d.vencida ? 700 : 400 }}>{d.vencida ? 'Vencido ' : ''}{formatoDia(d.fechaLimite)}</span>
                    <span className="status-badge" style={{ background: ESTADO_COLOR[d.estado].bg, color: ESTADO_COLOR[d.estado].fg }}>{ESTADO_LABEL[d.estado]}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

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

      {eliminando && (dependencias.sePuedeEliminar ? (
        <ConfirmDialog
          title="Eliminar entidad"
          danger
          message={`¿Eliminar «${entidad.nombre}»? No tiene contratos ni documentos, así que no se pierde nada más. Su carpeta en Drive no se borra. Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          onCancel={() => setEliminando(false)}
          onConfirm={eliminar}
        />
      ) : (
        <ConfirmDialog
          title="No se puede eliminar"
          message={
            <>
              <strong>{entidad.nombre}</strong> tiene {textoDependencias}. Borrarla los dejaría sin dueño.
              {entidad.archivada
                ? ' Ya está archivada: no aparece en las listas, y puedes reactivarla cuando quieras.'
                : <> Si ya no trabajas con ella, <strong>archívala</strong>: se oculta sin perder nada y la puedes reactivar cuando quieras.</>}
            </>
          }
          confirmLabel={entidad.archivada ? 'Entendido' : 'Archivar'}
          hideCancel={entidad.archivada}
          onCancel={() => setEliminando(false)}
          onConfirm={() => { setEliminando(false); if (!entidad.archivada) void alternarArchivada(); }}
        />
      ))}
    </div>
  );
}

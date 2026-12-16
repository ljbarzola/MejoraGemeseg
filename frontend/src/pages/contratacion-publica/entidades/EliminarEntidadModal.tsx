import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Archive } from 'lucide-react';
import {
  archivarEntidadPublica,
  eliminarEntidadPublica,
  getImpactoEliminacionEntidad,
  type CPEntidadImpacto,
} from '../../../services/contratacion-publica.service';

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-EC')} ${n === 1 ? uno : varios}`;

const mensajeDe = (err: unknown, porDefecto: string) => {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof m === 'string' && m ? m : porDefecto;
};

/** Las líneas «lo que se perdería»: solo las que tienen algo. */
function lineasDeImpacto(i: CPEntidadImpacto): string[] {
  const l: string[] = [];
  const add = (n: number, uno: string, varios: string) => { if (n > 0) l.push(plural(n, uno, varios)); };
  add(i.contratos.total, 'contrato', 'contratos');
  add(i.puestos, 'puesto de servicio', 'puestos de servicio');
  add(i.horarios, 'horario mensual', 'horarios mensuales');
  add(i.celdas, 'celda de turno', 'celdas de turno');
  add(i.bitacoras, 'bitácora', 'bitácoras');
  add(i.informes, 'informe mensual', 'informes mensuales');
  add(i.solicitudes, 'solicitud mensual de documentos', 'solicitudes mensuales de documentos');
  add(i.documentos, 'documento pedido o entregado', 'documentos pedidos o entregados');
  add(i.adendas, 'adenda', 'adendas');
  add(i.adjuntos, 'archivo adjunto de contrato', 'archivos adjuntos de contratos');
  add(i.ordenes, 'registro de datos de la orden de compra', 'registros de datos de la orden de compra');
  add(i.ausencias, 'falta registrada', 'faltas registradas');
  add(i.marcaciones, 'marcación de llegada', 'marcaciones de llegada');
  add(i.supervision.cronogramas, 'cronograma de supervisión', 'cronogramas de supervisión');
  add(i.supervision.visitas, 'visita de supervisión', 'visitas de supervisión');
  add(i.supervision.asignaciones, 'supervisor asignado a un puesto', 'supervisores asignados a puestos');
  add(i.appGuardia.registros, 'registro de la app del guardia', 'registros de la app del guardia');
  add(i.appGuardia.alertas, 'alerta de la app del guardia', 'alertas de la app del guardia');
  add(i.appGuardia.consignas, 'consigna', 'consignas');
  add(i.appGuardia.dispositivos, 'celular enlazado a un puesto', 'celulares enlazados a puestos');
  add(i.appGuardia.puntosRonda, 'punto de ronda', 'puntos de ronda');
  add(i.avisos, 'aviso o notificación que apuntaba a esta entidad', 'avisos y notificaciones que apuntaban a esta entidad');
  return l;
}

/**
 * Punto de entrada ÚNICO para quitar una entidad (2026-12-16). «¿Deseas eliminar X?» muestra con cifras lo que se perdería y
 * ofrece dos caminos: «Archivar» (recomendado: la oculta y conserva todo, se deshace con «Reactivar») o «Eliminar
 * definitivamente» (borra todo; hay que escribir el nombre de la entidad). Con armas o equipo entregados en sus puestos, la
 * eliminación definitiva queda bloqueada hasta devolverlos. `puedeEliminar` = permiso de Contratación Pública.
 */
export default function EliminarEntidadModal({
  entidadId,
  nombre,
  archivada,
  puedeEliminar,
  onClose,
  onArchivada,
  onEliminada,
}: {
  entidadId: number;
  nombre: string;
  archivada: boolean;
  puedeEliminar: boolean;
  onClose: () => void;
  onArchivada: () => void;
  onEliminada: () => void;
}) {
  const [impacto, setImpacto] = useState<CPEntidadImpacto | null>(null);
  const [cargando, setCargando] = useState(puedeEliminar);
  const [escrito, setEscrito] = useState('');
  const [trabajando, setTrabajando] = useState<'' | 'archivar' | 'eliminar'>('');
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!puedeEliminar) return;
    let vivo = true;
    getImpactoEliminacionEntidad(entidadId)
      .then((i) => { if (vivo) setImpacto(i); })
      .catch((err) => { if (vivo) setError(mensajeDe(err, 'No se pudo revisar qué contiene la entidad. Cierra esta ventana e inténtalo de nuevo.')); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [entidadId, puedeEliminar]);

  // El cuerpo tiene scroll: un error que se pinta arriba no se vería si la persona ya bajó hasta los botones.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const archivar = async () => {
    setTrabajando('archivar');
    setError('');
    try {
      await archivarEntidadPublica(entidadId);
      onArchivada();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo archivar la entidad. Inténtalo de nuevo.'));
      setTrabajando('');
    }
  };

  const eliminar = async () => {
    setTrabajando('eliminar');
    setError('');
    try {
      await eliminarEntidadPublica(entidadId, escrito.trim());
      onEliminada();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo eliminar la entidad. No se borró nada; inténtalo de nuevo.'));
      setTrabajando('');
    }
  };

  const confirmado = escrito.trim().toLowerCase() === nombre.trim().toLowerCase();
  const bloqueada = !!impacto?.bloqueo;
  const lineas = impacto ? lineasDeImpacto(impacto) : [];
  const ocupado = trabajando !== '';

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={ocupado ? undefined : onClose}>
      <div className="modal" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} color="#c53030" />
            ¿Deseas eliminar {nombre}?
          </h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5, maxHeight: '62vh', overflowY: 'auto' }}>
          {error && <div className="form-error" ref={errorRef}>{error}</div>}
          {cargando && <div>Revisando qué contiene la entidad…</div>}

          {!puedeEliminar && (
            <p style={{ margin: 0 }}>
              Con tu permiso puedes <strong>archivarla</strong>: se oculta de la lista sin perder nada y la puedes reactivar cuando quieras.
              Eliminarla definitivamente solo lo puede hacer Contratación Pública.
            </p>
          )}

          {impacto && (
            <>
              {impacto.guardias.total > 0 && (
                <div style={{ background: '#fffaf0', border: '1px solid #f6ad55', borderRadius: 8, padding: '10px 12px', margin: '0 0 12px' }}>
                  <strong>Los guardias no se borran: quedan sin puesto.</strong>
                  <div style={{ marginTop: 4 }}>
                    {plural(impacto.guardias.total, 'guardia está asignado', 'guardias están asignados')} a estos puestos:{' '}
                    {impacto.guardias.nombres.join(', ')}{impacto.guardias.mas > 0 ? ` y ${impacto.guardias.mas} más` : ''}.
                  </div>
                </div>
              )}

              <p style={{ margin: '0 0 10px' }}>
                {lineas.length === 0
                  ? 'Esta entidad no tiene contratos ni documentos: eliminarla no se lleva nada más.'
                  : 'Si la eliminas definitivamente, se borra esto y no se puede deshacer:'}
              </p>
              {lineas.length > 0 && (
                <ul style={{ margin: '0 0 12px', paddingLeft: 20, columnCount: 2, columnGap: 24 }}>
                  {lineas.map((t) => <li key={t} style={{ breakInside: 'avoid' }}>{t}</li>)}
                </ul>
              )}
              {impacto.contratos.total > 0 && (
                <p style={{ margin: '0 0 12px', fontSize: '0.85rem', color: '#4a5568' }}>
                  Contratos: {impacto.contratos.numeros.join(', ')}{impacto.contratos.mas > 0 ? ` y ${impacto.contratos.mas} más` : ''}.
                </p>
              )}

              <p style={{ margin: '0 0 4px', fontWeight: 600 }}>Lo que NO se borra</p>
              <ul style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: '0.9rem' }}>
                <li>
                  {impacto.entidad.tieneCarpetaDrive
                    ? 'La carpeta de la entidad en Google Drive y todos sus archivos: solo dejan de estar enlazados (al sincronizar con Drive, la carpeta saldrá como «carpeta sin entidad»).'
                    : 'Nada en Google Drive.'}
                </li>
                {impacto.conservado.historialLaboral > 0 && (
                  <li>El historial laboral de las personas ({impacto.conservado.historialLaboral}): se conserva y queda cerrado a hoy.</li>
                )}
                {impacto.conservado.movimientosInventario > 0 && (
                  <li>El historial de movimientos de inventario ({impacto.conservado.movimientosInventario}).</li>
                )}
                {impacto.conservado.rrhhEnlazada && <li>La entidad en RRHH, con sus requisitos y asignaciones: queda «sin enlazar».</li>}
                <li>Los históricos mensuales de la empresa (Dashboard) y el registro de los agentes.</li>
              </ul>

              {impacto.bloqueo && (
                <div className="form-error" style={{ marginBottom: 12 }}>
                  <strong>Antes de eliminarla:</strong> {impacto.bloqueo}
                  {impacto.inventario.armasLista.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                      {impacto.inventario.armasLista.map((a) => <li key={a.serie}>Arma {a.serie} ({a.clase}) en «{a.puesto}»</li>)}
                      {impacto.inventario.armas > impacto.inventario.armasLista.length && (
                        <li>y {impacto.inventario.armas - impacto.inventario.armasLista.length} arma(s) más</li>
                      )}
                    </ul>
                  )}
                  {impacto.inventario.equipoLista.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                      {impacto.inventario.equipoLista.map((e) => <li key={`${e.articulo}|${e.puesto}`}>{e.cantidad} × {e.articulo} en «{e.puesto}»</li>)}
                    </ul>
                  )}
                </div>
              )}

              {!bloqueada && (
                <>
                  <label htmlFor="eliminar-entidad-nombre" style={{ display: 'block', fontSize: '0.85rem', marginBottom: 4 }}>
                    Para eliminarla definitivamente, escribe el nombre de la entidad: <strong>{nombre}</strong>
                  </label>
                  <input
                    id="eliminar-entidad-nombre"
                    type="text"
                    value={escrito}
                    onChange={(e) => setEscrito(e.target.value)}
                    placeholder={nombre}
                    autoComplete="off"
                    style={{ width: '100%' }}
                  />
                </>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={ocupado}>Cancelar</button>
          {!archivada && (
            <button type="button" className="auth-btn" onClick={archivar} disabled={ocupado || cargando} title="La oculta de la lista y conserva todo su historial. Se deshace con «Reactivar».">
              <Archive size={15} style={{ marginRight: 6, verticalAlign: '-2px' }} />
              {trabajando === 'archivar' ? 'Archivando…' : 'Archivar (recomendado)'}
            </button>
          )}
          {puedeEliminar && (
            <button
              type="button"
              className="auth-btn"
              style={{ background: '#c53030', borderColor: '#c53030' }}
              onClick={eliminar}
              disabled={!impacto || bloqueada || !confirmado || ocupado}
            >
              {trabajando === 'eliminar' ? 'Eliminando…' : 'Eliminar definitivamente'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

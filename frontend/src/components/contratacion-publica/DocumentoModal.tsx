import { RegistroFechasContext, useFechasInvalidas } from '../common/fechasInvalidas';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { AdminUser } from '../../services/user.service';
import type { CPEntregaDocumento } from '../../types/contratacion-publica';
import ErrorBanner from '../common/ErrorBanner';
import DateInput from '../common/DateInput';
import { mensajeError } from '../../utils/entregasCp';
import '../documentos/biblioteca/documentos.css';
import '../common/columnPicker.css';

export const ultimoDiaDelMes = (anio: number, mes: number) =>
  `${anio}-${String(mes).padStart(2, '0')}-${String(new Date(anio, mes, 0).getDate()).padStart(2, '0')}`;

export interface DocumentoPayload {
  nombre: string;
  descripcion: string;
  departmentId: number | null;
  fechaLimite: string;
  responsableIds: number[];
}

/**
 * Ventana de «Agregar / Editar documento» de una solicitud mensual. La usan dos caminos (2026-12-09):
 * la vista de una entidad (el documento va a la solicitud abierta) y «Por entregar › Nuevo documento»
 * (antes se elige la entidad y el mes, que llegan en `destino`). Quien la abre decide qué pasa al guardar
 * (`onGuardar`): si lanza un error, aquí se muestra en un aviso corto.
 */
export default function DocumentoModal({
  titulo,
  textoGuardar,
  editando,
  anio,
  mes,
  enviada,
  destino,
  bloqueado = false,
  sinArea = false,
  fechaMinima,
  usuarios,
  departamentos,
  nombreSugerido,
  responsablesIniciales,
  responsablesOpcionales = false,
  onCancel,
  onGuardar,
}: {
  titulo: string;
  textoGuardar: string;
  editando: CPEntregaDocumento | null;
  /** Mes de la solicitud: de ahí sale la fecha límite sugerida (último día del mes). */
  anio: number;
  mes: number;
  /** La solicitud ya fue enviada: quien se agregue recibe un aviso. */
  enviada: boolean;
  /** Bloque que va arriba de los campos (en «Nuevo documento»: entidad y mes). */
  destino?: ReactNode;
  /** Impide guardar (falta elegir la entidad, por ejemplo). */
  bloqueado?: boolean;
  /** Oculta el selector «Área» del documento (en «Pedir documento» el área que pide se toma sola de quien pide). */
  sinArea?: boolean;
  /** Fecha límite más antigua que se acepta (AAAA-MM-DD); sin ella se acepta cualquiera. */
  fechaMinima?: string;
  usuarios: AdminUser[];
  departamentos: { id: number; name: string }[];
  /** Nombre que se propone mientras la persona no lo escriba (en «Pedir documento»: el del tipo elegido). */
  nombreSugerido?: string;
  /** Responsables marcados al abrir (en «Renovar»: quien tramita el documento). */
  responsablesIniciales?: number[];
  /** Los responsables no son obligatorios (cuando el pedido se adjunta ya entregado con el documento vigente). */
  responsablesOpcionales?: boolean;
  onCancel: () => void;
  onGuardar: (payload: DocumentoPayload) => Promise<void>;
}) {
  const fechasMalas = useFechasInvalidas();
  const sugerida = ultimoDiaDelMes(anio, mes);
  const [nombre, setNombre] = useState(editando?.nombre ?? '');
  const [descripcion, setDescripcion] = useState(editando?.descripcion ?? '');
  const [departmentId, setDepartmentId] = useState<string>(editando?.departmentId ? String(editando.departmentId) : '');
  const [fechaLimite, setFechaLimite] = useState(editando?.fechaLimite ?? sugerida);
  const [fechaTocada, setFechaTocada] = useState(!!editando);
  const [seleccion, setSeleccion] = useState<number[]>(editando?.responsables.map((r) => r.id) ?? responsablesIniciales ?? []);
  const [nombreTocado, setNombreTocado] = useState(!!editando);
  const errorRef = useRef<HTMLDivElement>(null);
  const [filtroArea, setFiltroArea] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  // Mientras no escriba el nombre, se usa el sugerido (el del tipo elegido).
  useEffect(() => {
    if (!nombreTocado && nombreSugerido !== undefined) setNombre(nombreSugerido);
  }, [nombreSugerido, nombreTocado]);

  // El aviso de error se pinta arriba: si la persona ya bajó hasta el botón, hay que llevarlo a la vista.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // Si todavía no tocó la fecha, sigue al mes elegido arriba.
  useEffect(() => {
    if (!fechaTocada) setFechaLimite(sugerida);
  }, [sugerida, fechaTocada]);

  const visibles = usuarios.filter((u) => {
    if (seleccion.includes(u.id)) return true;
    if (filtroArea && String(u.department?.id ?? '') !== filtroArea) return false;
    const q = busqueda.trim().toLowerCase();
    return !q || u.fullName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  const alternar = (uid: number) =>
    setSeleccion((s) => (s.includes(uid) ? s.filter((x) => x !== uid) : [...s, uid]));

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!nombre.trim()) { setError('El nombre del documento es obligatorio.'); return; }
    if (seleccion.length === 0 && !responsablesOpcionales) { setError('Elige al menos una persona responsable.'); return; }
    if (fechaMinima && fechaLimite < fechaMinima) { setError('La fecha límite ya pasó. Elige hoy o una fecha posterior.'); return; }
    setGuardando(true);
    setError('');
    try {
      await onGuardar({
        nombre: nombre.trim(),
        descripcion: descripcion.trim(),
        departmentId: departmentId ? Number(departmentId) : null,
        fechaLimite,
        responsableIds: seleccion,
      });
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo guardar el documento.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titulo}</h3>
          <button className="modal-close" onClick={onCancel} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
            <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
            {destino}
            {enviada && (
              <div style={{ background: '#ebf8ff', color: '#2a4365', borderRadius: 8, padding: '8px 12px', fontSize: '0.82rem', marginBottom: 12 }}>
                Esta solicitud ya fue enviada: quien se agregue o cambie de fecha recibirá un aviso.
              </div>
            )}
            <div className="form-group">
              <label>Documento *</label>
              <input value={nombre} onChange={(e) => { setNombre(e.target.value); setNombreTocado(true); }} placeholder="Ej: Planilla de aportes al IESS" required />
            </div>
            <div className="form-group">
              <label>Descripción</label>
              <textarea value={descripcion} onChange={(e) => setDescripcion(e.target.value)} rows={2} placeholder="Qué debe contener o cualquier indicación" />
            </div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {!sinArea && (
                <div className="form-group" style={{ flex: '1 1 200px' }}>
                  <label>Área</label>
                  <select className="sel-propio" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
                    <option value="">Sin área</option>
                    {departamentos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </div>
              )}
              <div className="form-group" style={{ flex: '1 1 200px' }}>
                <label>Fecha límite *</label>
                <DateInput value={fechaLimite} onChange={(v) => { setFechaLimite(v); setFechaTocada(true); }} min={fechaMinima} required />
              </div>
            </div>
            <div className="form-group">
              <label>Responsables{responsablesOpcionales ? '' : ' *'} ({seleccion.length} elegido{seleccion.length === 1 ? '' : 's'})</label>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                <select className="sel-propio" value={filtroArea} onChange={(e) => setFiltroArea(e.target.value)} style={{ flex: '0 1 180px' }}>
                  <option value="">Todas las áreas</option>
                  {departamentos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar persona..." style={{ flex: '1 1 160px', minWidth: 0 }} />
              </div>
              <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                {visibles.length === 0 ? (
                  <div style={{ padding: 10, fontSize: '0.82rem', color: '#718096' }}>No hay personas con ese filtro.</div>
                ) : visibles.map((u) => (
                  <label key={u.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 10px', fontWeight: 400, cursor: 'pointer' }}>
                    <input type="checkbox" className="cpm-check" checked={seleccion.includes(u.id)} onChange={() => alternar(u.id)} />
                    <span>{u.fullName}</span>
                    <span style={{ color: '#718096', fontSize: '0.75rem' }}>{u.department?.name ?? 'Sin área'}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onCancel}>Cancelar</button>
            <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || guardando || bloqueado}>{guardando ? 'Guardando...' : textoGuardar}</button>
          </div>
        </form>
      </div>
    </div>
    </RegistroFechasContext.Provider>
  );
}

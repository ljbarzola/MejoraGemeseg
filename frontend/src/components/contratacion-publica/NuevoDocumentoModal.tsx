import { useEffect, useMemo, useState } from 'react';
import {
  addDocumentoSolicitud,
  createSolicitud,
  getEntidadesPublicas,
  getSolicitudesDeEntidad,
} from '../../services/contratacion-publica.service';
import { getUsers, type AdminUser } from '../../services/user.service';
import { MESES_ES, type CPEntidadPublica, type CPSolicitudResumen } from '../../types/contratacion-publica';
import { tituloMes } from '../../utils/entregasCp';
import DocumentoModal from './DocumentoModal';

export interface DocumentoCreado {
  entidadId: number;
  entidadNombre: string;
  solicitudId: number;
  periodo: string;
  /** false = la solicitud sigue en borrador: nadie ha recibido aviso todavía. */
  enviada: boolean;
}

/**
 * «Por entregar › Nuevo documento» (2026-12-09): pedir un documento sin pasar antes por la entidad. Se elige la
 * entidad y el mes (si ese mes todavía no tiene solicitud, se crea al guardar) y se llenan los datos del
 * documento en la misma ventana. Los documentos son de la entidad y el mes, no de un contrato.
 */
export default function NuevoDocumentoModal({
  onCancel,
  onCreado,
}: {
  onCancel: () => void;
  onCreado: (r: DocumentoCreado) => void;
}) {
  const hoy = new Date();
  const [entidades, setEntidades] = useState<CPEntidadPublica[] | null>(null);
  const [usuarios, setUsuarios] = useState<AdminUser[]>([]);
  const [entidadId, setEntidadId] = useState('');
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [solicitudes, setSolicitudes] = useState<CPSolicitudResumen[] | null>(null);
  const [falloCarga, setFalloCarga] = useState(false);

  useEffect(() => {
    getEntidadesPublicas().then(setEntidades).catch(() => { setEntidades([]); setFalloCarga(true); });
    getUsers({ isActive: 'true' }).then(setUsuarios).catch(() => setUsuarios([]));
  }, []);

  // Las solicitudes de la entidad elegida, para decir si ese mes ya existe.
  useEffect(() => {
    setSolicitudes(null);
    if (!entidadId) return;
    let vivo = true;
    getSolicitudesDeEntidad(Number(entidadId))
      .then((r) => { if (vivo) setSolicitudes(r.solicitudes); })
      .catch(() => { if (vivo) setSolicitudes([]); });
    return () => { vivo = false; };
  }, [entidadId]);

  const departamentos = useMemo(() => {
    const m = new Map<number, string>();
    usuarios.forEach((u) => { if (u.department) m.set(u.department.id, u.department.name); });
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [usuarios]);

  const entidad = entidades?.find((e) => String(e.id) === entidadId) ?? null;
  const existente = solicitudes?.find((s) => s.anio === anio && s.mes === mes) ?? null;

  const destino = (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', marginBottom: 14, background: '#f8fafc' }}>
      <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#4a5568', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 8 }}>
        ¿Para qué entidad y qué mes?
      </div>
      <div className="form-group" style={{ marginBottom: 12 }}>
        <label>Entidad *</label>
        <select value={entidadId} onChange={(e) => setEntidadId(e.target.value)} required>
          <option value="">{entidades === null ? 'Cargando entidades...' : 'Elige una entidad'}</option>
          {(entidades ?? []).map((e) => (
            <option key={e.id} value={e.id}>{e.nombre}{e.tipo === 'PRIVADA' ? ' (privada)' : ''}</option>
          ))}
        </select>
        {falloCarga && <div style={{ fontSize: '0.8rem', color: '#c53030', marginTop: 4 }}>No se pudieron cargar las entidades. Cierra la ventana y vuelve a intentar.</div>}
        {entidades !== null && entidades.length === 0 && !falloCarga && (
          <div style={{ fontSize: '0.8rem', color: '#718096', marginTop: 4 }}>Todavía no hay entidades. Créalas primero en Entidades.</div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div className="form-group" style={{ flex: '1 1 160px', marginBottom: 0 }}>
          <label>Mes *</label>
          <select value={mes} onChange={(e) => setMes(Number(e.target.value))}>
            {MESES_ES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <div className="form-group" style={{ flex: '1 1 110px', marginBottom: 0 }}>
          <label>Año *</label>
          <input type="number" min={2000} max={2100} value={anio} onChange={(e) => setAnio(Number(e.target.value))} required />
        </div>
      </div>
      {entidadId && solicitudes !== null && (
        <div style={{ fontSize: '0.8rem', color: '#2a4365', marginTop: 10 }}>
          {existente
            ? <>Ya existe la solicitud de <strong>{tituloMes(existente.anio, existente.mes, existente.periodoCiclo)}</strong> ({existente.estado === 'ENVIADA' ? 'enviada' : 'borrador'}, {existente.total} documento(s)): el documento se agrega ahí.</>
            : <>{entidad?.nombre ?? 'Esta entidad'} todavía no tiene solicitud de <strong>{MESES_ES[mes - 1]} {anio}</strong>: se crea al guardar, en borrador. Nadie recibe aviso hasta que la envíes.</>}
        </div>
      )}
    </div>
  );

  return (
    <DocumentoModal
      titulo="Nuevo documento"
      textoGuardar="Agregar documento"
      editando={null}
      anio={anio}
      mes={mes}
      enviada={existente?.estado === 'ENVIADA'}
      destino={destino}
      bloqueado={!entidadId || solicitudes === null}
      usuarios={usuarios}
      departamentos={departamentos}
      onCancel={onCancel}
      onGuardar={async (p) => {
        const id = Number(entidadId);
        const solicitud = existente ?? (await createSolicitud(id, { anio, mes, copiarMesAnterior: false }));
        await addDocumentoSolicitud(solicitud.id, { ...p, departmentId: p.departmentId ?? undefined });
        onCreado({
          entidadId: id,
          entidadNombre: entidad?.nombre ?? '',
          solicitudId: solicitud.id,
          periodo: tituloMes(anio, mes, existente?.periodoCiclo ?? null),
          enviada: (existente ? existente.estado : 'BORRADOR') === 'ENVIADA',
        });
      }}
    />
  );
}

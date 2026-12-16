import { useEffect, useMemo, useState } from 'react';
import {
  addDocumentoSolicitud,
  createSolicitud,
  createSolicitudSinRegistrar,
  getEntidadesPublicas,
  getSolicitudesDeEntidad,
  getSolicitudesSinRegistrar,
  type CPSolicitudSinRegistrarResumen,
} from '../../services/contratacion-publica.service';
import { getUsers, type AdminUser } from '../../services/user.service';
import { MESES_ES, type CPEntidadPublica, type CPSolicitudResumen } from '../../types/contratacion-publica';
import { tituloMes } from '../../utils/entregasCp';
import DocumentoModal from './DocumentoModal';

/** Valor del selector de entidad para «Otra (escribir nombre)». */
const OTRA = '__otra__';
const MOTIVOS_SUGERIDOS = ['Subasta / proceso por participar', 'Otro'];
const normalizar = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();

export interface DocumentoCreado {
  /** null = pedido a nombre de una entidad sin registrar. */
  entidadId: number | null;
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
  // «Otra»: nombre escrito (no se registra como entidad) y motivo opcional.
  const [nombreOtra, setNombreOtra] = useState('');
  const [motivo, setMotivo] = useState('');
  const [sinRegistrar, setSinRegistrar] = useState<CPSolicitudSinRegistrarResumen[]>([]);
  const esOtra = entidadId === OTRA;

  useEffect(() => {
    getEntidadesPublicas().then(setEntidades).catch(() => { setEntidades([]); setFalloCarga(true); });
    getUsers({ isActive: 'true' }).then(setUsuarios).catch(() => setUsuarios([]));
    // Los pedidos sin entidad ya hechos: sirven para sugerir el nombre y saber si ese mes ya existe.
    getSolicitudesSinRegistrar().then(setSinRegistrar).catch(() => setSinRegistrar([]));
  }, []);

  // Las solicitudes de la entidad elegida, para decir si ese mes ya existe.
  useEffect(() => {
    setSolicitudes(null);
    if (!entidadId || entidadId === OTRA) return;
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
  const existenteOtra = esOtra && nombreOtra.trim()
    ? sinRegistrar.find((s) => s.anio === anio && s.mes === mes && normalizar(s.entidadNombre) === normalizar(nombreOtra)) ?? null
    : null;
  const existente = esOtra ? existenteOtra : (solicitudes?.find((s) => s.anio === anio && s.mes === mes) ?? null);
  const nombresPrevios = [...new Set(sinRegistrar.map((s) => s.entidadNombre))];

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
          <option value={OTRA}>Otra (escribir nombre)</option>
        </select>
        {falloCarga && <div style={{ fontSize: '0.8rem', color: '#c53030', marginTop: 4 }}>No se pudieron cargar las entidades. Cierra la ventana y vuelve a intentar.</div>}
        {entidades !== null && entidades.length === 0 && !falloCarga && (
          <div style={{ fontSize: '0.8rem', color: '#718096', marginTop: 4 }}>Todavía no hay entidades registradas: escribe el nombre en «Otra».</div>
        )}
      </div>
      {esOtra && (
        <>
          <div className="form-group" style={{ marginBottom: 12 }}>
            <label>Nombre de la entidad *</label>
            <input
              value={nombreOtra}
              onChange={(e) => setNombreOtra(e.target.value)}
              list="cp-nombres-sin-registrar"
              maxLength={200}
              placeholder="Ej.: Municipio de ..."
              required
            />
            <datalist id="cp-nombres-sin-registrar">
              {nombresPrevios.map((n) => <option key={n} value={n} />)}
            </datalist>
            <div style={{ fontSize: '0.78rem', color: '#718096', marginTop: 4 }}>
              Solo se guarda en este pedido: no se registra como entidad ni suma a tus procesos proyectados.
            </div>
          </div>
          <div className="form-group" style={{ marginBottom: 12 }}>
            <label>Motivo (opcional)</label>
            <input value={motivo} onChange={(e) => setMotivo(e.target.value)} list="cp-motivos-sin-registrar" maxLength={200} placeholder="Ej.: Subasta / proceso por participar" />
            <datalist id="cp-motivos-sin-registrar">
              {MOTIVOS_SUGERIDOS.map((m) => <option key={m} value={m} />)}
            </datalist>
          </div>
        </>
      )}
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
      {esOtra && nombreOtra.trim() && (
        <div style={{ fontSize: '0.8rem', color: '#2a4365', marginTop: 10 }}>
          {existente
            ? <>Ya hay un pedido de <strong>{existenteOtra?.entidadNombre}</strong> para <strong>{MESES_ES[mes - 1]} {anio}</strong>: el documento se agrega ahí.</>
            : <>Se crea el pedido de <strong>{nombreOtra.trim()}</strong> para <strong>{MESES_ES[mes - 1]} {anio}</strong>. Los responsables reciben el aviso al guardar.</>}
        </div>
      )}
      {entidadId && !esOtra && solicitudes !== null && (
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
      enviada={esOtra || existente?.estado === 'ENVIADA'}
      destino={destino}
      bloqueado={!entidadId || (esOtra ? !nombreOtra.trim() : solicitudes === null)}
      usuarios={usuarios}
      departamentos={departamentos}
      onCancel={onCancel}
      onGuardar={async (p) => {
        if (esOtra) {
          // Sin entidad registrada: el pedido nace enviado (no hay ficha de entidad desde donde enviarlo).
          const pedido = await createSolicitudSinRegistrar({ entidadNombre: nombreOtra, motivo: motivo.trim() || undefined, anio, mes });
          await addDocumentoSolicitud(pedido.id, { ...p, departmentId: p.departmentId ?? undefined });
          onCreado({
            entidadId: null,
            entidadNombre: pedido.entidadNombre,
            solicitudId: pedido.id,
            periodo: tituloMes(anio, mes, null),
            enviada: true,
          });
          return;
        }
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

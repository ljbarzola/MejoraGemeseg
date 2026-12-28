import { useEffect, useMemo, useState } from 'react';
import {
  addDocumentoSolicitud,
  createPedido,
  createSolicitud,
  getEntidadesPublicas,
  getSolicitudesDeEntidad,
  getSolicitudesSinRegistrar,
  type CPSolicitudSinRegistrarResumen,
} from '../../services/contratacion-publica.service';
import { getUsers, type AdminUser } from '../../services/user.service';
import { useSinHistoricas } from '../entidades/useSinHistoricas';
import { getTiposDocumento, getVigentes } from '../../services/documentos.service';
import type { Documento, DocumentoVigente, TipoDocumento } from '../../types/documentos';
import { ALCANCE_LABEL } from '../../types/documentos';
import BuscadorSelect from '../common/BuscadorSelect';
import TipoDocumentoModal from './biblioteca/TipoDocumentoModal';
import { formatoFecha } from './biblioteca/documentosUi';
import { MESES_ES, type CPEntidadPublica, type CPSolicitudResumen, type CPTipoPedido } from '../../types/contratacion-publica';
import { tituloMes } from '../../utils/entregasCp';
import { getUser } from '../../services/auth.service';
import DocumentoModal from '../contratacion-publica/DocumentoModal';
import './biblioteca/documentos.css';

export interface DocumentoCreado {
  tipo: CPTipoPedido;
  nombre: string;
  /** Entidad registrada o proceso escrito; vacío en un pedido general. */
  paraNombre: string;
  entidadId: number | null;
  solicitudId: number;
  /** Solo en pedidos de una entidad (llevan mes y pueden quedar en borrador). */
  periodo?: string;
  /** false = la solicitud de la entidad sigue en borrador: nadie ha recibido aviso todavía. */
  enviada: boolean;
  /** Se adjuntó el documento vigente: el pedido nace entregado y queda por aprobar. */
  adjuntado?: boolean;
}


/**
 * «Pedir documento»: cualquier persona le pide un documento a otras (de cualquier área). El pedido es general de la
 * empresa. Solo quien trabaja en Contratación Pública puede, además, pedirlo para una entidad registrada o para un
 * proceso por participar (una subasta, por ejemplo), que no se registra como entidad.
 */
export default function PedirDocumentoModal({
  puedeElegirDestino,
  renovar = null,
  onCancel,
  onCreado,
}: {
  puedeElegirDestino: boolean;
  /** «Renovar» un documento: el pedido nace ligado a él y, al aprobarlo, lo entregado pasa a ser el vigente. */
  renovar?: Documento | null;
  onCancel: () => void;
  onCreado: (r: DocumentoCreado) => void;
}) {
  const hoy = new Date();
  const [paraQue, setParaQue] = useState<CPTipoPedido>('GENERAL');
  const [entidades, setEntidades] = useState<CPEntidadPublica[] | null>(null);
  const [usuarios, setUsuarios] = useState<AdminUser[]>([]);
  const [entidadId, setEntidadId] = useState('');
  const { visibles: entidadesVisibles, casilla: casillaInactivas } = useSinHistoricas(entidades ?? [], entidadId);
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [solicitudes, setSolicitudes] = useState<CPSolicitudResumen[] | null>(null);
  const [falloCarga, setFalloCarga] = useState(false);
  const [proceso, setProceso] = useState('');
  const [procesosPrevios, setProcesosPrevios] = useState<CPSolicitudSinRegistrarResumen[]>([]);
  const [tipos, setTipos] = useState<TipoDocumento[]>([]);
  const [tipoId, setTipoId] = useState<number | ''>(renovar?.tipoId ?? '');
  const [vigentes, setVigentes] = useState<DocumentoVigente[]>([]);
  const [versionAdjunta, setVersionAdjunta] = useState<number | null>(null);
  const [creandoTipo, setCreandoTipo] = useState(false);

  useEffect(() => {
    getUsers({ isActive: 'true' }).then(setUsuarios).catch(() => setUsuarios([]));
    if (!puedeElegirDestino) return;
    getEntidadesPublicas().then(setEntidades).catch(() => { setEntidades([]); setFalloCarga(true); });
    getSolicitudesSinRegistrar().then(setProcesosPrevios).catch(() => setProcesosPrevios([]));
  }, [puedeElegirDestino]);

  useEffect(() => {
    getTiposDocumento().then(setTipos).catch((err) => console.error(err));
  }, []);

  // Los documentos vigentes del tipo elegido, para «Adjuntar el vigente» (no en una renovación: ahí hace falta uno nuevo).
  useEffect(() => {
    setVigentes([]);
    setVersionAdjunta(null);
    if (!tipoId || renovar) return;
    let vivo = true;
    getVigentes(tipoId).then((v) => { if (vivo) setVigentes(v); }).catch((err) => console.error(err));
    return () => { vivo = false; };
  }, [tipoId, renovar]);

  // Las solicitudes de la entidad elegida, para decir si ese mes ya existe.
  useEffect(() => {
    setSolicitudes(null);
    if (paraQue !== 'ENTIDAD' || !entidadId) return;
    let vivo = true;
    getSolicitudesDeEntidad(Number(entidadId))
      .then((r) => { if (vivo) setSolicitudes(r.solicitudes); })
      .catch(() => { if (vivo) setSolicitudes([]); });
    return () => { vivo = false; };
  }, [paraQue, entidadId]);

  // Nadie se pide un documento a sí mismo: quien pide sale de la lista de responsables (solo en pedidos generales y de
  // proceso; en los de una entidad la solicitud se arma como siempre).
  const miId = getUser()?.id;
  const sinMi = paraQue === 'ENTIDAD' ? usuarios : usuarios.filter((u) => u.id !== miId);
  const hoyIso = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;

  const departamentos = useMemo(() => {
    const m = new Map<number, string>();
    usuarios.forEach((u) => { if (u.department) m.set(u.department.id, u.department.name); });
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [usuarios]);

  const entidad = entidades?.find((e) => String(e.id) === entidadId) ?? null;
  const existente = paraQue === 'ENTIDAD' ? (solicitudes?.find((s) => s.anio === anio && s.mes === mes) ?? null) : null;
  const nombresPrevios = [...new Set(procesosPrevios.filter((s) => s.tipoPedido === 'PROCESO').map((s) => s.entidadNombre))];
  const falta = paraQue === 'ENTIDAD' ? !entidadId || solicitudes === null : paraQue === 'PROCESO' ? !proceso.trim() : false;

  const tipo = tipos.find((x) => x.id === tipoId) ?? null;
  const nombreSugerido = renovar ? `Renovación: ${renovar.nombre}${renovar.alcance !== 'GENERAL' ? ` (${renovar.aplicaA})` : ''}` : tipo?.nombre;

  const bloqueTipo = (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', marginBottom: 14, background: '#f8fafc' }}>
      {renovar ? (
        <div style={{ fontSize: '0.85rem', color: '#2a4365' }}>
          Renovación de <strong>{renovar.nombre}</strong>{renovar.alcance !== 'GENERAL' ? ` (${renovar.aplicaA})` : ''}
          {renovar.venceEl ? <> · vence {formatoFecha(renovar.venceEl)}</> : null}. Al aprobar lo entregado, pasa a ser el documento vigente y el anterior queda en «Versiones anteriores».
        </div>
      ) : (
        <>
          <div className="form-group" style={{ marginBottom: vigentes.length > 0 ? 12 : 0 }}>
            <label htmlFor="pd-tipo">Tipo de documento (opcional)</label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <BuscadorSelect
                  id="pd-tipo"
                  value={tipoId}
                  options={tipos.map((x) => ({ value: x.id, label: x.nombre, detalle: ALCANCE_LABEL[x.alcance] }))}
                  onChange={(v) => setTipoId(v === '' ? '' : Number(v))}
                  placeholder="Elige un tipo si es uno que se repite…"
                  vacio="Sin tipo (pedido libre)"
                />
              </div>
              <button type="button" className="btn-secondary" onClick={() => setCreandoTipo(true)} title="Crear un tipo que todavía no existe">Tipo nuevo</button>
            </div>
            <div style={{ fontSize: '0.78rem', color: '#718096', marginTop: 4 }}>Con un tipo, quien lo entrega puede usar el documento vigente de la empresa, o entregarlo sin archivo si el tipo no lo exige.</div>
          </div>
          {vigentes.length > 0 && (
            <div className="doc-bloque-vigente" role="group" aria-label="Adjuntar el vigente">
              <strong>Ya hay un documento vigente de este tipo. ¿Lo adjuntas?</strong>
              <label>
                <input type="radio" className="doc-radio" name="pd-vigente" checked={versionAdjunta === null} onChange={() => setVersionAdjunta(null)} />
                <span>No, lo entrega otra persona</span>
              </label>
              {vigentes.map((v) => (
                <label key={v.versionId}>
                  <input type="radio" className="doc-radio" name="pd-vigente" checked={versionAdjunta === v.versionId} onChange={() => setVersionAdjunta(v.versionId)} />
                  <span>{v.nombre}{v.aplicaA && v.aplicaA !== 'General' && !v.nombre.includes(v.aplicaA) ? ` · ${v.aplicaA}` : ''}{v.venceEl ? ` · vence ${formatoFecha(v.venceEl)}` : ''}</span>
                </label>
              ))}
              {versionAdjunta !== null && <div style={{ fontSize: '0.78rem', color: '#276749', marginTop: 4 }}>El pedido se crea ya entregado y queda por aprobar. No hace falta elegir responsables.</div>}
            </div>
          )}
        </>
      )}
    </div>
  );

  const destino = puedeElegirDestino && !renovar ? (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', marginBottom: 14, background: '#f8fafc' }}>
      <div className="form-group" style={{ marginBottom: paraQue === 'GENERAL' ? 0 : 12 }}>
        <label>¿Para qué es? (opcional)</label>
        <select className="sel-propio" value={paraQue} onChange={(e) => setParaQue(e.target.value as CPTipoPedido)}>
          <option value="GENERAL">Documento general de la empresa</option>
          <option value="ENTIDAD">Una entidad registrada</option>
          <option value="PROCESO">Un proceso por participar</option>
        </select>
        {paraQue === 'GENERAL' && (
          <div style={{ fontSize: '0.78rem', color: '#718096', marginTop: 4 }}>No es de ninguna entidad (por ejemplo, un permiso de la empresa).</div>
        )}
      </div>
      {paraQue === 'PROCESO' && (
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label>Nombre del proceso *</label>
          <input
            value={proceso}
            onChange={(e) => setProceso(e.target.value)}
            list="pd-procesos-previos"
            maxLength={200}
            placeholder="Ej.: Subasta del Municipio de ..."
            required
          />
          <datalist id="pd-procesos-previos">
            {nombresPrevios.map((n) => <option key={n} value={n} />)}
          </datalist>
          <div style={{ fontSize: '0.78rem', color: '#718096', marginTop: 4 }}>
            Solo se guarda en este pedido: no se registra como entidad ni suma a tus procesos proyectados.
          </div>
        </div>
      )}
      {paraQue === 'ENTIDAD' && (
        <>
          <div className="form-group" style={{ marginBottom: 12 }}>
            <label>Entidad *</label>
            <select className="sel-propio" value={entidadId} onChange={(e) => setEntidadId(e.target.value)} required>
              <option value="">{entidades === null ? 'Cargando entidades...' : 'Elige una entidad'}</option>
              {entidadesVisibles.map((e) => (
                <option key={e.id} value={e.id}>{e.nombre}{e.tipo === 'PRIVADA' ? ' (privada)' : ''}</option>
              ))}
            </select>
            {casillaInactivas}
            {falloCarga && <div style={{ fontSize: '0.8rem', color: '#c53030', marginTop: 4 }}>No se pudieron cargar las entidades. Cierra la ventana y vuelve a intentar.</div>}
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div className="form-group" style={{ flex: '1 1 160px', marginBottom: 0 }}>
              <label>Mes *</label>
              <select className="sel-propio" value={mes} onChange={(e) => setMes(Number(e.target.value))}>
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
        </>
      )}
    </div>
  ) : undefined;

  return (
    <>
    <DocumentoModal
      titulo="Pedir documento"
      textoGuardar="Pedir documento"
      editando={null}
      anio={anio}
      mes={mes}
      enviada={false}
      destino={<>{bloqueTipo}{destino}</>}
      nombreSugerido={nombreSugerido}
      responsablesIniciales={renovar?.responsableId && renovar.responsableId !== miId ? [renovar.responsableId] : undefined}
      responsablesOpcionales={versionAdjunta !== null}
      bloqueado={falta}
      sinArea
      usuarios={sinMi}
      fechaMinima={paraQue === 'ENTIDAD' ? undefined : hoyIso}
      departamentos={departamentos}
      onCancel={onCancel}
      onGuardar={async (p) => {
        const datos = { ...p, departmentId: p.departmentId ?? undefined };
        if (paraQue !== 'ENTIDAD') {
          // Sin entidad registrada: el pedido nace enviado y quien debe entregarlo recibe el aviso al guardar.
          const nombreProceso = paraQue === 'PROCESO' ? proceso.trim() : '';
          const r = await createPedido({
            nombre: p.nombre,
            descripcion: p.descripcion || undefined,
            departmentId: datos.departmentId,
            fechaLimite: p.fechaLimite,
            responsableIds: p.responsableIds,
            entidadNombre: nombreProceso || undefined,
            ...(renovar ? { documentoId: renovar.id } : tipoId ? { tipoId } : {}),
            ...(versionAdjunta !== null ? { adjuntarVersionId: versionAdjunta } : {}),
          });
          onCreado({ tipo: nombreProceso ? 'PROCESO' : 'GENERAL', nombre: p.nombre, paraNombre: nombreProceso, entidadId: null, solicitudId: r.solicitudId, enviada: true, adjuntado: versionAdjunta !== null });
          return;
        }
        const id = Number(entidadId);
        const solicitud = existente ?? (await createSolicitud(id, { anio, mes, copiarMesAnterior: false }));
        await addDocumentoSolicitud(solicitud.id, {
          ...datos,
          ...(tipoId ? { tipoId } : {}),
          ...(versionAdjunta !== null ? { adjuntarVersionId: versionAdjunta } : {}),
        });
        onCreado({
          tipo: 'ENTIDAD',
          nombre: p.nombre,
          paraNombre: entidad?.nombre ?? '',
          entidadId: id,
          solicitudId: solicitud.id,
          periodo: tituloMes(anio, mes, existente?.periodoCiclo ?? null),
          enviada: (existente ? existente.estado : 'BORRADOR') === 'ENVIADA',
          adjuntado: versionAdjunta !== null,
        });
      }}
    />
    {creandoTipo && (
      <TipoDocumentoModal
        tipo={null}
        tipos={tipos}
        onClose={() => setCreandoTipo(false)}
        onGuardado={(nuevo) => { setCreandoTipo(false); setTipos((l) => [...l.filter((x) => x.id !== nuevo.id), nuevo]); setTipoId(nuevo.id); }}
        onUsarExistente={(t) => { setCreandoTipo(false); setTipoId(t.id); }}
      />
    )}
    </>
  );
}
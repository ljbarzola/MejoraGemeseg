import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, FileSpreadsheet, Trash2 } from 'lucide-react';
import { usePerm } from '../../../contexts/PermissionsContext';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import {
  editarPuntoCronograma,
  eliminarCronograma,
  getOpcionesSupervisor,
  getCronograma,
  getCronogramaExcelBlob,
  reemplazarDiasPunto,
} from '../../../services/supervision.service';
import { JORNADAS_SUPERVISION, type OpcionSupervisor, type Cronograma, type EstadoDiaSupervision, type ModoRelleno, type PuntoCronograma } from '../../../types/supervision';

const SEMANA = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
const diaSemana = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
const fechaCorta = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');

const ESTILO: Record<string, { fondo: string; color: string; texto: string; titulo: string }> = {
  CUMPLIDA: { fondo: '#c6f6d5', color: '#276749', texto: '✓', titulo: 'Visita hecha' },
  SIN_VISITA: { fondo: '#fed7d7', color: '#c53030', texto: 'x', titulo: 'Planeada, ya pasó sin visita' },
  PENDIENTE: { fondo: '#ebf8ff', color: '#2b6cb0', texto: 'x', titulo: 'Planeada' },
  EXTRA: { fondo: '#bee3f8', color: '#2c5282', texto: '+', titulo: 'Visita en un día no planeado' },
};

function diasSegunModo(modo: ModoRelleno, dias: string[]): string[] {
  if (modo === 'NINGUNO') return [];
  if (modo === 'LUN_VIE') return dias.filter((f) => diaSemana(f) >= 1 && diaSemana(f) <= 5);
  if (modo === 'FIN_SEMANA') return dias.filter((f) => diaSemana(f) === 0 || diaSemana(f) === 6);
  return dias;
}

export default function CronogramaEditor() {
  const navigate = useNavigate();
  const { id } = useParams();
  const cronogramaId = Number(id);
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('OPERACIONES');
  const errorRef = useRef<HTMLDivElement>(null);

  const [c, setC] = useState<Cronograma | null>(null);
  const [supervisores, setSupervisores] = useState<OpcionSupervisor[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [escribiendo, setEscribiendo] = useState<Record<number, string>>({});
  const [confirmandoBorrar, setConfirmandoBorrar] = useState(false);

  useEffect(() => {
    setCargando(true);
    Promise.all([getCronograma(cronogramaId), getOpcionesSupervisor()])
      .then(([cr, sup]) => { setC(cr); setSupervisores(sup); })
      .catch((err) => setError(err.response?.data?.message || 'No se pudo cargar el cronograma.'))
      .finally(() => setCargando(false));
  }, [cronogramaId]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  /** Aplica un cambio al servidor y deja en pantalla el cronograma que devuelve. */
  const aplicar = async (cambio: () => Promise<Cronograma>) => {
    setOcupado(true);
    setError('');
    try {
      setC(await cambio());
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo guardar el cambio.');
    } finally {
      setOcupado(false);
    }
  };

  const cambiarDia = (p: PuntoCronograma, fecha: string) => {
    if (!puedeEditar || ocupado) return;
    const set = new Set(p.planificados);
    if (set.has(fecha)) set.delete(fecha);
    else set.add(fecha);
    void aplicar(() => reemplazarDiasPunto(cronogramaId, p.id, [...set]));
  };

  /** El supervisor se elige entre las personas del padrón con cargo «Supervisor». «histórico» = lo que ya tenía un cronograma viejo. */
  const elegirSupervisor = (p: PuntoCronograma, valor: string) => {
    if (valor === 'otro') {
      setEscribiendo((e) => ({ ...e, [p.id]: p.supervisorUserId ? '' : p.supervisorNombre ?? '' }));
      return;
    }
    if (valor === 'historico') return;
    setEscribiendo((e) => { const n = { ...e }; delete n[p.id]; return n; });
    void aplicar(() => editarPuntoCronograma(cronogramaId, p.id, { supervisorGuardiaId: valor ? Number(valor) : null }));
  };

  const guardarNombre = (p: PuntoCronograma) => {
    const nombre = (escribiendo[p.id] ?? '').trim();
    if (!nombre || nombre === p.supervisorNombre) return;
    void aplicar(() => editarPuntoCronograma(cronogramaId, p.id, { supervisorUserId: null, supervisorNombre: nombre }));
  };

  const bajarExcel = async () => {
    if (!c) return;
    try {
      const blob = await getCronogramaExcelBlob(c.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Cronograma_supervision_${c.contratoNumero}_${c.fechaInicio}_${c.fechaFin}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('No se pudo generar el Excel del cronograma.');
    }
  };

  const borrar = async () => {
    setConfirmandoBorrar(false);
    try {
      await eliminarCronograma(cronogramaId);
      navigate('/operaciones/supervision?pestana=cronogramas');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo eliminar el cronograma.');
    }
  };

  if (cargando) return <div className="page-container"><div className="loading-state">Cargando cronograma...</div></div>;
  if (!c) return <div className="page-container">{error ? <div ref={errorRef} className="form-error">{error}</div> : <div className="empty-state">Cronograma no encontrado.</div>}</div>;

  const cumplimiento = c.resumen.cumplimiento;
  return (
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
        <button className="cacao-back-btn" onClick={() => navigate('/operaciones/supervision?pestana=cronogramas')} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver a Supervisión
        </button>
        <OperacionesPageHeader
          title={`Cronograma del ${fechaCorta(c.fechaInicio)} al ${fechaCorta(c.fechaFin)}`}
          description={`Contrato ${c.contratoNumero} · ${c.entidadNombre}. Qué días se planea visitar cada punto y qué se cumplió.`}
          actions={
            <>
              <button className="btn-secondary" onClick={bajarExcel}><FileSpreadsheet size={16} /> Excel para firmar</button>
              {puedeEditar && (
                <button className="btn-secondary" style={{ color: '#c53030' }} onClick={() => setConfirmandoBorrar(true)}><Trash2 size={16} /> Eliminar</button>
              )}
            </>
          }
        />
      </div>

      {error && <div ref={errorRef} className="form-error" style={{ marginBottom: 14 }}>{error}</div>}
      {c.conflictos.length > 0 && (
        <div style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: '0.84rem' }}>
          <AlertTriangle size={14} style={{ verticalAlign: -2 }} /> <strong>{c.conflictos.length} {c.conflictos.length === 1 ? 'día' : 'días'} con turno y visitas planeadas a la vez.</strong>{' '}
          Un supervisor también es guardia: si ese día tiene turno en Horarios, revisa si de verdad podrá visitar. No se bloquea nada.
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {c.conflictos.slice(0, 5).map((x) => <li key={`${x.supervisorNombre}-${x.fecha}`}>{x.supervisorNombre} · {fechaCorta(x.fecha)}: {x.detalle}</li>)}
            {c.conflictos.length > 5 && <li>y {c.conflictos.length - 5} más (marcados en naranja en la tabla)</li>}
          </ul>
        </div>
      )}
      {!c.administradorNombre && (
        <div style={{ background: '#fefcbf', border: '1px solid #f6e05e', color: '#975a16', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: '0.84rem' }}>
          Para la firma de «Aprobado por» falta el administrador del contrato: se completa con «Editar» en el detalle del contrato.
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14, fontSize: '0.85rem' }}>
        <span className="status-badge" style={{ background: '#ebf8ff', color: '#2b6cb0' }}>{c.resumen.planificadas} visitas planeadas</span>
        <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>{c.resumen.cumplidas} cumplidas</span>
        <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>{c.resumen.sinVisita} sin visita</span>
        <span className="status-badge" style={{ background: '#edf2f7', color: '#4a5568' }}>{c.resumen.pendientes} por hacer</span>
        <span className="status-badge" style={{ background: '#bee3f8', color: '#2c5282' }}>{cumplimiento === null ? 'Cumplimiento: aún sin días pasados' : `Cumplimiento: ${cumplimiento}%`}</span>
      </div>

      <div className="admin-section">
        <div className="tasks-table-wrapper">
          <table className="tasks-table" data-fijas="1">
            <thead>
              <tr>
                <th style={{ minWidth: 190 }}>Punto de servicio</th>
                <th style={{ minWidth: 190 }}>Supervisor asignado</th>
                <th style={{ minWidth: 150 }}>Jornada</th>
                {puedeEditar && <th style={{ minWidth: 120 }}>Rellenar</th>}
                {c.dias.map((f) => (
                  <th key={f} style={{ padding: '4px 2px', textAlign: 'center', minWidth: 28, color: diaSemana(f) === 0 || diaSemana(f) === 6 ? '#c53030' : undefined, outline: f === c.hoy ? '2px solid #2b6cb0' : undefined }}>
                    <div style={{ fontSize: '0.65rem' }}>{SEMANA[diaSemana(f)]}</div>
                    <div style={{ fontSize: '0.75rem' }}>{Number(f.slice(8, 10))}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {c.puntos.map((p) => {
                // Histórico: cronogramas viejos con un usuario o un nombre escrito que no es una ficha de supervisor.
                const historico = !p.supervisorGuardiaId && (!!p.supervisorUserId || !!p.supervisorNombre?.trim());
                const otro = p.id in escribiendo || (historico && !p.supervisorUserId);
                const fichaElegida = supervisores.find((s) => s.id === p.supervisorGuardiaId);
                return (
                  <tr key={p.id}>
                    <td style={{ fontWeight: 600 }}>{p.puestoNombre}</td>
                    <td>
                      {puedeEditar ? (
                        <>
                          <select
                            disabled={ocupado}
                            value={otro ? 'otro' : p.supervisorGuardiaId ? String(p.supervisorGuardiaId) : historico ? 'historico' : ''}
                            onChange={(e) => elegirSupervisor(p, e.target.value)}
                            style={{ width: '100%' }}
                          >
                            <option value="">— Sin asignar —</option>
                            {supervisores.map((s) => <option key={s.id} value={s.id}>{s.nombre}{s.provincia ? ` · ${s.provincia}` : ''}</option>)}
                            {historico && !otro && <option value="historico">{p.supervisorNombre} (histórico, sin ficha)</option>}
                            {historico && !p.supervisorUserId && <option value="otro">Otro (sin usuario, solo histórico)…</option>}
                          </select>
                          {fichaElegida && !fichaElegida.userId && (
                            <small style={{ display: 'block', color: '#9c4221', marginTop: 2 }}>Sin usuario enlazado: no podrá registrar visitas.</small>
                          )}
                          {otro && (
                            <input
                              type="text"
                              placeholder="Nombre del supervisor"
                              maxLength={120}
                              value={escribiendo[p.id] ?? p.supervisorNombre ?? ''}
                              onChange={(e) => setEscribiendo((s) => ({ ...s, [p.id]: e.target.value }))}
                              onBlur={() => guardarNombre(p)}
                              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); guardarNombre(p); } }}
                              style={{ width: '100%', marginTop: 4 }}
                            />
                          )}
                        </>
                      ) : (
                        p.supervisorNombre ?? '—'
                      )}
                    </td>
                    <td>
                      {puedeEditar ? (
                        <select disabled={ocupado} value={p.jornada} onChange={(e) => void aplicar(() => editarPuntoCronograma(cronogramaId, p.id, { jornada: e.target.value }))} style={{ width: '100%' }}>
                          {JORNADAS_SUPERVISION.map((j) => <option key={j} value={j}>{j}</option>)}
                        </select>
                      ) : p.jornada}
                    </td>
                    {puedeEditar && (
                      <td>
                        <select
                          disabled={ocupado}
                          value=""
                          aria-label={`Rellenar los días de ${p.puestoNombre}`}
                          onChange={(e) => { const modo = e.target.value as ModoRelleno; if (modo) void aplicar(() => reemplazarDiasPunto(cronogramaId, p.id, diasSegunModo(modo, c.dias))); }}
                        >
                          <option value="">Rellenar…</option>
                          <option value="TODOS">Todos los días</option>
                          <option value="LUN_VIE">Lunes a viernes</option>
                          <option value="FIN_SEMANA">Fines de semana</option>
                          <option value="NINGUNO">Ninguno</option>
                        </select>
                      </td>
                    )}
                    {c.dias.map((f) => {
                      const estado: EstadoDiaSupervision = p.estados[f];
                      const e = estado ? ESTILO[estado] : null;
                      const choque = p.conflictos[f];
                      return (
                        <td key={f} style={{ padding: 2, textAlign: 'center' }}>
                          <button
                            type="button"
                            disabled={!puedeEditar || ocupado}
                            onClick={() => cambiarDia(p, f)}
                            title={(e ? `${fechaCorta(f)}: ${e.titulo}` : `${fechaCorta(f)}: sin visita planeada`) + (choque ? ` — Ojo: el supervisor tiene ${choque} ese día` : '')}
                            aria-label={`${p.puestoNombre}, ${fechaCorta(f)}: ${e ? e.titulo : 'sin visita planeada'}`}
                            style={{
                              width: 26, height: 26, borderRadius: 4, border: '1px solid #e2e8f0', cursor: puedeEditar ? 'pointer' : 'default',
                              background: e?.fondo ?? '#fff', color: e?.color ?? '#cbd5e0', fontWeight: 700, fontSize: '0.8rem', padding: 0,
                              ...(choque ? { border: '2px solid #ed8936', boxShadow: '0 0 0 1px #fffaf0' } : {}),
                            }}
                          >
                            {e?.texto ?? ''}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p style={{ fontSize: '0.8rem', color: '#718096', margin: '10px 0 0' }}>
          ✓ visita hecha · x planeada (en rojo si ya pasó sin visita) · + visita en un día no planeado · borde naranja: ese día el supervisor también tiene un turno en Horarios. {puedeEditar ? 'Toca un día para planear o quitar la visita.' : ''}
        </p>
      </div>

      {confirmandoBorrar && (
        <ConfirmDialog
          title="Eliminar cronograma"
          message="¿Eliminar este cronograma? Se pierde el plan (puntos, supervisores y días). Las visitas ya registradas se conservan."
          confirmLabel="Eliminar"
          danger
          onConfirm={borrar}
          onCancel={() => setConfirmandoBorrar(false)}
        />
      )}
    </div>
  );
}

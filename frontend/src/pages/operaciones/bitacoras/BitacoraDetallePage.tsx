import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import HoraInput, { HORA_VALIDA } from '../../../components/operaciones/HoraInput';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Bot, CheckCircle2, ChevronDown, ChevronUp, Pencil, Plus, RefreshCw, Save, Trash2, X } from 'lucide-react';
import {
  actualizarHallazgoBitacora,
  eliminarBitacora,
  clasificarDotacionBitacora,
  getArchivoBitacora,
  getBitacora,
  guardarLecturaBitacora,
  quitarDeLaDotacionDelPuesto,
  releerBitacora,
} from '../../../services/bitacoras.service';
import type {
  AmbitoDotacion,
  BitacoraDetalle,
  CategoriaNovedad,
  EstadoHallazgo,
  HallazgoBitacora,
} from '../../../types/bitacoras';
import { MOTIVO_AUSENCIA_LABEL } from '../../../types/bitacoras';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import DateInput from '../../../components/common/DateInput';
import FilePreview from '../../../components/common/FilePreview';
import PromptDialog from '../../../components/common/PromptDialog';
import { usePerm } from '../../../contexts/PermissionsContext';
import { formatFechaHoraSync } from '../../../utils/formatFechaHora';
import {
  RESULTADO_AYUDA,
  RESULTADO_COLOR,
  RESULTADO_LABEL,
  resultadoVisible,
  SEVERIDAD_COLOR,
  SEVERIDAD_LABEL,
  TIPO_HALLAZGO_LABEL,
  fechaConDia,
  fechaCorta,
  periodoBitacora,
  textoOrigen,
} from '../../../utils/bitacoras';
import { mensajeError } from '../../../utils/entregasCp';
import BitacoraAppLinea from '../../../components/operaciones/guardia/BitacoraAppLinea';
import '../../../styles/operaciones-bitacoras.css';

interface FilaRegistro {
  fecha: string;
  guardia: string;
  horaEntrada: string;
  horaSalida: string;
  legible: boolean;
  /** Con quién se emparejó la última vez que se guardó (solo lectura). */
  tomadoComo: string | null;
  coincidencia: number | null;
  guardado: boolean;
}

interface FilaNovedad {
  fecha: string;
  hora: string;
  categoria: CategoriaNovedad;
  texto: string;
}

interface FilaDotacion {
  /** Id de la fila guardada (para decir de quién es un artículo nuevo); sin id = fila que aún no se guarda. */
  id?: number;
  /** NUEVO = el puesto aún no lo tiene registrado como de Gemeseg ni del cliente o la entidad. */
  estado?: 'CONOCIDO' | 'NUEVO';
  ambito: AmbitoDotacion;
  articulo: string;
  cantidad: string;
  detalle: string;
}

const AMBITOS_DOTACION: { codigo: AmbitoDotacion; titulo: string; ayuda: string }[] = [
  { codigo: 'GEMESEG', titulo: 'Lo que entrega Gemeseg', ayuda: 'Armas, chalecos, radios, uniformes y lo que pone la empresa de seguridad.' },
  { codigo: 'CLIENTE', titulo: 'Lo que es del cliente o de la entidad', ayuda: 'Tachos de basura, tablero, llaves… Gemeseg no los entrega.' },
  { codigo: 'SIN_DATO', titulo: 'Sin definir', ayuda: 'El agente dudó de quién es. Elige de quién es y la app lo recuerda para las próximas hojas.' },
];

/** Botones de acción dentro de una fila: más chicos que los de la cabecera para que no rompan la línea. */
const BOTON_CHICO: React.CSSProperties = { padding: '5px 12px', fontSize: '0.8rem', whiteSpace: 'nowrap', height: 'auto', minHeight: 0 };

const inputCelda: React.CSSProperties = {
  padding: '6px 8px',
  border: '2px solid var(--borde-input)',
  borderRadius: 8,
  width: '100%',
  fontSize: '0.85rem',
  fontFamily: 'inherit',
};

const ESTADO_HALLAZGO_LABEL: Record<EstadoHallazgo, string> = {
  ABIERTO: 'Abierto',
  RESUELTO: 'Resuelto',
  DESCARTADO: 'Descartado',
};

export default function BitacoraDetallePage() {
  const fechasMalas = useFechasInvalidas();
  const { id } = useParams();
  const bitacoraId = Number(id);
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('OPERACIONES');

  const [det, setDet] = useState<BitacoraDetalle | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState<'guardar' | 'releer' | null>(null);

  const [puestoLeido, setPuestoLeido] = useState('');
  const [fechasExtra, setFechasExtra] = useState<string[]>([]);
  const [registros, setRegistros] = useState<FilaRegistro[]>([]);
  const [novedades, setNovedades] = useState<FilaNovedad[]>([]);
  const [guardiaSaliente, setGuardiaSaliente] = useState('');
  const [guardiaEntrante, setGuardiaEntrante] = useState('');
  const [dotacion, setDotacion] = useState<FilaDotacion[]>([]);
  const [sucio, setSucio] = useState(false);
  const [fechaNueva, setFechaNueva] = useState('');
  const [editandoDia, setEditandoDia] = useState<string | null>(null);
  const [diaCorregido, setDiaCorregido] = useState('');
  const [agregandoDia, setAgregandoDia] = useState(false);

  const [accionHallazgo, setAccionHallazgo] = useState<{ h: HallazgoBitacora; estado: 'RESUELTO' | 'DESCARTADO' } | null>(null);
  const [confirmando, setConfirmando] = useState<'releer' | 'borrar' | null>(null);
  // En las bitácoras armadas por la app el formulario «Lo que dice la hoja» va plegado.
  const [corrigiendo, setCorrigiendo] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const avisoRef = useRef<HTMLDivElement>(null);

  const aplicar = useCallback((d: BitacoraDetalle) => {
    setDet(d);
    setPuestoLeido(d.puestoLeido ?? '');
    setFechasExtra(d.fechas);
    setRegistros(
      d.registros.map((r) => ({
        fecha: r.fecha.slice(0, 10),
        guardia: r.guardiaLeido,
        horaEntrada: r.horaEntrada ?? '',
        horaSalida: r.horaSalida ?? '',
        legible: r.legible,
        tomadoComo: r.guardiaNombre,
        coincidencia: r.coincidencia,
        guardado: true,
      })),
    );
    setNovedades(
      d.novedades.map((n) => ({
        fecha: n.fecha.slice(0, 10),
        hora: n.hora ?? '',
        categoria: n.categoria,
        texto: n.texto,
      })),
    );
    setGuardiaSaliente(d.guardiaSaliente ?? '');
    setGuardiaEntrante(d.guardiaEntrante ?? '');
    setDotacion(
      (d.dotacion ?? []).map((x) => ({
        id: x.id,
        estado: x.estado,
        ambito: x.ambito,
        articulo: x.articulo,
        cantidad: x.cantidad === null || x.cantidad === undefined ? '' : String(x.cantidad),
        detalle: x.detalle ?? '',
      })),
    );
    setSucio(false);
  }, []);

  useEffect(() => {
    if (!Number.isInteger(bitacoraId)) return;
    getBitacora(bitacoraId)
      .then(aplicar)
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar la bitácora.')));
  }, [bitacoraId, aplicar]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  useEffect(() => {
    if (aviso) avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [aviso]);

  const fechaPorDefecto = det?.fechas[0] ?? new Date().toISOString().slice(0, 10);
  const fechasActuales = useMemo(
    () => [...new Set([...fechasExtra, ...registros.map((r) => r.fecha), ...novedades.map((n) => n.fecha)].filter(Boolean))].sort(),
    [fechasExtra, registros, novedades],
  );

  const marcar = () => { setSucio(true); setAviso(''); };
  const muestraDotacion = det?.entidadTipo === 'PUBLICA' || (det?.dotacion?.length ?? 0) > 0;
  const cambiarDotacion = (i: number, cambio: Partial<FilaDotacion>) => {
    setDotacion((ds) => ds.map((x, j) => (j === i ? { ...x, ...cambio } : x)));
    marcar();
  };

  const guardar = async () => {
    if (!det) return;
    const sinFecha = registros.find((r) => r.guardia.trim() && !r.fecha) ?? novedades.find((n) => n.texto.trim() && !n.fecha);
    if (sinFecha) {
      setError('Hay una línea sin fecha. Elige el día de cada línea antes de guardar.');
      return;
    }
    const horaMala = registros.some((r) => (r.horaEntrada && !HORA_VALIDA.test(r.horaEntrada)) || (r.horaSalida && !HORA_VALIDA.test(r.horaSalida))) || novedades.some((n) => n.hora && !HORA_VALIDA.test(n.hora));
    if (horaMala) {
      setError('Hay una hora incompleta. Escríbela en formato de 24 horas, por ejemplo 07:00 o 19:30, o déjala vacía.');
      return;
    }
    setOcupado('guardar');
    setError('');
    try {
      const d = await guardarLecturaBitacora(det.id, {
        puestoLeido: puestoLeido.trim() || null,
        fechas: fechasActuales,
        registros: registros
          .filter((r) => r.guardia.trim())
          .map((r) => ({ fecha: r.fecha, guardia: r.guardia, horaEntrada: r.horaEntrada || null, horaSalida: r.horaSalida || null, legible: r.legible })),
        novedades: novedades
          .filter((n) => n.texto.trim())
          .map((n) => ({ fecha: n.fecha || null, hora: n.hora || null, texto: n.texto, categoria: n.categoria })),
        guardiaSaliente: guardiaSaliente.trim() || null,
        guardiaEntrante: guardiaEntrante.trim() || null,
        // Solo en contratos públicos (o si ya había dotación guardada): en los privados no se toca.
        ...(muestraDotacion
          ? {
              dotacion: dotacion
                .filter((x) => x.articulo.trim())
                .map((x) => ({
                  ambito: x.ambito,
                  articulo: x.articulo.trim(),
                  cantidad: /^\d{1,4}$/.test(x.cantidad.trim()) ? parseInt(x.cantidad.trim(), 10) : null,
                  detalle: x.detalle.trim() || null,
                })),
            }
          : {}),
      });
      aplicar(d);
      setAviso('Guardado. La comparación con el horario se hizo de nuevo.');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar la lectura.'));
    } finally {
      setOcupado(null);
    }
  };

  // Cambia un día de toda la hoja (chip, líneas de guardia y novedades) de una vez: sirve cuando
  // el agente leyó mal el día, el mes o el año y habría que corregir línea por línea.
  const cambiarDia = (desde: string, hasta: string) => {
    if (!hasta || hasta === desde) { setEditandoDia(null); return; }
    setFechasExtra((fs) => [...new Set(fs.map((f) => (f === desde ? hasta : f)))]);
    setRegistros((rs) => rs.map((r) => (r.fecha === desde ? { ...r, fecha: hasta } : r)));
    setNovedades((ns) => ns.map((n) => (n.fecha === desde ? { ...n, fecha: hasta } : n)));
    setEditandoDia(null);
    marcar();
  };

  // Una persona dice de quién es un artículo «Nuevo» (de Gemeseg o del cliente o la entidad): queda registrado en la
  // dotación del puesto y desde entonces las hojas de ese puesto ya lo conocen.
  const clasificar = async (fila: FilaDotacion, ambito: 'GEMESEG' | 'CLIENTE') => {
    if (!det || fila.id === undefined) return;
    setOcupado('guardar');
    setError('');
    try {
      aplicar(await clasificarDotacionBitacora(det.id, fila.id, ambito));
      setAviso(`«${fila.articulo}» quedó registrado como ${ambito === 'GEMESEG' ? 'de Gemeseg' : 'del cliente o la entidad'} en la dotación del puesto.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo registrar el artículo en la dotación del puesto.'));
    } finally {
      setOcupado(null);
    }
  };

  const quitarDelPuesto = async (filaId: number, articulo: string) => {
    if (!det) return;
    setOcupado('guardar');
    setError('');
    try {
      aplicar(await quitarDeLaDotacionDelPuesto(det.id, filaId));
      setAviso(`«${articulo}» ya no está en la dotación registrada del puesto.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo quitar el artículo de la dotación del puesto.'));
    } finally {
      setOcupado(null);
    }
  };

  const releer = async (nota?: string) => {
    if (!det) return;
    setConfirmando(null);
    setOcupado('releer');
    setError('');
    try {
      aplicar(await releerBitacora(det.id, nota));
      setAviso('El agente volvió a leer la foto.');
    } catch (err) {
      setError(mensajeError(err, 'No se pudo volver a leer la bitácora.'));
    } finally {
      setOcupado(null);
    }
  };

  const borrar = async () => {
    if (!det) return;
    setConfirmando(null);
    try {
      await eliminarBitacora(det.id);
      navigate('/operaciones/bitacoras?vista=lista', { replace: true });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo eliminar la bitácora.'));
    }
  };

  const decidirHallazgo = async (nota: string) => {
    if (!accionHallazgo) return;
    const { h, estado } = accionHallazgo;
    setAccionHallazgo(null);
    try {
      aplicar(await actualizarHallazgoBitacora(h.id, estado, nota));
    } catch (err) {
      setError(mensajeError(err, 'No se pudo actualizar el hallazgo.'));
    }
  };

  const reabrirHallazgo = async (h: HallazgoBitacora) => {
    try {
      aplicar(await actualizarHallazgoBitacora(h.id, 'ABIERTO'));
    } catch (err) {
      setError(mensajeError(err, 'No se pudo reabrir el hallazgo.'));
    }
  };

  if (!det) {
    return (
      <div className="page-container">
        {error ? <div className="form-error">{error}</div> : <div className="loading-state">Cargando bitácora…</div>}
        <button className="cacao-back-btn" onClick={() => navigate('/operaciones/bitacoras?vista=lista')}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
      </div>
    );
  }

  const abiertos = det.hallazgos.filter((h) => h.estado === 'ABIERTO');
  // El estado sigue la gravedad de lo que queda abierto: un solo hallazgo leve ya no deja la hoja en rojo.
  const resultadoMostrado = resultadoVisible(det.resultado, abiertos.length, abiertos.filter((h) => h.severidad === 'ALTA').length);
  const color = RESULTADO_COLOR[resultadoMostrado];
  // La armó sola la app del guardia: sin foto ni lectura del agente.
  const deApp = det.origenLectura === 'APP';
  const tieneArchivo = !!det.archivoKey && !deApp;
  const bloquear = !puedeEscribir || ocupado !== null;

  // ---------------------------------------------------------------- faltas registradas con «No llegó»
  const bloqueAusencias = det.ausencias && det.ausencias.length > 0 && (
    <div className="admin-section bt-seccion" style={{ background: '#f0fff4', border: '1px solid #c6f6d5' }}>
      <h3 className="bt-seccion-titulo" style={{ color: '#276749' }}>Faltas ya registradas en estos días</h3>
      <p className="bt-seccion-ayuda">
        Se registraron con «No llegó» antes de esta hoja. La revisión las toma en cuenta: quien cubrió ocupa el turno de quien faltó.
      </p>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: '0.86rem' }}>
        {det.ausencias.map((a) => (
          <li key={a.id}>
            <strong>{a.guardiaNombre}</strong> no llegó el {fechaCorta(a.fecha)} ({MOTIVO_AUSENCIA_LABEL[a.motivo].toLowerCase()}{a.hora ? `, ${a.hora}` : ''}).{' '}
            {a.estado === 'CUBIERTA' ? `Lo cubrió ${a.reemplazoNombre}.` : 'Nadie lo cubrió.'}{' '}
            <span style={{ color: '#718096' }}>Registró {a.registradaPorNombre}.</span>
          </li>
        ))}
      </ul>
    </div>
  );

  // ---------------------------------------------------------------- hallazgos
  const bloqueHallazgos = (
    <div className="admin-section bt-seccion">
      <h3 className="bt-seccion-titulo">Qué encontró la revisión</h3>
      <p className="bt-seccion-ayuda">
        Compara lo que dice la hoja con el horario del puesto. Resuelve o descarta cada hallazgo con una nota: queda en el historial.
      </p>
      {det.hallazgos.length === 0 ? (
        <p style={{ margin: 0, color: '#276749', fontWeight: 600, fontSize: '0.88rem' }}>
          {det.resultado === 'CONFORME' ? 'Todo cuadra: quienes aparecen son quienes debían estar, en su horario.' : 'No hay hallazgos.'}
        </p>
      ) : (
        <div className="bt-hallazgos-lista">
          {det.hallazgos.map((h) => (
            <div key={h.id} className={`bt-hallazgo${h.estado === 'ABIERTO' ? '' : ' bt-hallazgo--cerrado'}`} style={{ borderLeftColor: SEVERIDAD_COLOR[h.severidad].fg }}>
              <div className="bt-hallazgo-cab">
                <span className="status-badge" style={{ background: SEVERIDAD_COLOR[h.severidad].bg, color: SEVERIDAD_COLOR[h.severidad].fg }}>{SEVERIDAD_LABEL[h.severidad]}</span>
                <strong>{TIPO_HALLAZGO_LABEL[h.tipo] ?? h.tipo}</strong>
                {h.estado !== 'ABIERTO' && <span className="status-badge" style={{ background: '#e2e8f0', color: '#4a5568' }}>{ESTADO_HALLAZGO_LABEL[h.estado]}</span>}
              </div>
              <div className="bt-hallazgo-msg">{h.mensaje}</div>
              {h.estado === 'ABIERTO' && h.tipo === 'GUARDIA_AUSENTE' && det.sugerenciasReemplazo?.[h.id] && (
                <div style={{ fontSize: '0.8rem', color: '#2d3748' }}>
                  {det.sugerenciasReemplazo[h.id].length === 0 ? (
                    <span style={{ color: '#718096' }}>Ningún guardia del contrato tenía descanso o estaba sin turno ese día.</span>
                  ) : (
                    <>
                      <strong>Quién podría cubrir ese día:</strong>
                      <ul style={{ margin: '2px 0 0', paddingLeft: 18 }}>
                        {det.sugerenciasReemplazo[h.id].map((s) => (
                          <li key={s.cedula}>
                            {s.nombre} · {s.mismoPuesto ? 'de este puesto' : `de ${s.puestoNombre}`} · {s.motivo}.
                            {s.aviso && <span style={{ color: '#975a16' }}> Ojo: {s.aviso}.</span>}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}
              {h.estado !== 'ABIERTO' && h.nota && (
                <div className="bt-hallazgo-nota">
                  «{h.nota}» — {h.resueltoPorNombre ?? 'alguien'}{h.resueltoAt ? `, ${formatFechaHoraSync(h.resueltoAt)}` : ''}
                </div>
              )}
              {puedeEscribir && (
                <div className="bt-hallazgo-acciones">
                  {h.estado === 'ABIERTO' ? (
                    <>
                      <button className="btn-secondary" onClick={() => setAccionHallazgo({ h, estado: 'RESUELTO' })}>Resolver</button>
                      <button className="btn-secondary" onClick={() => setAccionHallazgo({ h, estado: 'DESCARTADO' })}>Descartar</button>
                    </>
                  ) : (
                    <button className="btn-secondary" onClick={() => void reabrirHallazgo(h)}>Reabrir</button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );

  // ---------------------------------------------------------------- lo que registraron los guardias (app)
  const bloqueLinea = deApp && det.fechaDesde && (
    <div className="admin-section bt-seccion" data-testid="bitacora-app-linea">
      <h3 className="bt-seccion-titulo">Lo que registraron los guardias</h3>
      <BitacoraAppLinea puestoId={det.puestoId} fecha={det.fechaDesde.slice(0, 10)} />
    </div>
  );

  // ---------------------------------------------------------------- lo que dice la hoja
  const bloqueHoja = (
          <div className="admin-section">
            <h3 style={{ margin: '0 0 4px', fontSize: '1rem', color: 'var(--azul-oscuro)' }}>Lo que dice la hoja</h3>
            <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: '#718096' }}>
              {tieneArchivo
                ? 'Compáralo con la foto. Si el agente leyó mal algo, corrígelo y guarda: la comparación con el horario se hace de nuevo.'
                : 'Escribe lo que dice la hoja y guarda: se compara con el horario.'}
            </p>

            <div className="form-group">
              <label>Puesto que dice la hoja (opcional)</label>
              <input type="text" value={puestoLeido} disabled={bloquear} onChange={(e) => { setPuestoLeido(e.target.value); marcar(); }} placeholder="Como está escrito en el encabezado" />
            </div>

            <div className="form-group">
              <label>Días que cubre la hoja</label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {fechasActuales.length === 0 && <span style={{ color: '#718096', fontSize: '0.85rem' }}>Todavía no hay días.</span>}
                {fechasActuales.map((f) => {
                  const enUso = registros.some((r) => r.fecha === f) || novedades.some((n) => n.fecha === f);
                  return (
                    <span key={f} className="status-badge" style={{ background: '#e2e8f0', color: '#2d3748', textTransform: 'none', letterSpacing: 0 }}>
                      {fechaCorta(f)}
                      {puedeEscribir && (
                        <button type="button" aria-label={`Corregir el día ${fechaCorta(f)}`} title="Corregir este día (cambia también sus guardias y novedades)" disabled={bloquear} onClick={() => { setAgregandoDia(false); setEditandoDia(f); setDiaCorregido(f); }} style={{ border: 'none', background: 'none', cursor: 'pointer', marginLeft: 4, padding: 0 }}><Pencil size={12} /></button>
                      )}
                      {puedeEscribir && !enUso && (
                        <button type="button" aria-label={`Quitar ${fechaCorta(f)}`} onClick={() => { setFechasExtra((fs) => fs.filter((x) => x !== f)); marcar(); }} style={{ border: 'none', background: 'none', cursor: 'pointer', marginLeft: 4, padding: 0 }}><X size={12} /></button>
                      )}
                    </span>
                  );
                })}
                {puedeEscribir && (
                  <button type="button" className="status-badge" disabled={bloquear} onClick={() => { setEditandoDia(null); setAgregandoDia(true); setFechaNueva(''); }} title="Agregar un día a la hoja" style={{ background: 'white', color: 'var(--azul-oscuro)', border: '1px dashed #a0aec0', cursor: 'pointer', textTransform: 'none', letterSpacing: 0 }}>
                    <Plus size={12} style={{ verticalAlign: '-2px' }} /> Día
                  </button>
                )}
              </div>
              {puedeEscribir && (editandoDia || agregandoDia) && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.85rem' }}>{editandoDia ? `Corregir el ${fechaCorta(editandoDia)} por:` : 'Día a agregar:'}</span>
                  <div className="filtro-fecha-dateinput" style={{ width: 170 }}>
                    {editandoDia
                      ? <DateInput className="filtro-fecha-dia" value={diaCorregido} onChange={setDiaCorregido} placeholder="Día correcto" />
                      : <DateInput className="filtro-fecha-dia" value={fechaNueva} onChange={setFechaNueva} placeholder="Elige el día" />}
                  </div>
                  {editandoDia ? (
                    <button type="button" className="btn-secondary" disabled={!diaCorregido} onClick={() => cambiarDia(editandoDia, diaCorregido)}>Cambiar</button>
                  ) : (
                    <button type="button" className="btn-secondary" disabled={!fechaNueva || bloquear} onClick={() => { setFechasExtra((fs) => [...new Set([...fs, fechaNueva])]); setFechaNueva(''); setAgregandoDia(false); marcar(); }}>Agregar</button>
                  )}
                  <button type="button" className="btn-secondary" onClick={() => { setEditandoDia(null); setAgregandoDia(false); }}>Cancelar</button>
                </div>
              )}
            </div>

            <h4 style={{ margin: '14px 0 6px', fontSize: '0.92rem' }}>Cambio de turno</h4>
            <div className="bitacora-fila bitacora-fila--turno">
              <div className="form-group" style={{ margin: 0 }}>
                <label>Guardia saliente</label>
                <input type="text" value={guardiaSaliente} disabled={bloquear} onChange={(e) => { setGuardiaSaliente(e.target.value); marcar(); }} placeholder="Como está escrito" />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Guardia entrante</label>
                <input type="text" value={guardiaEntrante} disabled={bloquear} onChange={(e) => { setGuardiaEntrante(e.target.value); marcar(); }} placeholder="Como está escrito" />
              </div>
            </div>

            {muestraDotacion && (
              <>
                <h4 style={{ margin: '18px 0 2px', fontSize: '0.92rem' }}>Dotación del puesto</h4>
                <p style={{ margin: '0 0 8px', fontSize: '0.8rem', color: '#718096' }}>
                  Lo que la hoja dice que hay en el puesto. En contratos públicos la Contraloría lo audita. Aparece separado: lo de Gemeseg y lo del cliente.
                </p>
                <div style={{ border: '1px dashed #a0aec0', borderRadius: 10, padding: '10px 12px', marginBottom: 10, fontSize: '0.84rem', color: '#2d3748' }}>
                  <strong>Dotación registrada del puesto:</strong>{' '}
                  {det.dotacionInventario && (det.dotacionInventario.armas > 0 || det.dotacionInventario.chalecos > 0 || det.dotacionInventario.equipo.length > 0)
                    ? <>lo que Gemeseg manda sale de Inventario ({det.dotacionInventario.armas} {det.dotacionInventario.armas === 1 ? 'arma' : 'armas'}, {det.dotacionInventario.chalecos} {det.dotacionInventario.chalecos === 1 ? 'chaleco' : 'chalecos'}{det.dotacionInventario.equipo.length > 0 ? `, ${det.dotacionInventario.equipo.length} ${det.dotacionInventario.equipo.length === 1 ? 'artículo más' : 'artículos más'}` : ''}) y lo demás, de lo que ya se clasificó aquí.</>
                    : <>este puesto no tiene equipo asignado en Inventario; se registra lo que se vaya clasificando aquí.</>}
                  {' '}Si la hoja trae algo que el puesto no tiene registrado, sale marcado <strong>Nuevo</strong>: indica si es de Gemeseg o del cliente o la entidad.
                  {(det.dotacionPuesto?.length ?? 0) > 0 && (
                    <details style={{ marginTop: 8 }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Ver lo ya clasificado en este puesto ({det.dotacionPuesto!.length})</summary>
                      <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {det.dotacionPuesto!.map((x) => (
                          <div key={x.id} style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                            <span>{x.articulo}{x.cantidad !== null ? ` · ${x.cantidad}` : ''} <span style={{ color: '#718096' }}>— {x.ambito === 'CLIENTE' ? 'del cliente o la entidad' : 'de Gemeseg'}</span></span>
                            {puedeEscribir && (
                              <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} aria-label={`Quitar ${x.articulo} de la dotación del puesto`} title="Quitar de la dotación del puesto" disabled={bloquear} onClick={() => void quitarDelPuesto(x.id, x.articulo)}><Trash2 size={14} /></button>
                            )}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
                {deApp && dotacion.length === 0 ? (
                  <div className="bt-dot-sin">
                    <span>Sin dotación anotada.</span>
                    {puedeEscribir && AMBITOS_DOTACION.filter((g) => g.codigo !== 'SIN_DATO').map((g) => (
                      <button key={g.codigo} type="button" className="btn-secondary" disabled={bloquear} onClick={() => { setDotacion((ds) => [...ds, { ambito: g.codigo, articulo: '', cantidad: '', detalle: '' }]); marcar(); }}>
                        <Plus size={13} /> Agregar {g.codigo === 'CLIENTE' ? 'del cliente o la entidad' : 'de Gemeseg'}
                      </button>
                    ))}
                  </div>
                ) : AMBITOS_DOTACION.map((g) => {
                  const filas = dotacion.map((x, i) => ({ x, i })).filter(({ x }) => x.ambito === g.codigo);
                  if (g.codigo === 'SIN_DATO' && filas.length === 0) return null;
                  if (filas.length === 0) {
                    return (
                      <div key={g.codigo} className={`bt-dot-vacia${g.codigo === 'CLIENTE' ? ' bt-dot-vacia--cliente' : ''}`}>
                        <strong>{g.titulo}</strong>
                        <span>Ninguno anotado</span>
                        {puedeEscribir && (
                          <button type="button" className="btn-secondary" disabled={bloquear} onClick={() => { setDotacion((ds) => [...ds, { ambito: g.codigo, articulo: '', cantidad: '', detalle: '' }]); marcar(); }}>
                            <Plus size={13} /> Agregar
                          </button>
                        )}
                      </div>
                    );
                  }
                  return (
                    <div key={g.codigo} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px', marginBottom: 10, background: g.codigo === 'CLIENTE' ? '#fffaf0' : '#f7fafc' }}>
                      <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--azul-oscuro)' }}>{g.titulo}</div>
                      <div style={{ fontSize: '0.76rem', color: '#718096', marginBottom: 6 }}>{g.ayuda}</div>
                      {filas.length > 0 && (
                        <div className="bitacora-fila bitacora-fila--dotacion bitacora-fila--cabecera" aria-hidden="true">
                          <span>Artículo</span><span>Cantidad</span><span>Detalle</span><span>De quién es</span><span />
                        </div>
                      )}
                      {filas.map(({ x, i }) => (
                        <div key={i} style={{ marginBottom: 6, padding: 6, border: '1px solid transparent', borderRadius: 8, ...(x.estado === 'NUEVO' ? { background: '#fffbeb', borderColor: '#f6e05e' } : {}) }}>
                        <div className="bitacora-fila bitacora-fila--dotacion">
                          <input style={inputCelda} aria-label="Artículo" value={x.articulo} disabled={bloquear} onChange={(e) => cambiarDotacion(i, { articulo: e.target.value })} />
                          <input style={inputCelda} inputMode="numeric" aria-label="Cantidad" value={x.cantidad} disabled={bloquear} onChange={(e) => cambiarDotacion(i, { cantidad: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                          <input style={inputCelda} aria-label="Detalle (modelo, serie, placa, estado)" value={x.detalle} disabled={bloquear} onChange={(e) => cambiarDotacion(i, { detalle: e.target.value })} />
                          <select style={inputCelda} aria-label="De quién es" value={x.ambito} disabled={bloquear} onChange={(e) => cambiarDotacion(i, { ambito: e.target.value as AmbitoDotacion })}>
                            <option value="GEMESEG">Gemeseg</option>
                            <option value="CLIENTE">Cliente o entidad</option>
                            <option value="SIN_DATO">Sin definir</option>
                          </select>
                          {puedeEscribir ? (
                            <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} aria-label="Quitar el artículo" title="Quitar el artículo" disabled={bloquear} onClick={() => { setDotacion((ds) => ds.filter((_, j) => j !== i)); marcar(); }}><Trash2 size={15} /></button>
                          ) : <span />}
                        </div>
                        {x.estado === 'NUEVO' && (
                          <div style={{ marginTop: 6, fontSize: '0.8rem', color: '#744210' }}>
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                              <span className="status-badge" style={{ background: '#faf089', color: '#744210', textTransform: 'none', letterSpacing: 0 }}>Nuevo</span>
                              <span>El puesto no lo tiene registrado.{puedeEscribir ? ' ¿De quién es?' : ''}</span>
                            </div>
                            {puedeEscribir && x.id !== undefined && (
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                                <button type="button" className="btn-secondary" style={BOTON_CHICO} disabled={bloquear || sucio} title={sucio ? 'Guarda primero los cambios de la hoja' : undefined} onClick={() => void clasificar(x, 'GEMESEG')}>Es de Gemeseg</button>
                                <button type="button" className="btn-secondary" style={BOTON_CHICO} disabled={bloquear || sucio} title={sucio ? 'Guarda primero los cambios de la hoja' : undefined} onClick={() => void clasificar(x, 'CLIENTE')}>Es del cliente o la entidad</button>
                              </div>
                            )}
                          </div>
                        )}
                        </div>
                      ))}
                      {puedeEscribir && g.codigo !== 'SIN_DATO' && (
                        <button type="button" className="btn-secondary" disabled={bloquear} onClick={() => { setDotacion((ds) => [...ds, { ambito: g.codigo, articulo: '', cantidad: '', detalle: '' }]); marcar(); }}>
                          <Plus size={14} /> Agregar {g.codigo === 'CLIENTE' ? 'del cliente o la entidad' : 'de Gemeseg'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </>
            )}

            <h4 style={{ margin: '14px 0 6px', fontSize: '0.92rem' }}>Guardias</h4>
            {registros.length === 0 && (
              <p style={{ margin: '0 0 6px', color: '#718096', fontSize: '0.85rem' }}>No hay guardias leídos todavía.</p>
            )}
            {registros.length > 0 && (
              <div className="bitacora-fila bitacora-fila--guardia bitacora-fila--cabecera" aria-hidden="true">
                <span>Día</span><span>Guardia (como está escrito)</span><span>Entrada</span><span>Salida</span><span />
              </div>
            )}
            {registros.map((r, i) => (
              <div key={i} className="bitacora-fila-caja">
                <div className="bitacora-fila bitacora-fila--guardia">
                  <DateInput value={r.fecha} onChange={(v) => { setRegistros((rs) => rs.map((x, j) => (j === i ? { ...x, fecha: v } : x))); marcar(); }} placeholder="Día" />
                  <input style={inputCelda} aria-label="Guardia" value={r.guardia} disabled={bloquear} onChange={(e) => { setRegistros((rs) => rs.map((x, j) => (j === i ? { ...x, guardia: e.target.value, legible: true } : x))); marcar(); }} />
                  <HoraInput style={inputCelda} ariaLabel="Entrada" value={r.horaEntrada} disabled={bloquear} onChange={(v) => { setRegistros((rs) => rs.map((x, j) => (j === i ? { ...x, horaEntrada: v } : x))); marcar(); }} />
                  <HoraInput style={inputCelda} ariaLabel="Salida" value={r.horaSalida} disabled={bloquear} onChange={(v) => { setRegistros((rs) => rs.map((x, j) => (j === i ? { ...x, horaSalida: v } : x))); marcar(); }} />
                  {puedeEscribir ? (
                    <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} aria-label="Quitar la línea" title="Quitar la línea" disabled={bloquear} onClick={() => { setRegistros((rs) => rs.filter((_, j) => j !== i)); marcar(); }}><Trash2 size={15} /></button>
                  ) : <span />}
                </div>
                <div className="bitacora-fila-nota">
                  {!r.guardado ? <span>Con quién se emparejó se calcula al guardar.</span>
                    : r.tomadoComo ? <span title={r.coincidencia !== null ? `Coincidencia ${Math.round(r.coincidencia * 100)}%` : undefined}>Se tomó como: <strong>{r.tomadoComo}</strong></span>
                    : <span style={{ color: '#c53030', fontWeight: 600 }}>No es ninguno de los guardias del puesto.</span>}
                  {!r.legible && <span style={{ color: '#c05621' }}> · El agente la leyó con dudas.</span>}
                </div>
              </div>
            ))}
            {puedeEscribir && (
              <button type="button" className="btn-secondary" style={{ marginTop: 8 }} disabled={bloquear} onClick={() => { setRegistros((rs) => [...rs, { fecha: fechaPorDefecto, guardia: '', horaEntrada: '', horaSalida: '', legible: true, tomadoComo: null, coincidencia: null, guardado: false }]); marcar(); }}>
                <Plus size={14} /> Agregar guardia
              </button>
            )}

            <h4 style={{ margin: '18px 0 6px', fontSize: '0.92rem' }}>Novedades</h4>
            {novedades.length === 0 && (
              <p style={{ margin: '0 0 6px', color: '#718096', fontSize: '0.85rem' }}>No hay novedades registradas.</p>
            )}
            {novedades.map((n, i) => (
              <div key={i} className="bitacora-fila-caja">
                <div className="bitacora-fila bitacora-fila--novedad">
                  <DateInput value={n.fecha} onChange={(v) => { setNovedades((ns) => ns.map((x, j) => (j === i ? { ...x, fecha: v } : x))); marcar(); }} placeholder="Día" />
                  <HoraInput style={inputCelda} ariaLabel="Hora" value={n.hora} disabled={bloquear} onChange={(v) => { setNovedades((ns) => ns.map((x, j) => (j === i ? { ...x, hora: v } : x))); marcar(); }} />
                  <select style={inputCelda} aria-label="Tipo de novedad" value={n.categoria} disabled={bloquear} onChange={(e) => { setNovedades((ns) => ns.map((x, j) => (j === i ? { ...x, categoria: e.target.value as CategoriaNovedad } : x))); marcar(); }}>
                    {det.categorias.map((c) => <option key={c.codigo} value={c.codigo}>{c.etiqueta}</option>)}
                  </select>
                  {puedeEscribir ? (
                    <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} aria-label="Quitar la novedad" title="Quitar la novedad" disabled={bloquear} onClick={() => { setNovedades((ns) => ns.filter((_, j) => j !== i)); marcar(); }}><Trash2 size={15} /></button>
                  ) : <span />}
                </div>
                <textarea style={{ ...inputCelda, minHeight: 54, resize: 'vertical', marginTop: 8 }} aria-label="Qué se anotó" placeholder="Qué se anotó" value={n.texto} disabled={bloquear} onChange={(e) => { setNovedades((ns) => ns.map((x, j) => (j === i ? { ...x, texto: e.target.value } : x))); marcar(); }} />
              </div>
            ))}
            {puedeEscribir && (
              <button type="button" className="btn-secondary" style={{ marginTop: 8 }} disabled={bloquear} onClick={() => { setNovedades((ns) => [...ns, { fecha: fechaPorDefecto, hora: '', categoria: 'OTRO', texto: '' }]); marcar(); }}>
                <Plus size={14} /> Agregar novedad
              </button>
            )}

            {puedeEscribir && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 12, marginTop: 18, flexWrap: 'wrap' }}>
                {sucio && <span style={{ fontSize: '0.82rem', color: '#c05621' }}>Hay cambios sin guardar.</span>}
                <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="button" className="auth-btn" disabled={fechasMalas.hay || !sucio || ocupado !== null} onClick={() => void guardar()}>
                  <Save size={16} /> {ocupado === 'guardar' ? 'Guardando…' : 'Guardar y revisar de nuevo'}
                </button>
              </div>
            )}
          </div>
  );

  // ---------------------------------------------------------------- comparación por día
  const bloqueHorario = (
    <div className="admin-section bt-seccion bt-compacta">
      <h3 className="bt-seccion-titulo">Lo que decía el horario</h3>
      <p className="bt-seccion-ayuda">
        Quién le tocaba a cada guardia cada día de la hoja, y si aparece en ella (con el horario vigente del puesto).
      </p>
      {det.fechas.length === 0 ? (
        <p style={{ margin: 0, color: '#718096', fontSize: '0.86rem' }}>Cuando la hoja tenga días, aquí se verá la comparación.</p>
      ) : (
        det.fechas.map((f) => <ComparacionDia key={f} fecha={f} det={det} />)
      )}
    </div>
  );

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
        <button className="cacao-back-btn" onClick={() => navigate('/operaciones/bitacoras?vista=lista')} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
        <OperacionesPageHeader
          title={`Bitácora n.º ${det.id} · ${det.puestoNombre}`}
          description={deApp
            ? `${det.entidadNombre} · Contrato ${det.contratoNumero} · ${periodoBitacora(det.fechaDesde, det.fechaHasta)}`
            : `${det.entidadNombre} · Contrato ${det.contratoNumero} · ${periodoBitacora(det.fechaDesde, det.fechaHasta)} · subida por ${det.subidoPorNombre} el ${formatFechaHoraSync(det.createdAt)} · ${textoOrigen(det.origenLectura, det.estadoLectura)}`}
          actions={
            <>
              {tieneArchivo && (
                <button className="btn-secondary" disabled={bloquear} onClick={() => setConfirmando('releer')} title="El agente vuelve a leer la foto. Reemplaza lo leído y lo que corrigiste.">
                  <RefreshCw size={16} className={ocupado === 'releer' ? 'spin' : undefined} /> {ocupado === 'releer' ? 'Leyendo…' : 'Volver a leer con el agente'}
                </button>
              )}
              {puedeEscribir && (
                <button className="btn-secondary btn-icon-toolbar" style={{ color: '#c53030' }} disabled={ocupado !== null} onClick={() => setConfirmando('borrar')} title="Eliminar la bitácora" aria-label="Eliminar la bitácora">
                  <Trash2 size={16} />
                </button>
              )}
            </>
          }
        />
      </div>

      {error && <div ref={errorRef} className="form-error" style={{ margin: '8px 0' }}>{error}</div>}
      {aviso && <div ref={avisoRef} className="bt-aviso bt-aviso--ok" role="status"><CheckCircle2 size={15} aria-hidden /> <span>{aviso}</span></div>}

      {/* Un solo banner de estado: resultado, de dónde viene la hoja y cuántos hallazgos siguen abiertos. */}
      <div className="bt-estado" style={{ background: color.bg, color: color.fg }}>
        <strong>{RESULTADO_LABEL[resultadoMostrado]}</strong>
        <span>{resultadoMostrado !== det.resultado ? (resultadoMostrado === 'CONFORME' ? 'Los errores de esta hoja ya se resolvieron.' : 'Los errores graves ya se resolvieron; queda algo leve por confirmar.') : RESULTADO_AYUDA[det.resultado]}</span>
        {deApp && <><span className="bt-estado-sep" aria-hidden>·</span><span>Armada por la app del guardia</span></>}
        {abiertos.length > 0 && <span className="bt-estado-abiertos">{abiertos.length} {abiertos.length === 1 ? 'hallazgo abierto' : 'hallazgos abiertos'}</span>}
      </div>

      {!deApp && det.mensajeLectura && (
        <div style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 10, padding: '10px 14px', marginBottom: 12, fontSize: '0.88rem', display: 'flex', gap: 10 }}>
          <Bot size={18} style={{ flexShrink: 0, marginTop: 2 }} /> <span>{det.mensajeLectura}</span>
        </div>
      )}
      {!deApp && det.observaciones && (
        <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', color: '#2a4365', borderRadius: 10, padding: '10px 14px', marginBottom: 12, fontSize: '0.88rem' }}>
          <strong>Lo que el agente no pudo leer o dudó:</strong> {det.observaciones}
        </div>
      )}
      {!tieneArchivo && !deApp && (
        <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', color: '#2a4365', borderRadius: 10, padding: '10px 14px', marginBottom: 12, fontSize: '0.88rem' }}>
          Esta bitácora se cargó sin foto: lo que dice la hoja se escribió a mano.
        </div>
      )}
      {!det.puestoExiste && (
        <div className="form-error">El puesto de esta bitácora ya no existe, así que no se puede comparar con un horario.</div>
      )}
      {!puedeEscribir && (
        <div className="bt-aviso bt-aviso--ambar" role="note">
          Tu usuario solo puede ver esta bitácora. Para corregir lo leído o resolver hallazgos hace falta permiso de escribir en Operaciones.
        </div>
      )}

      {deApp ? (
        <>
          <div className="bt-detalle">
            <div className="bt-detalle-izq">{bloqueLinea}</div>
            <aside className="bt-detalle-der" aria-label="Revisión de la bitácora">
              {bloqueAusencias}
              {bloqueHallazgos}
              {bloqueHorario}
            </aside>
          </div>

          <div className="bt-corregir">
            <div className="bt-corregir-barra">
              <button type="button" className="btn-secondary" aria-expanded={corrigiendo} onClick={() => setCorrigiendo((v) => !v)}>
                {corrigiendo ? <ChevronUp size={16} /> : <ChevronDown size={16} />} {corrigiendo ? 'Ocultar la corrección' : 'Corregir a mano'}
              </button>
              {!corrigiendo && <span>Solo hace falta si lo que registró la app no refleja lo que pasó en el turno.</span>}
              {sucio && !corrigiendo && <span style={{ color: '#b45309' }}>Hay cambios sin guardar.</span>}
            </div>
            {corrigiendo && <div style={{ marginTop: 12 }}>{bloqueHoja}</div>}
          </div>
        </>
      ) : (
        <div className={`bitacora-layout${tieneArchivo ? '' : ' bitacora-layout--una'}`}>
          {/* ---------------------------------------------------------------- foto */}
          {tieneArchivo && (
            <div className="admin-section" style={{ padding: 16 }}>
              <h3 style={{ margin: '0 0 10px', fontSize: '1rem', color: 'var(--azul-oscuro)' }}>La hoja</h3>
              <div style={{ height: 'min(70vh, 640px)', display: 'flex', flexDirection: 'column' }}>
                <FilePreview
                  clave={det.id}
                  cargar={() => getArchivoBitacora(det.id)}
                  cargarOriginal={() => getArchivoBitacora(det.id)}
                  nombreArchivo={det.archivoNombre ?? `bitacora-${det.id}`}
                />
              </div>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {bloqueAusencias}
            {bloqueHallazgos}
            {bloqueHoja}
            {bloqueHorario}
          </div>
        </div>
      )}

      {accionHallazgo && (
        <PromptDialog
          title={accionHallazgo.estado === 'RESUELTO' ? 'Resolver hallazgo' : 'Descartar hallazgo'}
          message={
            accionHallazgo.estado === 'RESUELTO'
              ? 'Cuenta qué se hizo o qué pasó (por ejemplo: «Juan cambió el turno con Pedro, ya está autorizado»).'
              : 'Explica por qué se descarta (por ejemplo: «El agente leyó mal el nombre; en la foto dice Juan»).'
          }
          placeholder="Nota"
          required
          confirmLabel={accionHallazgo.estado === 'RESUELTO' ? 'Resolver' : 'Descartar'}
          onConfirm={(nota) => void decidirHallazgo(nota)}
          onCancel={() => setAccionHallazgo(null)}
        />
      )}
      {confirmando === 'releer' && (
        <PromptDialog
          title="Volver a leer la foto"
          confirmLabel="Volver a leer"
          message={`${sucio || det.origenLectura === 'IA_CORREGIDA' ? 'El agente leerá la foto otra vez y se reemplazará todo lo que está escrito abajo, incluidas tus correcciones.' : 'El agente leerá la foto otra vez y se reemplazará lo leído.'} Si sabes qué leyó mal, díselo para que vuelva a mirar esa parte (opcional). Si solo es un dato suelto, es más rápido corregirlo a mano abajo.`}
          placeholder="Ej.: el año es 2026, no 2021"
          onConfirm={(nota) => void releer(nota)}
          onCancel={() => setConfirmando(null)}
        />
      )}
      {confirmando === 'borrar' && (
        <ConfirmDialog
          title="Eliminar bitácora"
          danger
          confirmLabel="Eliminar"
          message={`Se elimina la bitácora n.º ${det.id} de «${det.puestoNombre}» con su foto, lo leído y sus hallazgos. No se puede deshacer.`}
          onConfirm={() => void borrar()}
          onCancel={() => setConfirmando(null)}
        />
      )}
    </div>
    </RegistroFechasContext.Provider>
  );
}

/** Un día: lo esperado según el horario frente a lo que aparece en la hoja. */
function ComparacionDia({ fecha, det }: { fecha: string; det: BitacoraDetalle }) {
  const esperado = det.esperadoPorFecha[fecha] ?? [];
  const estado = det.horarioPorFecha[fecha];
  const delDia = det.registros.filter((r) => r.fecha.slice(0, 10) === fecha);
  const cedulasEsperadas = new Set(esperado.map((e) => e.cedula));
  const ajenos = delDia.filter((r) => !r.cedula || !cedulasEsperadas.has(r.cedula));

  return (
    <div className="bt-dia">
      <div className="bt-dia-cab">
        <strong>{fechaConDia(fecha)}</strong>
        <span className="status-badge" style={{ background: estado ? '#e2e8f0' : '#feebc8', color: estado ? '#4a5568' : '#c05621' }}>
          {estado ? `Horario ${estado.toLowerCase()}` : 'Sin horario'}
        </span>
      </div>
      {!estado ? (
        <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>No hay un horario cargado que cubra este día.</p>
      ) : (
        <div className="tasks-table-wrapper">
          <table className="tasks-table">
            <thead>
              <tr><th>Guardia</th><th>Le tocaba</th><th>En la hoja</th></tr>
            </thead>
            <tbody>
              {esperado.map((e) => {
                const l = delDia.find((r) => r.cedula === e.cedula);
                const turno = e.descanso ? `${e.codigoNombre ?? 'Libre'} (${e.codigo})` : `${e.codigoNombre ?? 'Turno'} (${e.codigo})${e.horaInicio && e.horaFin ? ` · ${e.horaInicio}–${e.horaFin}` : ''}`;
                let texto: React.ReactNode;
                if (l) {
                  const horas = l.horaEntrada || l.horaSalida ? ` · ${l.horaEntrada ?? '?'}–${l.horaSalida ?? '?'}` : '';
                  texto = e.descanso
                    ? <span style={{ color: '#c53030', fontWeight: 600 }}>Aparece, pero estaba libre{horas}</span>
                    : <span style={{ color: '#276749', fontWeight: 600 }}>Aparece{horas}</span>;
                } else {
                  texto = e.descanso ? <span style={{ color: '#718096' }}>No aparece (libre)</span> : <span style={{ color: '#c53030', fontWeight: 600 }}>No aparece</span>;
                }
                return (
                  <tr key={e.cedula}>
                    <td><span className="truncate" title={e.nombre}>{e.nombre}</span></td>
                    <td>{turno}</td>
                    <td>{texto}</td>
                  </tr>
                );
              })}
              {ajenos.map((r, i) => (
                <tr key={`a${i}`}>
                  <td>{r.guardiaLeido}</td>
                  <td style={{ color: '#718096' }}>{r.guardiaNombre ? 'Sin turno ese día' : 'No es del puesto'}</td>
                  <td><span style={{ color: '#c53030', fontWeight: 600 }}>Aparece{r.horaEntrada || r.horaSalida ? ` · ${r.horaEntrada ?? '?'}–${r.horaSalida ?? '?'}` : ''}</span></td>
                </tr>
              ))}
              {esperado.length === 0 && ajenos.length === 0 && (
                <tr><td colSpan={3} style={{ color: '#718096', textAlign: 'center' }}>El horario no tiene guardias cargados ese día.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp, Search, UserCheck, X } from 'lucide-react';
import { cubrirAusencia, getLibresDelDia, registrarAusencia, type GuardiaLibre, type LibresDelDia } from '../../services/ausencias.service';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import { diaMes, fechaConDia } from '../../utils/bitacoras';
import { normalizar } from '../../utils/columnFilters';
import { mensajeError } from '../../utils/entregasCp';

/** Falta a la que se busca reemplazo. Sin ella el panel solo consulta («Libres hoy»). */
export interface FaltaParaReemplazo {
  puestoId: number;
  puestoNombre: string;
  guardia: { cedula: string; nombre: string };
  /** Si la falta ya está registrada: solo se asigna quién cubre. Si no, se registra («no avisó») junto con la cobertura. */
  ausenciaId?: number;
}

/** Horas de la semana que llenan la barra completa (una semana con turnos de 12 h llega a 48–60). */
const HORAS_BARRA = 60;

const horaAhora = () => {
  const d = new Date(Date.now() - 5 * 3600000); // Ecuador, UTC-5
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

const horasTexto = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(1).replace('.', ',')} h`;

/**
 * Panel lateral «Libres hoy» / «Buscar reemplazo» de Operaciones → Resumen → Hoy. Lista a los guardias del listado
 * propio de Operaciones que ese día están libres (o con un turno que no choca con el que hay que cubrir), con su turno
 * del día y las horas que ya tienen programadas en la semana: primero los libres todo el día, luego quien tiene menos
 * horas. Abierto desde «Buscar reemplazo» deja «Asignar como cobertura» (usa las mismas acciones de «No llegó»:
 * registrar la falta con quien cubre, o asignar quién cubre una falta ya registrada); desde «Libres hoy» solo consulta.
 */
export default function LibresPanel({
  fecha,
  esHoy,
  falta,
  onClose,
  onAsignado,
}: {
  fecha: string;
  esHoy: boolean;
  falta?: FaltaParaReemplazo;
  onClose: () => void;
  /** Se asignó la cobertura: quien llama recarga «Hoy». */
  onAsignado: () => void;
}) {
  const [datos, setDatos] = useState<LibresDelDia | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [error, setError] = useState('');
  const [buscar, setBuscar] = useState('');
  const [elegido, setElegido] = useState<GuardiaLibre | null>(null);
  const [guardando, setGuardando] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);

  const cargar = () => {
    setDatos(null);
    setErrorCarga(false);
    getLibresDelDia(fecha, falta?.puestoId, falta?.guardia.cedula)
      .then(setDatos)
      .catch(() => setErrorCarga(true));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(cargar, [fecha, falta?.puestoId, falta?.guardia.cedula]);

  useEffect(() => cerrarRef.current?.focus(), []);
  useEffect(() => {
    const tecla = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && !elegido) onClose(); };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [onClose, elegido]);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const q = normalizar(buscar.trim());
  const lista = useMemo(
    () => (datos ? datos.guardias.filter((g) => !q || normalizar(g.nombre).includes(q)) : []),
    [datos, q],
  );
  const puedeAsignar = !!falta;
  const dia = esHoy ? 'hoy' : 'ese día';
  const [verMas, setVerMas] = useState(false);

  // Secciones (en este orden): libres todo el día, con turno ese día que no choca, los que sumarían más de 12 h
  // seguidas (se pueden asignar, pero van al final y con aviso) y quienes no tienen cédula.
  const secciones = useMemo(() => {
    const seguidas = (g: GuardiaLibre) => g.tipo !== 'SIN_CEDULA' && g.horasSeguidas !== null;
    return [
      { clave: 'libres', titulo: 'Libres todo el día', tono: '', items: lista.filter((g) => g.tipo === 'LIBRE' && !seguidas(g)) },
      { clave: 'turno', titulo: `Con turno ${dia}`, tono: '', items: lista.filter((g) => g.tipo === 'COMPATIBLE' && !seguidas(g)) },
      { clave: 'largas', titulo: 'Sumarían más de 12 h seguidas', tono: 'ph-lib-sec--ambar', items: lista.filter(seguidas) },
      { clave: 'sincedula', titulo: 'Sin cédula (no se puede asignar)', tono: 'ph-lib-sec--gris', items: lista.filter((g) => g.tipo === 'SIN_CEDULA') },
    ].filter((s) => s.items.length > 0);
  }, [lista, dia]);

  const asignar = async () => {
    const g = elegido;
    setElegido(null);
    if (!g || !falta || !g.cedula) return;
    setGuardando(true);
    setError('');
    try {
      if (falta.ausenciaId) await cubrirAusencia(falta.ausenciaId, g.cedula, g.nombre);
      else
        await registrarAusencia({
          puestoId: falta.puestoId,
          cedula: falta.guardia.cedula,
          fecha,
          motivo: 'NO_AVISO',
          hora: esHoy ? horaAhora() : null,
          reemplazoCedula: g.cedula,
          reemplazoNombre: g.nombre,
        });
      onAsignado();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo asignar la cobertura. Revisa que esa persona siga libre y vuelve a intentarlo.'));
    } finally {
      setGuardando(false);
    }
  };

  const titulo = falta ? 'Buscar reemplazo' : esHoy ? 'Libres hoy' : 'Libres ese día';

  return (
    <>
    <div className="ph-drawer-fondo" onClick={onClose}>
      <aside className="ph-drawer" role="dialog" aria-modal="true" aria-labelledby="ph-drawer-titulo" onClick={(e) => e.stopPropagation()}>
        <header className="ph-drawer-cab">
          <div className="ph-drawer-cab-texto">
            <h3 id="ph-drawer-titulo">{titulo}</h3>
            <div className="ph-drawer-dia">{fechaConDia(fecha)}</div>
            {!falta && datos && <div className="ph-drawer-dia">{datos.guardias.filter((g) => g.tipo === 'LIBRE').length} guardias activos sin turno de trabajo {esHoy ? 'hoy' : 'ese día'}: descansan o aún no están en ningún horario.</div>}
          </div>
          <button ref={cerrarRef} type="button" className="modal-close" onClick={onClose} aria-label="Cerrar el panel"><X size={16} /></button>
        </header>

        {falta && (
          <div className="ph-drawer-falta">
            <strong>{falta.guardia.nombre}</strong> no llegó a <strong>{falta.puestoNombre}</strong>
            {datos?.turnoACubrir && <> · turno {datos.turnoACubrir}</>}
            {!falta.ausenciaId && <div className="ph-drawer-falta-nota">La falta todavía no está registrada: al asignar a alguien se registra como «no avisó» y queda cubierta.</div>}
          </div>
        )}

        <div className="ph-drawer-cuerpo">
          {error && <div ref={errorRef} className="form-error">{error}</div>}

          {errorCarga && (
            <div className="form-error" role="alert">
              No se pudo cargar quién está libre {dia}.{' '}
              <button type="button" className="btn-secondary" onClick={cargar}>Reintentar</button>
            </div>
          )}
          {!datos && !errorCarga && <div className="loading-state">Buscando guardias libres…</div>}

          {datos && (
            <>
              <div className="ph-drawer-ayuda-fila">
                <span className="ph-drawer-ayuda">
                  Antes quien tiene menos horas esta semana ({diaMes(datos.semana.desde)} al {diaMes(datos.semana.hasta)}).
                </span>
                <button type="button" className="ph-ayuda-btn" aria-expanded={verMas} aria-label="Cómo se ordena esta lista" title="Cómo se ordena esta lista" onClick={() => setVerMas((v) => !v)}>
                  <CircleHelp size={15} aria-hidden />
                </button>
              </div>
              {verMas && (
                <p className="ph-drawer-ayuda ph-drawer-ayuda--mas">
                  {falta
                    ? 'Primero los libres todo el día; luego quien tiene un turno ese día que no choca con el que se cubre. Quien sumaría más de 12 h seguidas va al final, con aviso (se puede asignar). Quien no tiene cédula no se puede asignar: ponla en Operaciones → Guardias.'
                    : 'Guardias del listado de Operaciones sin turno de trabajo ese día. Para asignar a alguien como cobertura usa «Buscar reemplazo» en la fila del guardia que no llegó. Quien no tiene cédula no se puede asignar: ponla en Operaciones → Guardias.'}
                </p>
              )}
              {datos.guardias.length > 7 && (
                <div className="ph-drawer-buscar">
                  <Search size={14} aria-hidden />
                  <input type="text" value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar guardia" aria-label="Buscar guardia" />
                </div>
              )}

              {datos.guardias.length === 0 ? (
                <div className="empty-state ph-drawer-vacio">
                  {falta
                    ? 'Nadie del listado está libre ni tiene un turno compatible ese día. Puedes elegir a otra persona desde «Quién cubre» en el menú de la fila.'
                    : `Nadie del listado de guardias está libre ${dia}. Si el listado está vacío, se arma en Operaciones → Guardias.`}
                </div>
              ) : lista.length === 0 ? (
                <div className="empty-state ph-drawer-vacio">Ningún guardia coincide con la búsqueda.</div>
              ) : (
                secciones.map((sec) => (
                  <section key={sec.clave} className="ph-lib-sec" aria-label={sec.titulo}>
                    <h4 className={`ph-lib-sec-titulo ${sec.tono}`}>{sec.titulo} <span>({sec.items.length})</span></h4>
                    <ul className="ph-lib-lista">
                      {sec.items.map((g) => (
                        <li key={g.cedula ?? g.nombre} className="ph-lib-item" data-testid="libre-item">
                          <div className="ph-lib-fila1">
                            <span className="ph-lib-nombre" title={g.nombre}>{g.nombre}</span>
                            {puedeAsignar && g.puedeAsignar && (
                              <button type="button" className="btn-secondary ph-lib-btn" disabled={guardando} onClick={() => setElegido(g)} title="Asignar como cobertura">
                                <UserCheck size={14} aria-hidden />Asignar
                              </button>
                            )}
                          </div>
                          <div className="ph-lib-fila2">
                            {g.tipo !== 'LIBRE' && g.turnoHoy !== 'Horario desconocido' && <span className="ph-lib-turno">{g.turnoHoy}</span>}
                            {g.tipo === 'SIN_CEDULA' && g.turnoHoy === 'Horario desconocido' && <span className="ph-lib-turno">Horario desconocido</span>}
                            {g.tipo !== 'SIN_CEDULA' || g.horasSemana > 0 ? (
                              <span className="ph-lib-horas" aria-label={`${horasTexto(g.horasSemana)} programadas esta semana`}>
                                <span className="ph-lib-barra" role="img" aria-hidden><span style={{ width: `${Math.min(100, (g.horasSemana / HORAS_BARRA) * 100)}%` }} /></span>
                                <strong>{horasTexto(g.horasSemana)}</strong> semana
                                {g.turnosSinHoras > 0 && <> · {g.turnosSinHoras} sin horas</>}
                              </span>
                            ) : null}
                            {g.horasSeguidas !== null && g.tipo !== 'SIN_CEDULA' && (
                              <span className="ph-lib-aviso ph-lib-aviso--largas">sumaría {horasTexto(g.horasSeguidas)} seguidas</span>
                            )}
                            {g.aviso && g.tipo !== 'SIN_CEDULA' && <span className="ph-lib-aviso">{g.aviso}</span>}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))
              )}
            </>
          )}
        </div>
      </aside>
    </div>

      {elegido && falta && (
        <ConfirmDialog
          title={elegido.horasSeguidas !== null ? 'Más de 12 horas seguidas' : 'Asignar como cobertura'}
          message={
            <>
              {elegido.horasSeguidas !== null && (
                <div className="ph-lib-alerta">
                  <strong>{elegido.nombre} trabajaría {horasTexto(elegido.horasSeguidas)} seguidas</strong>: este turno se junta con el que ya tiene
                  {elegido.turnoHoy.startsWith('Turno') ? ` (${elegido.turnoHoy.replace('Turno ', '')})` : ''}. Es mucho para una sola jornada; asígnalo solo si no hay otra persona.
                </div>
              )}
              ¿{elegido.nombre} cubrirá a {falta.guardia.nombre} en {falta.puestoNombre}
              {datos?.turnoACubrir ? ` (${datos.turnoACubrir})` : ''}?
              {!falta.ausenciaId && ' También se registrará la falta de ' + falta.guardia.nombre + ' (no avisó).'}
            </>
          }
          confirmLabel={elegido.horasSeguidas !== null ? 'Asignar de todos modos' : 'Asignar'}
          danger={elegido.horasSeguidas !== null}
          onConfirm={asignar}
          onCancel={() => setElegido(null)}
        />
      )}
    </>
  );
}

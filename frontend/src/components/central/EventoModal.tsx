import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Check, CircleCheck, KeyRound, MessageSquare, Pause, Pencil, Phone, PhoneCall, Play, Undo2, Video } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import SoloAdminDialog from '../common/SoloAdminDialog';
import MapaCuenta from './MapaCuenta';
import { Estado, Marcas, Prioridad } from './Etiquetas';
import { CerrarModal, ComentarioModal, LlamadaModal, MotivoModal, RecategorizarModal } from './DialogosEvento';
import { cerrarEvento, comentarEvento, getConfigCentral, getEvento, ponerEnEspera, recategorizarEvento, soltarEvento, tomarEvento } from '../../services/central.service';
import { releerCentral, useCentral } from '../../services/central.store';
import { useToast } from '../../contexts/ToastContext';
import { mensajeDeError } from '../custodias/ClienteSelect';
import { usePerm } from '../../contexts/PermissionsContext';
import { fechaEC, fechaHoraEC, horaEC, telefonoLlamable } from '../../utils/formatoCampo';
import { DIAS_SEMANA, ETIQUETA_CUENTA, enlaceCamaraValido, ETIQUETA_EQUIPO, useFocoAtrapado } from '../../utils/central';
import ConfirmDialog from '../common/ConfirmDialog';
import { usePermisosCentral } from '../../hooks/usePermisosCentral';
import ServiciosContratados from './ServiciosContratados';
import { getUser } from '../../services/auth.service';
import type { DetalleEvento, ItemCatalogo, Equipo } from '../../types/central';
import '../../styles/central.css';

type Dialogo = { tipo: 'llamada'; contacto: number | null } | { tipo: 'cerrar' } | { tipo: 'espera' } | { tipo: 'soltar' } | { tipo: 'recategorizar' } | { tipo: 'comentar' } | null;

const CELULAR = '(max-width: 700px)';
/** En el celular los contactos van antes que el mapa. */
function useEsCelular() {
  return useSyncExternalStore(
    (avisar) => {
      const m = window.matchMedia(CELULAR);
      m.addEventListener('change', avisar);
      return () => m.removeEventListener('change', avisar);
    },
    () => window.matchMedia(CELULAR).matches,
  );
}

/**
 * La ficha de un evento, encima de la lista (UX §24): datos de la cuenta, contactos en orden de llamada, historial y
 * las acciones del operador. `soloVer` la usan Supervisión y Señales: no se atiende
 * desde ahí, pero un evento cerrado sí se puede comentar y recategorizar. Se refresca sola cada 5 s.
 */
export default function EventoModal({
  eventoId, onClose, soloVer = false, esSupervisor = false,
}: {
  eventoId: number;
  onClose: () => void;
  soloVer?: boolean;
  esSupervisor?: boolean;
}) {
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('CENTRAL');
  const { puedeConfigurar } = usePermisosCentral();
  const yo = getUser()?.id;
  const [detalle, setDetalle] = useState<DetalleEvento | null>(null);
  // null: todavía no llegaron (distinto de «no hay ninguno creado»).
  const [catalogos, setCatalogos] = useState<ItemCatalogo[] | null>(null);
  const [fallaCatalogos, setFallaCatalogos] = useState(false);
  const [errorCarga, setErrorCarga] = useState('');
  const [dialogo, setDialogo] = useState<Dialogo>(null);
  const [error, setError] = useState('');
  const [sinPermiso, setSinPermiso] = useState('');
  const [ajeno, setAjeno] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Si llega una respuesta vieja del refresco después de una acción, no pisa lo nuevo.
  const version = useRef(0);
  const raiz = useRef<HTMLDivElement>(null);
  const movil = useEsCelular();
  const { showToast } = useToast();
  const central = useCentral();
  const sinConexion = central.viejos || central.fallos >= 2;

  const poner = useCallback((d: DetalleEvento) => {
    version.current += 1;
    setDetalle(d);
    void releerCentral();
  }, []);

  const cargar = useCallback(async () => {
    const v = version.current;
    try {
      const d = await getEvento(eventoId);
      if (v === version.current) setDetalle(d);
      setErrorCarga('');
    } catch (e) {
      console.error(e);
      setErrorCarga(mensajeDeError(e, 'No se pudo abrir el evento.'));
    }
  }, [eventoId]);

  useEffect(() => {
    void cargar();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void cargar(); }, 5000);
    return () => window.clearInterval(t);
  }, [cargar]);

  const cargarCatalogos = useCallback(() => {
    setFallaCatalogos(false);
    getConfigCentral()
      .then((c) => setCatalogos(c.catalogos))
      .catch((e) => { console.error(e); setFallaCatalogos(true); });
  }, []);

  useEffect(() => {
    if (puedeEscribir) cargarCatalogos();
  }, [puedeEscribir, cargarCatalogos]);

  const abrirDialogo = (d: Dialogo) => {
    if (!catalogos) cargarCatalogos();
    setDialogo(d);
  };

  useFocoAtrapado(raiz, true, (hayDialogoEncima) => {
    if (sinPermiso) setSinPermiso('');
    else if (ajeno) setAjeno(false);
    // Con un formulario encima, Escape lo cierra él (y respeta si está guardando).
    else if (hayDialogoEncima) return false;
    else onClose();
    return true;
  });

  const intentar = (accion: string, f: () => void) => (puedeEscribir ? f() : setSinPermiso(accion));

  async function tomar() {
    setOcupado(true);
    setError('');
    try {
      poner(await tomarEvento(eventoId));
    } catch (e) {
      console.error(e);
      setError(mensajeDeError(e, 'No se pudo tomar el evento. Inténtalo de nuevo.'));
      void cargar();
      void releerCentral();
    } finally {
      setOcupado(false);
    }
  }

  const ev = detalle?.evento;
  const cuenta = detalle?.cuenta;
  const mapa = cuenta && cuenta.lat != null && cuenta.lng != null
    ? <MapaCuenta lat={cuenta.lat} lng={cuenta.lng} />
    : <p className="central-vacio">Sin coordenadas: no hay mapa.</p>;
  const enZona = (e: Equipo) => !!ev?.zona && e.zona === ev.zona;
  // Lo instalado; primero lo de la zona que disparó y, dentro de eso, las cámaras.
  const peso = (e: Equipo) => (enZona(e) ? 0 : 2) + (e.tipo === 'CAMARA' ? 0 : 1);
  const equipos = (cuenta?.equipos ?? []).filter((e) => e.estado === 'INSTALADO').sort((a, b) => peso(a) - peso(b));
  const mio = !!ev && ev.operadorId === yo;
  const atendiendo = !!ev && mio && (ev.estado === 'EN_ATENCION' || ev.estado === 'EN_ESPERA');
  const puedeRecategorizar = puedeConfigurar || (!!ev && ev.cerradoPorId === yo);
  // Un comentario puede ser de otro día: ahí la hora sola confunde.
  const horaHito = (iso: string) => (ev && fechaEC(iso) !== fechaEC(ev.creadoEn) ? fechaHoraEC(iso) : horaEC(iso));
  const puedeSoltarAjeno = !!ev && !mio && esSupervisor && (ev.estado === 'EN_ATENCION' || ev.estado === 'EN_ESPERA');

  return (
    <div ref={raiz} style={{ display: 'contents' }}>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal central-evento" role="dialog" aria-modal="true" aria-label="Ficha del evento" tabIndex={-1} data-foco onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <div className="central-evento-titulo">
              {ev ? (
                <>
                  <h3>{ev.titulo}</h3>
                  <Prioridad valor={ev.prioridad} />
                  <Estado valor={ev.estado} />
                  <Marcas enPrueba={ev.cuentaEnPrueba} baja={ev.cuentaEstado === 'BAJA'} demorado={ev.demorado} />
                </>
              ) : <h3>Evento</h3>}
            </div>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>

          <div className="modal-body">
            <ErrorBanner mensaje={error || errorCarga} />
            {sinConexion && <p className="central-aviso" role="status">Sin conexión con la Central: lo que ves puede estar desactualizado.</p>}
            {!detalle || !ev ? (
              !errorCarga && <div className="loading-state">Cargando el evento...</div>
            ) : (
              <div className="central-evento-cols">
                <div className="central-col">
                  <section className="central-bloque">
                    <h4>Cuenta {ev.cuentaNumero} · {cuenta?.nombre ?? 'Desconocida'}</h4>
                    <p className="central-dato">
                      Código <strong>{ev.codigo}</strong>
                      {ev.zona && <> · Zona <strong>{ev.zona}{ev.zonaNombre ? ` ${ev.zonaNombre}` : ''}</strong></>}
                      {' · '}{fechaHoraEC(ev.ocurridoEn)}
                    </p>
                    {!cuenta ? (
                      <p className="central-aviso">Esta cuenta no está registrada. Verifica el número; un supervisor puede registrarla en Central → Cuentas.</p>
                    ) : (
                      <>
                        <p className="central-dato">{cuenta.direccion || 'Sin dirección registrada'}</p>
                        <p className="central-clave"><KeyRound size={14} aria-hidden="true" /> Palabra clave: <strong>{cuenta.palabraClave || 'sin registrar'}</strong></p>
                        {cuenta.notas && <p className="central-nota-cuenta">{cuenta.notas}</p>}
                        {!movil && mapa}
                      </>
                    )}
                  </section>

                  {cuenta && (
                    <section className="central-bloque">
                      <h4>Contactos, en orden de llamada</h4>
                      {cuenta.contactos.length === 0 ? <p className="central-aviso">Esta cuenta no tiene contactos registrados.</p> : (
                        <ol className="central-contactos">
                          {cuenta.contactos.map((c, i) => (
                            <li key={i}>
                              <span className="central-orden">{i + 1}</span>
                              <span className="central-contacto">
                                <strong>{c.nombre}</strong>
                                <small>{c.relacion ? `${c.relacion} · ` : ''}{c.telefono}</small>
                              </span>
                              <a className="btn-secondary icon-btn" href={`tel:${telefonoLlamable(c.telefono)}`} title="Llamar" aria-label={`Llamar a ${c.nombre}`}><Phone size={14} /></a>
                              {!soloVer && atendiendo && (
                                <button type="button" className="btn-secondary central-btn-chico" onClick={() => intentar('registre la llamada', () => abrirDialogo({ tipo: 'llamada', contacto: i }))}>
                                  Anotar
                                </button>
                              )}
                            </li>
                          ))}
                        </ol>
                      )}
                    </section>
                  )}

                  {cuenta && movil && (
                    <section className="central-bloque">
                      <h4>Mapa</h4>
                      {mapa}
                    </section>
                  )}

                  {cuenta && (
                    <section className="central-bloque">
                      <h4>Servicios contratados</h4>
                      <ServiciosContratados contratos={cuenta.contratos ?? []} conCliente={!!cuenta.salesClientId} />
                    </section>
                  )}

                  {cuenta && (
                    <section className="central-bloque">
                      <h4>Zonas, usuarios del panel y horario</h4>
                      <p className="central-dato"><strong>Zonas:</strong> {cuenta.zonas.map((z) => `${z.numero} ${z.nombre}`).join(' · ') || 'ninguna'}</p>
                      <p className="central-dato"><strong>Usuarios:</strong> {cuenta.usuariosPanel.map((z) => `${z.numero} ${z.nombre}`).join(' · ') || 'ninguno'}</p>
                      <p className="central-dato">
                        <strong>Horario:</strong>{' '}
                        {cuenta.horaApertura || cuenta.horaCierre
                          ? `${cuenta.horaApertura ?? '—'} a ${cuenta.horaCierre ?? '—'} (${cuenta.dias.map((d) => DIAS_SEMANA[d]).join(', ')})`
                          : 'sin horario'}
                        {' · '}<strong>Estado:</strong> {ETIQUETA_CUENTA[cuenta.estado]}
                      </p>
                    </section>
                  )}
                </div>

                <div className="central-col">
                  {cuenta && (
                    <section className="central-bloque">
                      <h4>Equipos y cámaras</h4>
                      {equipos.length === 0 ? <p className="central-vacio">Sin equipos registrados.</p> : (
                        <ul className="central-equipos central-equipos--ficha">
                          {equipos.map((e, i) => (
                            <li key={i}>
                              <span className="central-contacto">
                                <strong>{ETIQUETA_EQUIPO[e.tipo]}{e.ubicacion ? ` · ${e.ubicacion}` : ''}{enZona(e) && <span className="central-marca central-marca--zona">Zona de la alarma</span>}</strong>
                                <small>{[e.marca, e.zona && `Zona ${e.zona}`].filter(Boolean).join(' · ') || 'Sin más datos'}</small>
                              </span>
                              {e.tipo === 'CAMARA' && (e.enlace && enlaceCamaraValido(e.enlace)
                                ? <a className="btn-secondary central-btn-chico" href={e.enlace} target="_blank" rel="noopener noreferrer"><Video size={14} aria-hidden="true" /> Ver cámara</a>
                                : <small className="central-vacio">Sin enlace</small>)}
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  )}
                  <section className="central-bloque">
                    <h4>Historial del evento</h4>
                    {ev.estado === 'CERRADO' && (
                      <p className="central-cierre">
                        <CircleCheck size={14} aria-hidden="true" /> {ev.resolucion} · {ev.categorizacion}
                        {ev.observacion ? ` · ${ev.observacion}` : ''}
                      </p>
                    )}
                    <ol className="central-linea">
                      {detalle.historial.map((h) => (
                        <li key={h.id} className={`central-hito central-hito--${h.tipo.toLowerCase()}`}>
                          <span className="central-hora" title={fechaHoraEC(h.creadoEn)}>{horaHito(h.creadoEn)}</span>
                          <span><strong>{h.usuarioNombre}</strong> · {h.detalle}</span>
                        </li>
                      ))}
                    </ol>
                  </section>
                  <section className="central-bloque">
                    <h4>Últimos eventos de la cuenta</h4>
                    {detalle.ultimos.length === 0 ? <p className="central-vacio">No hay eventos anteriores.</p> : (
                      <ul className="central-ultimos">
                        {detalle.ultimos.map((u) => (
                          <li key={u.id}>
                            <span className="central-hora">{fechaHoraEC(u.creadoEn)}</span>
                            <span className="central-ultimo-titulo">{u.titulo}{u.resolucion ? ` · ${u.resolucion}` : ''}</span>
                            <Estado valor={u.estado} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            )}
          </div>

          {ev && (
            <div className="modal-actions central-acciones">
              {ev.estado !== 'CERRADO' && ev.operadorNombre && (
                <span className="central-atiende">{mio ? 'Lo tienes tú' : `Lo atiende ${ev.operadorNombre}`}</span>
              )}
              {ev.estado === 'CERRADO' && <span className="central-atiende">Cerrado por {ev.cerradoPorNombre} · {fechaHoraEC(ev.cerradoEn)}</span>}
              {ev.estado === 'CERRADO' && (
                <>
                  <button type="button" className="btn-secondary" onClick={() => intentar('comente el evento', () => setDialogo({ tipo: 'comentar' }))}>
                    <MessageSquare size={15} /> Comentar
                  </button>
                  <button type="button" className="btn-secondary"
                    onClick={() => intentar('corrija la categorización', () => (puedeRecategorizar ? abrirDialogo({ tipo: 'recategorizar' }) : setAjeno(true)))}>
                    <Pencil size={15} /> Recategorizar
                  </button>
                </>
              )}
              {soloVer ? (
                <button type="button" className="btn-secondary" onClick={onClose}>Cerrar ventana</button>
              ) : (
                <>
                  {(atendiendo || puedeSoltarAjeno) && (
                    <button type="button" className="btn-secondary" onClick={() => intentar('suelte el evento', () => setDialogo({ tipo: 'soltar' }))}>
                      <Undo2 size={15} /> Soltar
                    </button>
                  )}
                  {atendiendo && ev.estado === 'EN_ATENCION' && (
                    <button type="button" className="btn-secondary" onClick={() => intentar('ponga el evento en espera', () => setDialogo({ tipo: 'espera' }))}>
                      <Pause size={15} /> En espera
                    </button>
                  )}
                  {atendiendo && (
                    <button type="button" className="btn-secondary" onClick={() => intentar('registre la llamada', () => abrirDialogo({ tipo: 'llamada', contacto: null }))}>
                      <PhoneCall size={15} /> Registrar llamada
                    </button>
                  )}
                  {atendiendo && ev.estado === 'EN_ESPERA' && (
                    <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => intentar('retome el evento', () => void tomar())}>
                      <Play size={15} /> Retomar
                    </button>
                  )}
                  {atendiendo && (
                    <button type="button" className="auth-btn" onClick={() => intentar('cierre el evento', () => abrirDialogo({ tipo: 'cerrar' }))}>
                      <Check size={15} /> Cerrar evento
                    </button>
                  )}
                  {ev.estado === 'PENDIENTE' && (
                    <button type="button" className="auth-btn" disabled={ocupado} onClick={() => intentar('tome el evento', () => void tomar())}>
                      <Play size={15} /> {ocupado ? 'Tomando…' : 'Tomar'}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {dialogo?.tipo === 'llamada' && (
        <LlamadaModal eventoId={eventoId} contactos={cuenta?.contactos ?? []} contactoInicial={dialogo.contacto}
          catalogos={catalogos} fallaCatalogos={fallaCatalogos} onReintentar={cargarCatalogos} onClose={() => setDialogo(null)} onHecho={poner} />
      )}
      {dialogo?.tipo === 'cerrar' && (
        <CerrarModal catalogos={catalogos} fallaCatalogos={fallaCatalogos} onReintentar={cargarCatalogos} onClose={() => setDialogo(null)}
          onConfirmar={async (d) => {
            await cerrarEvento(eventoId, d);
            void releerCentral();
            showToast('Evento cerrado.', 'success');
            onClose();
          }} />
      )}
      {dialogo?.tipo === 'espera' && (
        <MotivoModal titulo="Poner en espera" descripcion="Sigue a tu nombre y deja de contar como sin tomar." boton="Poner en espera"
          onClose={() => setDialogo(null)} onConfirmar={async (m) => poner(await ponerEnEspera(eventoId, m || undefined))} />
      )}
      {dialogo?.tipo === 'soltar' && (
        <MotivoModal titulo="Soltar el evento" descripcion="Vuelve a la bandeja sin nadie asignado para que otro lo tome." boton="Soltar"
          onClose={() => setDialogo(null)} onConfirmar={async (m) => poner(await soltarEvento(eventoId, m || undefined))} />
      )}
      {dialogo?.tipo === 'comentar' && (
        <ComentarioModal onClose={() => setDialogo(null)} onConfirmar={async (c) => poner(await comentarEvento(eventoId, c))} />
      )}
      {dialogo?.tipo === 'recategorizar' && ev && (
        <RecategorizarModal resolucionActual={ev.resolucion} categoriaActual={ev.categorizacion} catalogos={catalogos}
          fallaCatalogos={fallaCatalogos} onReintentar={cargarCatalogos}
          onClose={() => setDialogo(null)} onConfirmar={async (d) => poner(await recategorizarEvento(eventoId, d))} />
      )}
      {ajeno && (
        <ConfirmDialog title="Este evento lo cerró otra persona" confirmLabel="Entendido" hideCancel onConfirm={() => setAjeno(false)} onCancel={() => setAjeno(false)}
          message={`Lo cerró ${ev?.cerradoPorNombre ?? 'otro operador'}. Solo esa persona o un supervisor puede recategorizarlo. Tú puedes dejar un comentario.`} />
      )}
      {sinPermiso && <SoloAdminDialog accion={`te dé permiso de «Escribir» en la Central, o que un operador ${sinPermiso}`} onClose={() => setSinPermiso('')} />}
    </div>
  );
}

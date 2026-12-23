import { useEffect, useState } from 'react';
import { FileText, Mail, Receipt } from 'lucide-react';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { descargarOrdenCustodia, getCustodia } from '../../services/custodia.service';
import { etiquetaMomento, type EtiquetaCampo, type GuiaCustodia, type ValorCampo } from '../../types/custodiaGuia';
import type { ObservacionCustodio, SelloRecorrido } from '../../types/custodiaCampo';
import ErrorBanner from '../common/ErrorBanner';
import EnviarGuiaModal from './EnviarGuiaModal';
import ChipEstadoViaje from './ChipEstadoViaje';
import RecorridoCampo, { SellosCards } from './RecorridoCampo';
import CobroHechosSeccion from './CobroHechosSeccion';
import TrazabilidadModal from './TrazabilidadModal';
import { recursosDelViaje } from '../../utils/recursosViaje';
import './detalleCabecera.css';

const TIPO_LABELS: Record<string, string> = {
  HACIENDA: 'Hacienda',
  PUERTO: 'Contenedores',
  VIP: 'VIP',
};

function formatFecha(date: string) {
  if (!date) return '—';
  const d = new Date(date);
  return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatFechaHora(date: string) {
  if (!date) return '—';
  const d = new Date(date);
  return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
}

const rotulo: React.CSSProperties = { fontSize: '0.72rem', color: '#718096', fontWeight: 700, textTransform: 'uppercase' };
const titulo: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 700, color: '#1e3a5f', marginBottom: 8, textTransform: 'uppercase' };
const caja: React.CSSProperties = { padding: 12, background: '#f8fafc', borderRadius: 10 };

function Dato({ etiqueta, valor, mono = false }: { etiqueta: string; valor?: string | number | null; mono?: boolean }) {
  return (
    <div>
      <div style={rotulo}>{etiqueta}</div>
      <div style={{ fontSize: '0.86rem', fontWeight: 600, fontFamily: mono ? 'monospace' : undefined }}>
        {valor === null || valor === undefined || valor === '' ? '—' : valor}
      </div>
    </div>
  );
}

const valorLegible = (v: ValorCampo | undefined) => (v === true ? 'Sí' : v === false ? 'No' : v === null || v === undefined || v === '' ? '—' : String(v));

/** Los campos configurados de un bloque, con el nombre con que se guardaron (sellos primero). Los campos-sello ya salen en la sección «Sellos» del recorrido, junto con los del custodio. */
function listarCampos(campos: Record<string, ValorCampo> | undefined, etiquetas: Record<string, EtiquetaCampo> | undefined) {
  return Object.entries(campos ?? {})
    .filter(([id, v]) => v !== null && v !== undefined && v !== '' && !etiquetas?.[id]?.esSello)
    .map(([id, v]) => ({ id, nombre: etiquetas?.[id]?.nombre ?? 'Campo', valor: valorLegible(v), orden: etiquetas?.[id]?.orden ?? 999 }))
    .sort((a, b) => a.orden - b.orden);
}

function Campos({ lista }: { lista: ReturnType<typeof listarCampos> }) {
  if (!lista.length) return null;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 10 }}>
      {lista.map((c) => <Dato key={c.id} etiqueta={c.nombre} valor={c.valor} />)}
    </div>
  );
}

interface Props {
  custodia: any;
  onClose: () => void;
  /** Quien puede editar viajes también puede enviar la guía al cliente. */
  puedeEnviar?: boolean;
}

export default function CustodiaDetalleModal({ custodia: base, onClose, puedeEnviar = false }: Props) {
  const [errorPdf, setErrorPdf] = useState('');
  const [bajando, setBajando] = useState(false);
  const [nuevaNovedad, setNuevaNovedad] = useState(0);
  const [completa, setCompleta] = useState<any>(null);
  const [enviando, setEnviando] = useState(false);
  const [verTrazabilidad, setVerTrazabilidad] = useState(false);
  // Lo que el custodio avisó desde el celular sobre los datos del viaje (las lee RecorridoCampo).
  const [observaciones, setObservaciones] = useState<ObservacionCustodio[]>([]);
  // Los sellos del viaje (los lee RecorridoCampo del celular): se muestran dentro de cada contenedor.
  const [sellos, setSellos] = useState<SelloRecorrido[]>([]);

  // La fila del listado no trae la ruta con sus puntos, el cliente del Directorio ni el momento de firma efectivo.
  useEffect(() => {
    setCompleta(null);
    setNuevaNovedad(0);
    setObservaciones([]);
    setSellos([]);
    if (!base?.id) return;
    let vigente = true;
    getCustodia(base.id).then((c) => { if (vigente) setCompleta(c); }).catch(() => { /* se muestra lo que trae la lista */ });
    return () => { vigente = false; };
  }, [base?.id]);

  // Un viaje en camino se refresca solo cada 30 s (si la pestaña está a la vista): estado, llegada y datos del celular.
  const estadoActual = completa?.estado ?? base?.estado;
  useEffect(() => {
    if (!base?.id || estadoActual !== 'EN_CAMINO') return;
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') getCustodia(base.id).then(setCompleta).catch(() => { /* se conserva lo que se ve */ });
    }, 30_000);
    return () => window.clearInterval(t);
  }, [base?.id, estadoActual]);

  // Esc cierra el detalle (si no hay otra ventana encima: enviar al cliente o el reporte).
  useEffect(() => {
    if (!base || enviando || verTrazabilidad) return;
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[role="alertdialog"]')) onClose(); };
    document.addEventListener('keydown', alTeclear);
    return () => document.removeEventListener('keydown', alTeclear);
  }, [base, enviando, verTrazabilidad, onClose]);

  if (!base) return null;
  const custodia = { ...base, ...(completa ?? {}) };
  const guia: GuiaCustodia = custodia.guia ?? {};
  const etiquetas = guia.etiquetas;

  const bajarPdf = async () => {
    setErrorPdf('');
    setBajando(true);
    try {
      await descargarOrdenCustodia(custodia.id, custodia.numeroGuia);
    } catch {
      setErrorPdf('No se pudo generar la orden en PDF. Inténtalo de nuevo.');
    } finally {
      setBajando(false);
    }
  };

  // M-090: arriba chofer, supervisor y vehículo; abajo los custodios y, debajo, el custodio de cabina (sin repetir nombres).
  const recursos = recursosDelViaje(custodia, guia);
  // Los sellos de cada contenedor (los viejos sin contenedor van en «sin asignar»; con un solo contenedor el servidor ya los puso en él).
  const nCont = (guia.contenedores ?? []).length;
  const agrupados = {
    porContenedor: Array.from({ length: nCont }, (_, i) => sellos.filter((s) => s.contenedor === i)),
    sinAsignar: sellos.filter((s) => s.contenedor === null || s.contenedor === undefined || s.contenedor >= nCont),
  };

  const quienACargo = (rol: string) => {
    if (rol === 'chofer') return custodia.choferName || 'Chofer';
    const n = Number(rol.replace('custodio', ''));
    return n ? `${custodia[`custodio${n}Name`] || '—'} (Custodio ${n})` : rol;
  };

  // Un viaje viejo no tiene contenedores ni haciendas en la guía: se leen de las columnas de antes.
  const contenedores = guia.contenedores ?? [];
  const contenedoresViejos: string[] = !contenedores.length && custodia.tipoCustodia === 'PUERTO' ? (custodia.contenedores ?? []) : [];
  const haciendas = guia.haciendas ?? [];
  const haciendaVieja = !haciendas.length && custodia.tipoCustodia === 'HACIENDA' && custodia.nombreHacienda;
  const generales = listarCampos(guia.campos, etiquetas);
  const ruta = custodia.ruta;
  const momento = custodia.firmaMomentoEfectivo ?? guia.firmaMomento;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-labelledby="detalle-custodia-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header cdm-cab">
          <div className="cdm-cab-tit">
            <h3 id="detalle-custodia-titulo">Orden de Custodia</h3>
            <p style={{ margin: '4px 0 0', color: '#718096', fontSize: '0.85rem' }}>{custodia.numeroGuia}</p>
          </div>
          <div className="cdm-cab-acc">
            {/* En el celular las tres acciones secundarias van en un menú «Acciones» y solo el PDF queda a la vista. */}
            <span className="cdm-solo-cel">
              <RowActionsMenu
                label="Acciones del viaje"
                boton={{ texto: 'Acciones', className: 'btn-secondary' }}
                actions={[
                  ...(puedeEnviar && custodia.estado !== 'ANULADO' ? [{ label: 'Enviar al cliente', icon: <Mail size={16} />, onClick: () => setEnviando(true) } as RowAction] : []),
                  ...(custodia.estado !== 'ANULADO' ? [{ label: 'Novedad para cobrar', icon: <Receipt size={16} />, onClick: () => setNuevaNovedad((n) => n + 1), hint: 'Algo que Contabilidad debe cobrar' } as RowAction] : []),
                  { label: 'Reporte de trazabilidad', icon: <FileText size={16} />, onClick: () => setVerTrazabilidad(true) },
                ]}
              />
            </span>
            {puedeEnviar && custodia.estado !== 'ANULADO' && (
              <button type="button" className="btn-secondary cdm-solo-pc" onClick={() => setEnviando(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Mail size={15} /> Enviar al cliente
              </button>
            )}
            {/* Fase 2: siempre a la vista (también con el viaje ya llegado), lleva a «Novedades para cobrar». */}
            {custodia.estado !== 'ANULADO' && <button type="button" className="btn-secondary cdm-solo-pc" onClick={() => setNuevaNovedad((n) => n + 1)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title="Registrar algo que Contabilidad debe cobrar: espera extra, km adicionales, gasto adicional…">
              <Receipt size={15} /> Novedad para cobrar
            </button>}
            <button type="button" className="btn-secondary cdm-solo-pc" onClick={() => setVerTrazabilidad(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FileText size={15} /> Reporte de trazabilidad
            </button>
            <button type="button" className="auth-btn" onClick={bajarPdf} disabled={bajando}>
              {bajando ? 'Generando...' : 'PDF'}
            </button>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
          </div>
        </div>

        <div className="modal-body">
          <ErrorBanner mensaje={errorPdf} />

          {custodia.estado === 'ANULADO' && (
            <div style={{ padding: 12, background: '#fff5f5', borderRadius: 10, border: '1px solid #feb2b2' }} role="status">
              <div style={{ ...titulo, color: '#9b2c2c' }}>Viaje anulado{custodia.anuladoEn ? ` el ${formatFechaHora(custodia.anuladoEn)}` : ''}</div>
              <div style={{ fontSize: '0.88rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>Motivo: {custodia.anuladoMotivo || 'sin motivo registrado'}</div>
              <div style={{ fontSize: '0.78rem', color: '#718096', marginTop: 4 }}>No cuenta para el cobro ni para las cifras. Sus fotos y firmas se conservan.</div>
            </div>
          )}
          {custodia.estado !== 'ANULADO' && custodia.cierreSinFirmaMotivo && (
            <div style={{ padding: 12, background: '#fffaf0', borderRadius: 10, border: '1px solid #fbd38d' }} role="status">
              <div style={{ ...titulo, color: '#975a16' }}>Sin firma del cliente</div>
              <div style={{ fontSize: '0.88rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>El custodio cerró la llegada sin la firma del cliente. Motivo: {custodia.cierreSinFirmaMotivo}</div>
            </div>
          )}

          {/* Lo que el custodio dice que está mal o distinto en los datos del viaje: interno, no sale en el PDF ni en el enlace de fotos. */}
          {observaciones.length > 0 && (
            <div style={{ padding: 12, background: '#fffbeb', borderRadius: 10, border: '1px solid #f6ad55' }} role="status">
              <div style={{ ...titulo, color: '#b7791f' }}>Observaciones del custodio ({observaciones.length})</div>
              <div style={{ fontSize: '0.78rem', color: '#975a16', marginBottom: 8 }}>Revísalas y corrige el viaje si hace falta. Son internas: no salen en el PDF ni en el enlace de fotos.</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {observaciones.map((o) => (
                  <div key={o.id} style={{ padding: '8px 10px', background: '#fff', borderRadius: 8, border: '1px solid #fbd38d' }}>
                    <div style={{ fontSize: '0.74rem', color: '#718096' }}>
                      {o.autorNombre || 'Custodio'} · {formatFechaHora(o.ocurridoEn)}
                    </div>
                    <div style={{ fontSize: '0.86rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{o.texto}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14 }}>
            <div>
              <div style={rotulo}>Tipo</div>
              <span style={{ padding: '3px 10px', borderRadius: 12, background: '#eab30820', color: '#1e3a5f', fontSize: '0.8rem', fontWeight: 600 }}>
                {TIPO_LABELS[custodia.tipoCustodia] || custodia.tipoCustodia}
              </span>
            </div>
            <div>
              <div style={rotulo}>Estado</div>
              <ChipEstadoViaje estado={custodia.estado} fechaHoraSalida={custodia.fechaHoraSalida} grande />
            </div>
            <Dato etiqueta="Cliente" valor={custodia.cliente} />
            <Dato etiqueta="Guía del cliente" valor={guia.numeroGuiaCliente} mono />
            <Dato etiqueta="Firma del cliente" valor={momento ? etiquetaMomento(momento) : '—'} />
            {custodia.custodioACargo && <Dato etiqueta={custodia.custodioACargo === 'chofer' ? 'Chofer a cargo' : 'Custodio a cargo'} valor={quienACargo(custodia.custodioACargo)} />}
          </div>

          <div>
            <div style={titulo}>Recursos asignados</div>
            {/* Arriba: chofer, supervisor y vehículo. */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
              <div style={{ padding: 10, background: '#f8fafc', borderRadius: 8, borderLeft: '3px solid #eab308' }}>
                <div style={rotulo}>Chofer custodio</div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{recursos.chofer?.nombre || '—'}</div>
                {recursos.chofer?.cedula && <div style={{ fontSize: '0.72rem', color: '#718096' }}>{recursos.chofer.cedula}</div>}
              </div>
              <div style={{ padding: 10, background: '#f8fafc', borderRadius: 8, borderLeft: '3px solid #1e3a5f' }}>
                <div style={rotulo}>Supervisor</div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{recursos.supervisor || '—'}</div>
              </div>
              <div style={{ padding: 10, background: '#f8fafc', borderRadius: 8, borderLeft: '3px solid #718096' }}>
                <div style={rotulo}>Vehículo</div>
                <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{recursos.vehiculo || '—'}</div>
              </div>
            </div>
            {/* Abajo: los custodios tripulantes. */}
            {recursos.tripulantes.length > 0 && (
              <>
                <div style={{ ...rotulo, margin: '4px 0 6px' }}>Custodios tripulantes</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
                  {recursos.tripulantes.map((p) => (
                    <div key={p.rol} style={{ padding: 10, background: '#f8fafc', borderRadius: 8, borderLeft: '3px solid #3b82f6' }}>
                      <div style={{ fontSize: '0.68rem', color: '#718096', fontWeight: 700 }}>{p.rol}</div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{p.nombre}</div>
                      {p.cedula && <div style={{ fontSize: '0.72rem', color: '#718096' }}>{p.cedula}</div>}
                    </div>
                  ))}
                </div>
              </>
            )}
            {/* Debajo: el custodio de cabina de cada contenedor. */}
            {recursos.cabinas.length > 0 && (
              <>
                <div style={{ ...rotulo, margin: '4px 0 6px' }}>Custodio de cabina</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                  {recursos.cabinas.map((c) => (
                    <div key={c.contenedor} style={{ padding: 10, background: '#eff6ff', borderRadius: 8, borderLeft: '3px solid #3b82f6' }}>
                      <div style={{ fontSize: '0.68rem', color: '#718096', fontWeight: 700 }}>Contenedor {c.contenedor}{c.numeroContenedor ? ` · ${c.numeroContenedor}` : ''}</div>
                      <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{c.custodio ? `${c.custodio.nombre}${c.custodio.cedula ? ` · ${c.custodio.cedula}` : ''}` : '—'}</div>
                      {(c.placa || c.tipoVehiculo) && <div style={{ fontSize: '0.72rem', color: '#718096' }}>{[c.placa, c.tipoVehiculo].filter(Boolean).join(' · ')}</div>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {guia.contactoSitio && (guia.contactoSitio.nombre || guia.contactoSitio.telefono) && (
            <div style={caja}>
              <div style={titulo}>Contacto en sitio</div>
              <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                {guia.contactoSitio.nombre || '—'}{guia.contactoSitio.telefono ? ` · ${guia.contactoSitio.telefono}` : ''}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            <div style={caja}>
              <div style={titulo}>Salida</div>
              <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>{[custodia.ciudadSalida, custodia.direccionSalida].filter(Boolean).join(' · ') || '—'}</div>
              <div style={{ fontSize: '0.78rem', color: '#718096' }}>{formatFechaHora(custodia.fechaHoraSalida)}</div>
            </div>
            <div style={caja}>
              <div style={titulo}>Llegada</div>
              <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>{[custodia.ciudadLlegada, custodia.direccionLlegada].filter(Boolean).join(' · ') || 'Por definir'}</div>
              <div style={{ fontSize: '0.78rem', color: '#718096' }}>{formatFechaHora(custodia.fechaHoraLlegada)}</div>
            </div>
          </div>

          {contenedores.length > 0 && (
            <div style={{ padding: 12, background: '#eff6ff', borderRadius: 10, border: '1px solid #3b82f640' }}>
              <div style={titulo}>Contenedores</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
                {contenedores.map((c, i) => (
                  <div key={i} style={{ padding: 10, background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.88rem', marginBottom: 6 }}>{i + 1}. {c.numero}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <Dato etiqueta="Guía" valor={c.guia} />
                      <Dato etiqueta="Lote" valor={c.lote} />
                      <Dato etiqueta="Chofer del cabezal" valor={[c.choferNombre, c.choferCedula].filter(Boolean).join(' · ')} />
                      <Dato etiqueta="Placa del cabezal" valor={c.placaCabezal} mono />
                    </div>
                    <Campos lista={listarCampos(c.campos, etiquetas)} />
                    {custodia.tipoCustodia === 'PUERTO' && (
                      <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed #e2e8f0' }} data-testid={`sellos-contenedor-${i}`}>
                        <div style={{ ...titulo, marginBottom: 4 }}>Sellos ({agrupados.porContenedor[i]?.length ?? 0})</div>
                        {(agrupados.porContenedor[i]?.length ?? 0) > 0
                          ? <SellosCards sellos={agrupados.porContenedor[i]} />
                          : <div style={{ fontSize: '0.82rem', color: '#a0aec0' }}>Sin sellos registrados.</div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {agrupados.sinAsignar.length > 0 && (
                <div style={{ marginTop: 10, padding: 10, background: '#fffaf0', borderRadius: 8, border: '1px solid #fbd38d' }} data-testid="sellos-sin-contenedor">
                  <div style={{ ...titulo, color: '#975a16' }}>Sellos sin contenedor asignado ({agrupados.sinAsignar.length})</div>
                  <p style={{ fontSize: '0.76rem', color: '#718096', margin: '0 0 6px' }}>Se anotaron antes de que cada sello fuera de un contenedor. Asígnalos al editar el viaje.</p>
                  <SellosCards sellos={agrupados.sinAsignar} />
                </div>
              )}
            </div>
          )}

          {contenedoresViejos.length > 0 && (
            <div style={{ padding: 12, background: '#eff6ff', borderRadius: 10, border: '1px solid #3b82f640' }}>
              <div style={titulo}>Contenedores</div>
              <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{contenedoresViejos.join(', ')}</div>
            </div>
          )}

          {(guia.furgon || haciendas.length > 0 || haciendaVieja) && (
            <div style={{ padding: 12, background: '#fefce8', borderRadius: 10, border: '1px solid #eab30840' }}>
              {guia.furgon && (guia.furgon.placa || guia.furgon.choferNombre) && (
                <div style={{ marginBottom: 10 }}>
                  <div style={titulo}>Furgón</div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                    <Dato etiqueta="Placa" valor={guia.furgon.placa} mono />
                    <Dato etiqueta="Chofer" valor={guia.furgon.choferNombre} />
                    <Dato etiqueta="Cédula" valor={guia.furgon.choferCedula} />
                  </div>
                </div>
              )}
              <div style={titulo}>Haciendas</div>
              {haciendas.map((h, i) => (
                <div key={i} style={{ padding: 10, background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0', marginBottom: 8 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                    <Dato etiqueta={`Hacienda ${i + 1}`} valor={h.nombre} />
                    <Dato etiqueta="Guía" valor={h.guia} />
                    <Dato etiqueta="Sacos" valor={h.sacos} />
                  </div>
                  <Campos lista={listarCampos(h.campos, etiquetas)} />
                </div>
              ))}
              {haciendaVieja && (
                <div style={{ fontSize: '0.9rem', fontWeight: 600 }}>{custodia.nombreHacienda} — {custodia.cantidadSacos} sacos</div>
              )}
            </div>
          )}

          {ruta && (
            <div style={caja}>
              <div style={titulo}>Ruta: {ruta.nombre}{ruta.minutosTotal ? ` · ${ruta.minutosTotal} min en total` : ''}</div>
              {(ruta.origen || ruta.destino) && <div style={{ fontSize: '0.82rem', color: '#4a5568', marginBottom: 6 }}>{ruta.origen || '—'} ➔ {ruta.destino || '—'}</div>}
              {ruta.puntos?.length > 0 && (
                <ol style={{ margin: 0, paddingLeft: 20, fontSize: '0.84rem', lineHeight: 1.6 }}>
                  {ruta.puntos.map((p: any) => (
                    <li key={p.id}>{p.nombre}{p.minutosDesdeAnterior ? <span style={{ color: '#718096' }}> · {p.minutosDesdeAnterior} min desde el anterior</span> : null}</li>
                  ))}
                </ol>
              )}
            </div>
          )}

          {generales.length > 0 && (
            <div style={caja}>
              <div style={titulo}>Otros datos de la guía</div>
              <Campos lista={generales} />
            </div>
          )}

          {custodia.observaciones && (
            <div style={caja}>
              <div style={titulo}>Observaciones</div>
              <div style={{ fontSize: '0.85rem', whiteSpace: 'pre-wrap' }}>{custodia.observaciones}</div>
            </div>
          )}

          {/* Fase 2: novedades para cobrar (sin montos), en cualquier estado del viaje. */}
          <CobroHechosSeccion custodiaId={custodia.id} puedeEditar={puedeEnviar && custodia.estado !== 'ANULADO'} abrirNueva={nuevaNovedad} />

          <RecorridoCampo custodiaId={custodia.id} estado={custodia.estado} esperaCampo={custodia.estado !== 'LLEGO'} onObservaciones={setObservaciones} onSellos={setSellos} sinFirmaMotivo={custodia.estado !== 'ANULADO' ? custodia.cierreSinFirmaMotivo : null} />

          <div style={{ fontSize: '0.72rem', color: '#718096', textAlign: 'right' }}>
            Registrado: {formatFecha(custodia.createdAt)}
          </div>
        </div>
      </div>

      {verTrazabilidad && <TrazabilidadModal custodiaId={custodia.id} numeroGuia={custodia.numeroGuia} onClose={() => setVerTrazabilidad(false)} />}
      {enviando && <EnviarGuiaModal custodia={custodia} observaciones={observaciones.length} onClose={() => setEnviando(false)} />}
    </div>
  );
}

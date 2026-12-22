import { useEffect, useRef, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import ErrorBanner from '../../common/ErrorBanner';
import FotosViaje from './FotosViaje';
import PortalMapa from './PortalMapa';
import {
  getPdfViajePortal, getViajePortal, mensajePortal, mensajePortalBlob,
} from '../../../services/custodiaPortal.service';
import { fechaHoraEC } from '../../../utils/formatoCampo';
import {
  ETIQUETA_TIPO_PORTAL, abrirBlobEnPestana, descargarBlob, estadoPortal,
} from './comun';
import { useAhoraMinuto } from '../../../utils/estadoViaje';
import type { ViajePortalDetalle, ViajePortalLista } from '../../../types/custodiaPortal';
import '../../../styles/portalCustodias.css';

const nombreArchivo = (prefijo: string, guia: string) => `${prefijo}-${guia.replace(/[^\w.-]+/g, '_')}.pdf`;

function Dato({ etiqueta, valor }: { etiqueta: string; valor: React.ReactNode }) {
  return (
    <div>
      <dt>{etiqueta}</dt>
      <dd>{valor === null || valor === undefined || valor === '' ? <span style={{ color: '#a0aec0' }}>—</span> : valor}</dd>
    </div>
  );
}

/** Un documento PDF del viaje: el botón grande lo abre en una pestaña nueva y el de al lado lo descarga. */
function BotonPdf({ viajeId, tipo, etiqueta, guia, onError }: {
  viajeId: number; tipo: 'guia' | 'trazabilidad'; etiqueta: string; guia: string; onError: (m: string) => void;
}) {
  const [trabajando, setTrabajando] = useState<'abrir' | 'bajar' | null>(null);
  const prefijo = tipo === 'guia' ? 'guia' : 'trazabilidad';

  async function abrir() {
    onError('');
    // La pestaña se abre YA, con el clic de la persona: si se abriera después de esperar al servidor, el navegador la bloquearía.
    const ventana = window.open('', '_blank');
    if (ventana) ventana.document.title = 'Generando el documento…';
    setTrabajando('abrir');
    try {
      const blob = await getPdfViajePortal(viajeId, tipo);
      abrirBlobEnPestana(blob, nombreArchivo(prefijo, guia), ventana);
    } catch (err) {
      ventana?.close();
      onError(await mensajePortalBlob(err, 'No se pudo generar el documento. Inténtalo de nuevo en un momento.'));
    } finally {
      setTrabajando(null);
    }
  }

  async function bajar() {
    onError('');
    setTrabajando('bajar');
    try {
      descargarBlob(await getPdfViajePortal(viajeId, tipo), nombreArchivo(prefijo, guia));
    } catch (err) {
      onError(await mensajePortalBlob(err, 'No se pudo generar el documento. Inténtalo de nuevo en un momento.'));
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <span className="pc-btn-pdf">
      <button type="button" className="btn-secondary" onClick={abrir} disabled={trabajando !== null}>
        <FileText size={15} style={{ verticalAlign: '-3px', marginRight: 6 }} aria-hidden="true" />
        {trabajando === 'abrir' ? 'Generando…' : etiqueta}
      </button>
      <button type="button" className="btn-secondary" onClick={bajar} disabled={trabajando !== null} title={`Descargar: ${etiqueta}`} aria-label={`Descargar: ${etiqueta}`}>
        <Download size={15} aria-hidden="true" />
      </button>
    </span>
  );
}

/**
 * Detalle de un viaje en el portal del cliente: datos, personal, carga, ruta, recorrido, mapa y fotos, con los botones de
 * la guía y del reporte de trazabilidad en PDF. Es solo lectura. Sin cédulas, teléfonos ni nada interno: el servidor ya
 * no los manda.
 */
export default function ViajeDetalleModal({
  viajeId, resumen, ubicacionActual, onClose,
}: {
  viajeId: number;
  resumen?: ViajePortalLista | null;
  ubicacionActual?: { lat: number; lng: number } | null;
  onClose: () => void;
}) {
  const [viaje, setViaje] = useState<ViajePortalDetalle | null>(null);
  const [error, setError] = useState('');
  const [errorPdf, setErrorPdf] = useState('');
  const empezoEnFondo = useRef(false);
  const ahoraMin = useAhoraMinuto();

  useEffect(() => {
    let vigente = true;
    getViajePortal(viajeId)
      .then((v) => { if (vigente) setViaje(v); })
      .catch((err) => { if (vigente) setError(mensajePortal(err, 'No se pudo cargar el viaje. Inténtalo de nuevo.')); });
    return () => { vigente = false; };
  }, [viajeId]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  const base = viaje ?? resumen ?? null;
  const estado = base?.estado ?? '';
  const chip = estadoPortal(estado, base?.fechaHoraSalida, ahoraMin);

  return (
    <div
      className="modal-overlay"
      // Cierra solo si el clic empezó Y terminó en el fondo: arrastrar para seleccionar un texto no debe cerrarla.
      onMouseDown={(e) => { empezoEnFondo.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (empezoEnFondo.current && e.target === e.currentTarget) onClose(); }}
    >
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Detalle del viaje">
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {base ? `Guía ${base.numeroGuia}` : 'Viaje'}
            {estado && <span className="pc-chip-estado" style={{ background: chip.color }}>{chip.texto}</span>}
          </h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          {!viaje && !error && <div style={{ color: '#a0aec0', fontSize: '0.88rem' }}>Cargando el viaje…</div>}
          {viaje && (
            <>
              <div className="pc-detalle-acciones">
                <BotonPdf viajeId={viaje.id} tipo="guia" etiqueta="Guía PDF" guia={viaje.numeroGuia} onError={setErrorPdf} />
                <BotonPdf viajeId={viaje.id} tipo="trazabilidad" etiqueta="Reporte de trazabilidad" guia={viaje.numeroGuia} onError={setErrorPdf} />
              </div>
              <ErrorBanner mensaje={errorPdf} />

              <section className="pc-bloque">
                <h4>Datos del viaje</h4>
                <dl className="pc-datos">
                  <Dato etiqueta="Guía" valor={viaje.numeroGuia} />
                  <Dato etiqueta="Guía del cliente" valor={viaje.numeroGuiaCliente} />
                  <Dato etiqueta="Tipo" valor={ETIQUETA_TIPO_PORTAL[viaje.tipo] ?? viaje.tipo} />
                  <Dato etiqueta="Placa" valor={viaje.placa} />
                  <Dato etiqueta="Salida" valor={viaje.fechaHoraSalida ? fechaHoraEC(viaje.fechaHoraSalida) : null} />
                  <Dato etiqueta="Llegada" valor={viaje.fechaHoraLlegada ? fechaHoraEC(viaje.fechaHoraLlegada) : null} />
                  <Dato etiqueta="Origen" valor={[viaje.ciudadSalida, viaje.direccionSalida].filter(Boolean).join(' · ') || viaje.origen} />
                  <Dato etiqueta="Destino" valor={[viaje.ciudadLlegada, viaje.direccionLlegada].filter(Boolean).join(' · ') || viaje.destino} />
                  <Dato etiqueta="Ruta" valor={viaje.ruta} />
                </dl>
              </section>

              <div className="pc-grid-bloques">
                {viaje.personal.length > 0 && (
                  <section className="pc-bloque">
                    <h4>Personal de custodia</h4>
                    <ul className="pc-lista-simple">
                      {viaje.personal.map((p, i) => <li key={`${p.rol}-${i}`}><strong>{p.nombre}</strong><small>{p.etiqueta}</small></li>)}
                    </ul>
                  </section>
                )}

                <CargaBloque carga={viaje.carga} />

                {viaje.rutaPlaneada && (
                  <section className="pc-bloque">
                    <h4>Ruta planeada{viaje.rutaPlaneada.nombre ? `: ${viaje.rutaPlaneada.nombre}` : ''}</h4>
                    {viaje.rutaPlaneada.puntos.length > 0 ? (
                      <ol className="pc-lista-simple" style={{ paddingLeft: 18, listStyle: 'decimal' }}>
                        {viaje.rutaPlaneada.puntos.map((p, i) => <li key={`${p}-${i}`} style={{ display: 'list-item' }}>{p}</li>)}
                      </ol>
                    ) : <span style={{ color: '#a0aec0', fontSize: '0.86rem' }}>Sin puntos intermedios.</span>}
                  </section>
                )}

                <section className="pc-bloque">
                  <h4>Recorrido</h4>
                  {viaje.recorrido.length > 0 ? (
                    <ul className="pc-linea">
                      {viaje.recorrido.map((h, i) => <li key={`${h.en}-${i}`}><span>{h.etiqueta}</span><time dateTime={h.en}>{fechaHoraEC(h.en)}</time></li>)}
                    </ul>
                  ) : <span style={{ color: '#a0aec0', fontSize: '0.86rem' }}>Todavía no hay hitos registrados.</span>}
                </section>
              </div>

              <section className="pc-bloque">
                <h4>Mapa del recorrido</h4>
                <PortalMapa viajeId={viaje.id} estado={viaje.estado} ubicacionActual={ubicacionActual} chico />
              </section>

              <section className="pc-bloque">
                <h4>Fotos{viaje.fotos > 0 ? ` (${viaje.fotos})` : ''}</h4>
                <FotosViaje viajeId={viaje.id} />
              </section>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}

function CargaBloque({ carga }: { carga: ViajePortalDetalle['carga'] }) {
  const hay = !!carga.nombreHacienda || carga.cantidadSacos !== null || carga.contenedores.length > 0 || carga.haciendas.length > 0 || !!carga.furgon || carga.sellos.length > 0;
  if (!hay) return null;
  return (
    <section className="pc-bloque">
      <h4>Carga</h4>
      <ul className="pc-lista-simple">
        {carga.nombreHacienda && <li><strong>Hacienda:</strong> {carga.nombreHacienda}</li>}
        {carga.cantidadSacos !== null && <li><strong>Sacos:</strong> {carga.cantidadSacos}</li>}
        {carga.haciendas.map((h, i) => (
          <li key={`h${i}`}><strong>{h.nombre}</strong>{h.guia && <small>Guía {h.guia}</small>}{h.sacos !== null && <small>{h.sacos} sacos</small>}</li>
        ))}
        {carga.furgon && <li><strong>Furgón:</strong> {carga.furgon.placa}{carga.furgon.choferNombre && <small>Chofer: {carga.furgon.choferNombre}</small>}</li>}
        {carga.contenedores.map((c, i) => (
          <li key={`c${i}`}>
            <strong>Contenedor {c.numero || i + 1}</strong>
            {c.placaCabezal && <small>Cabezal {c.placaCabezal}</small>}
            {c.choferNombre && <small>Chofer: {c.choferNombre}</small>}
            {c.guia && <small>Guía {c.guia}</small>}
            {c.lote && <small>Lote {c.lote}</small>}
            {carga.sellos.filter((s) => s.contenedor === i).map((s, k) => (
              <small key={`s${k}`}>Sello {s.tipo}{s.numero ? `: ${s.numero}` : ''}</small>
            ))}
          </li>
        ))}
        {/* Sellos viejos que no se pueden ubicar en un contenedor (viaje con varios): no se pierden. */}
        {carga.sellos.filter((s) => s.contenedor === null || s.contenedor >= carga.contenedores.length).map((s, i) => (
          <li key={`s${i}`}>
            <strong>Sello {s.tipo}{s.numero ? ':' : ''}</strong> {s.numero}
            <small>Sin contenedor asignado</small>
          </li>
        ))}
      </ul>
    </section>
  );
}

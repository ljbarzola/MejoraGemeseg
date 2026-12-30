import './hoja-cobro.css';
import { VisorGuia } from './GuiaPreview';
import ClienteFiscalModal from './ClienteFiscalModal';
import FacturaDetalleModal from './FacturaDetalleModal';
import { getCamposClientesContab, getClienteContab, type CampoCliente, type ClienteFiscal } from '../../services/contabilidad.service';
import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronRight, FilePlus2 } from 'lucide-react';
import { ETIQUETA_NOVEDAD_COBRO, UNIDAD_NOVEDAD_COBRO, type NovedadCobro } from '../../services/custodiaCobro.service';
import { borradorDe, pagoDeBorrador, totalBorrador, motivoConBorrador } from './borradorPrecio';
import { getBitacoraCobro, guardarPreciosCobro, type CambioBitacora, type FilaCobro } from '../../services/contabilidad-cobro-viajes.service';
import { fechaHoraEC } from '../../utils/formatoCampo';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import CalculoViajeModal from './CalculoViajeModal';
import { FacturarViajesModal, IVA, NovedadesCobroLista, PrecioCobroModal } from './HojaCobroModales';

const rotulo: React.CSSProperties = { fontSize: '0.72rem', color: '#718096', fontWeight: 700, textTransform: 'uppercase' };
const usd = (n: number | null) => (n === null ? '—' : `$ ${n.toFixed(2)}`);
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
/** «Espera 7 h; 320 km adicionales» → «espera 7 h, 320 km adicionales». */
const textoAdic = (d: string) => d.replace(/; /g, ', ').replace(/^./, (c) => c.toLowerCase());
const FUENTE_CORTA: Record<string, string> = { COTIZACION: 'cotización', CLIENTE: 'último precio', RUTA: 'ruta', COTIZADOR: 'cotizador' };

/** «Espera extra del cliente 7 h · Km adicionales 320 km»: las novedades del mismo tipo se suman en una sola línea. */
function resumenNovedades(lista: NovedadCobro[]): string {
  const porTipo = new Map<NovedadCobro['tipo'], { n: number; suma: number }>();
  for (const x of lista) {
    const t = porTipo.get(x.tipo) ?? { n: 0, suma: 0 };
    porTipo.set(x.tipo, { n: t.n + 1, suma: t.suma + (x.cantidad ?? 0) });
  }
  return [...porTipo].map(([tipo, t]) => {
    const u = UNIDAD_NOVEDAD_COBRO[tipo];
    const nombre = ETIQUETA_NOVEDAD_COBRO[tipo];
    if (u && t.suma > 0) return `${nombre} ${String(Math.round(t.suma * 100) / 100).replace('.', ',')} ${u.corta}`;
    return t.n > 1 ? `${nombre} (${t.n})` : nombre;
  }).join(' · ');
}

/** Una línea de la columna izquierda: nombre a la izquierda, valor a la derecha; si trae detalle, se despliega. */
function Linea({ nombre, valor, aviso, children }: { nombre: string; valor: React.ReactNode; aviso?: boolean; children?: React.ReactNode }) {
  const cuerpo = (
    <>
      <span className="hc-linea-nombre">{nombre}</span>
      <span className={`hc-linea-valor${aviso ? ' hc-linea-aviso' : ''}`}>{valor}</span>
    </>
  );
  if (!children) return <div className="hc-linea">{cuerpo}</div>;
  return (
    <details className="hc-linea hc-linea-plegable">
      <summary>{cuerpo}<ChevronRight size={14} className="hc-linea-flecha" aria-hidden="true" /></summary>
      <div className="hc-linea-detalle">{children}</div>
    </details>
  );
}

/** Lo que hace falta para cobrar un viaje; lo demás (ruta, personal, horarios) ya se ve en la guía de al lado. */
export default function HojaCobroDetalleModal({ fila: f, puedeEscribir, onClose, onCambio }: { fila: FilaCobro; puedeEscribir: boolean; onClose: () => void; onCambio: () => void }) {
  const [bitacora, setBitacora] = useState<CambioBitacora[] | null>(null);
  const [errorBit, setErrorBit] = useState(false);
  const [sub, setSub] = useState<'precio' | 'facturar' | null>(null);
  const [facturaAbierta, setFacturaAbierta] = useState<number | null>(null);
  // La factura recién creada se muestra aunque la lista todavía no se haya recargado.
  const [creada, setCreada] = useState<number | null>(null);
  const [clienteEditado, setClienteEditado] = useState<{ cliente: ClienteFiscal; campos: CampoCliente[] } | null>(null);
  const [errorCliente, setErrorCliente] = useState('');
  // En el celular la guía va debajo y plegada; en la computadora, siempre a la derecha.
  const [celular] = useState(() => window.matchMedia('(max-width: 900px)').matches);
  const [verGuia, setVerGuia] = useState(!celular);
  const [sitioDescarga, setSitioDescarga] = useState<HTMLElement | null>(null);

  const facturaId = f.facturaId ?? creada;
  // La bitácora viene de la más reciente a la más antigua.
  const motivo = bitacora?.find((c) => c.motivo)?.motivo;
  const cliente = f.clienteFacturable;
  const borrador = borradorDe(f);
  const [confirmando, setConfirmando] = useState(false);
  const [verCalculo, setVerCalculo] = useState(false);
  async function confirmarBorrador() {
    if (!borrador || confirmando) return;
    setConfirmando(true);
    setErrorCliente('');
    try {
      await guardarPreciosCobro({ custodiaIds: [f.id], ...pagoDeBorrador(borrador), motivo: motivoConBorrador('', borrador, true) });
      onCambio();
    } catch (e) {
      console.error(e);
      setErrorCliente(mensajeDe(e, 'No se pudo confirmar el precio. Inténtalo de nuevo.'));
    } finally {
      setConfirmando(false);
    }
  }

  // Lo que todavía impide facturar, con el atajo para resolverlo (la firma de la guía es solo un aviso).
  const falta = borrador ? { motivo: 'El precio es un borrador.', accion: 'Confirmar precio', hacer: () => void confirmarBorrador() }
    : !((f.precioBase ?? 0) > 0) ? { motivo: f.precioBase === null ? 'Falta el precio del viaje.' : 'El precio debe ser mayor que $0.', accion: 'Poner precio', hacer: () => setSub('precio') }
    : !cliente ? { motivo: 'Falta elegir a qué cliente se le factura.', accion: 'Elegir cliente', hacer: () => setSub('facturar') }
    : !cliente.identificacion ? { motivo: `A ${cliente.nombre} le falta el RUC o la cédula.`, accion: 'Completar RUC', hacer: () => void completarRuc(cliente.id) }
    // Lo evidente (un número que no tiene ni 10 ni 13 cifras); lo demás lo revisa el servidor al emitir.
    : /^\d+$/.test(cliente.identificacion) && ![10, 13].includes(cliente.identificacion.length) ? { motivo: `El RUC o la cédula de ${cliente.nombre} está incompleto.`, accion: 'Completar RUC', hacer: () => void completarRuc(cliente.id) }
    : null;

  async function completarRuc(id: number) {
    setErrorCliente('');
    try {
      const [c, campos] = await Promise.all([getClienteContab(id), getCamposClientesContab().catch(() => [] as CampoCliente[])]);
      setClienteEditado({ cliente: c, campos });
    } catch (e) {
      console.error(e);
      setErrorCliente(mensajeDe(e, 'No se pudieron abrir los datos del cliente. Inténtalo de nuevo.'));
    }
  }

  useEffect(() => {
    setBitacora(null);
    getBitacoraCobro(f.id).then((b) => { setBitacora(b); setErrorBit(false); }).catch(() => setErrorBit(true));
  }, [f.id, f.precioBase, f.precioExtras, f.precioActualizadoEn]);

  return (
    <>
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal hc-modal" role="dialog" aria-modal="true" aria-labelledby="hc-detalle-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="hc-detalle-titulo">Cobro del viaje {f.numeroGuia}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        <div className="hc-columnas">
        <div className="modal-body hc-datos">
          <div className="hc-bloque">
            <div className="hc-nombre">{cliente ? cliente.nombre : f.cliente}</div>
            <div className="hc-chico">
              {cliente ? (cliente.identificacion ? `RUC o cédula ${cliente.identificacion}` : 'Falta el RUC o la cédula') : 'Sin vincular: se elige al facturar'}
            </div>
            <div className="hc-chico">{f.numeroGuia} · {TIPO_LABEL[f.tipo] ?? f.tipo} · {textoDia(f.fecha)}</div>
          </div>

          <div className="hc-bloque">
            <div className="hc-fila">
              <span style={rotulo}>Cobro</span>
              {puedeEscribir && !facturaId && (
                <button type="button" className="auth-btn hc-ver-detalle" onClick={() => setSub('precio')}>Ver detalle</button>
              )}
            </div>
            {f.total === null || !((f.precioBase ?? 0) > 0) ? borrador ? (
              <>
                <div className="hc-fila hc-total">
                  <span>{usd(totalBorrador(borrador))} <span className="status-badge pc-badge-borrador">Borrador</span></span>
                  <span className="hc-fuente" title={borrador.texto}>{FUENTE_CORTA[borrador.origen] ?? ''}</span>
                </div>
                <div className="hc-chico hc-precio-partes">
                  {borrador.adicionales
                    ? <span>Viaje {usd(borrador.monto)} + Adicionales {usd(borrador.adicionales.monto)} ({textoAdic(borrador.adicionales.detalle)}) · sin IVA</span>
                    : <span>Sin IVA</span>}
                  {borrador.automatico && <button type="button" className="pc-enlace" onClick={() => setVerCalculo(true)}>Ver el cálculo</button>}
                </div>
              </>
            ) : <div className="hc-sin-precio">Sin precio</div> : (
              <>
                <div className="hc-fila"><span>Valor base</span><span>{usd(f.precioBase)}</span></div>
                {f.precioExtras > 0 && <div className="hc-fila"><span className="truncate" title={f.extrasDetalle}>Adicionales{f.extrasDetalle ? ` (${textoAdic(f.extrasDetalle)})` : ''}</span><span>{usd(f.precioExtras)}</span></div>}
                <div className="hc-fila hc-suma"><span>Subtotal</span><span>{usd(f.total)}</span></div>
                <div className="hc-fila"><span>IVA 15 %</span><span>{usd(Math.round(f.total * IVA * 100) / 100)}</span></div>
                <div className="hc-fila hc-total"><span>Total</span><span>{usd(Math.round(f.total * (1 + IVA) * 100) / 100)}</span></div>
                {f.cotizadorGuardado?.entrada && <button type="button" className="pc-enlace hc-enlace-calculo" onClick={() => setVerCalculo(true)}>Ver el cálculo</button>}
              </>
            )}
          </div>

          <div className="hc-lineas">
            {(f.novedades.length > 0 || f.observacionesOperaciones) && (
              <Linea nombre="Novedades" valor={f.novedades.length ? resumenNovedades(f.novedades) : 'Nota de Operaciones'}>
                {f.novedades.length > 0 && <NovedadesCobroLista f={f} compacta />}
                {f.observacionesOperaciones && <div className="hc-chico" style={{ whiteSpace: 'pre-wrap' }}>{f.observacionesOperaciones}</div>}
              </Linea>
            )}
            {!!f.delCampo?.length && (
              <Linea nombre="Avisos del custodio" valor={`${f.delCampo.length} desde el celular`}>
                {f.delCampo.map((c, i) => (
                  <div key={i} className="hc-chico"><strong>{c.tipo}</strong> · {new Date(c.ocurridoEn).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' })}{c.texto ? `: ${c.texto}` : ''}</div>
                ))}
                <div className="hc-chico">Solo informativo: no cambia el precio.</div>
              </Linea>
            )}
            {f.esperaOrigen === 'CALCULADA' && (f.esperaHoras ?? 0) > 0 && (
              <Linea nombre="Retraso en la salida" valor={`${(f.esperaHoras ?? 0).toFixed(2).replace('.', ',')} h`} />
            )}
            <Linea nombre="Guía firmada" valor={f.firmada ? 'Sí' : 'Falta · no impide cobrar'} aviso={!f.firmada} />
            <Linea nombre="Factura" valor={f.facturaNumero ?? (facturaId ? 'En borrador' : 'Sin facturar')} />
            <Linea nombre="Cambios de precio" valor={bitacora ? (bitacora.length ? `${bitacora.length} ${bitacora.length === 1 ? 'cambio' : 'cambios'}` : 'Ninguno') : errorBit ? 'No se pudo cargar' : 'Cargando…'}>
              {errorBit && <div style={{ fontSize: '0.84rem', color: '#c53030' }}>No se pudo cargar la bitácora. Cierra y vuelve a abrir.</div>}
              {bitacora && bitacora.length === 0 && <div style={{ fontSize: '0.84rem', color: '#718096' }}>Todavía no hay cambios de precio registrados.</div>}
              {motivo && <div className="hc-chico">Último motivo: {motivo}</div>}
              {bitacora && bitacora.length > 0 && (
                <table className="tasks-table tabla-compacta" style={{ tableLayout: 'fixed', width: '100%' }}>
                  <thead><tr><th style={{ width: 120 }}>Cuándo</th><th style={{ width: 130 }}>Quién</th><th style={{ width: 120 }}>Qué</th><th style={{ width: 190 }}>De → a</th><th>Motivo</th></tr></thead>
                  <tbody>
                    {bitacora.map((c) => (
                      <tr key={c.id}>
                        <td>{fechaHoraEC(c.creadaEn)}</td>
                        <td><span className="truncate" title={c.userNombre}>{c.userNombre}</span></td>
                        <td>{c.campo}</td>
                        <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}><span title={`${c.anterior || '—'} → ${c.nuevo || '—'}`}>{c.anterior || '—'} → {c.nuevo || '—'}</span></td>
                        <td style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{c.motivo || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Linea>
          </div>
        </div>

        <section className="hc-guia" aria-label="Guía del viaje">
          {celular && (
            <button type="button" className="btn-secondary hc-guia-plegar" aria-expanded={verGuia} onClick={() => setVerGuia((x) => !x)}>
              {verGuia ? 'Ocultar la guía' : 'Ver la guía'}
            </button>
          )}
          {verGuia && <VisorGuia custodiaId={f.id} numero={f.numeroGuia} botonEn={sitioDescarga} />}
        </section>
        </div>
        <div className="modal-actions hc-pie">
          {errorCliente && <span role="alert" className="hc-motivo" style={{ color: '#c53030' }}>{errorCliente}</span>}
          {facturaId ? (
            <>
              <span className="hc-motivo" style={{ color: '#2f855a', fontWeight: 700 }}>
                <CheckCircle2 size={16} aria-hidden="true" /> Facturado · {f.facturaNumero ? `Factura ${f.facturaNumero}` : 'Factura en borrador'}
              </span>
              <span ref={setSitioDescarga} className="hc-descarga" />
              <button type="button" className="auth-btn" onClick={() => setFacturaAbierta(facturaId)}>Ver la factura</button>
            </>
          ) : puedeEscribir && (
            <>
              {falta ? (
                <>
                  <span className="hc-motivo">{falta.motivo}</span>
                  <span ref={setSitioDescarga} className="hc-descarga" />
                  <button type="button" className="auth-btn" onClick={falta.hacer} disabled={confirmando}>{falta.accion}</button>
                </>
              ) : (
                <>
                <span ref={setSitioDescarga} className="hc-descarga" />
                <button type="button" className="auth-btn" onClick={() => setSub('facturar')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <FilePlus2 size={16} /> Facturar este viaje
                </button>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
    {verCalculo && (
      <CalculoViajeModal numeroGuia={f.numeroGuia} onClose={() => setVerCalculo(false)}
        listo={borrador?.automatico ? { calculo: { ...borrador.automatico, precioSinIva: totalBorrador(borrador) }, viaje: borrador.automatico.viaje } : null}
        notas={borrador?.automatico?.notas} entrada={borrador ? null : f.cotizadorGuardado?.entrada ?? null} />
    )}
    {sub === 'precio' && <PrecioCobroModal viajes={[f]} onClose={() => setSub(null)} onGuardado={() => { setSub(null); onCambio(); }} />}
    {sub === 'facturar' && (
      <FacturarViajesModal viajes={[f]} onClose={() => setSub(null)} onVinculado={onCambio}
        onCreada={(id) => { setSub(null); setCreada(id); onCambio(); }} />
    )}
    {clienteEditado && (
      <ClienteFiscalModal cliente={clienteEditado.cliente} campos={clienteEditado.campos} onClose={() => setClienteEditado(null)}
        onSaved={() => { setClienteEditado(null); onCambio(); }} />
    )}
    {facturaAbierta !== null && (
      <FacturaDetalleModal facturaId={facturaAbierta} puedeEscribir={puedeEscribir} onClose={() => setFacturaAbierta(null)}
        onCambio={() => { setCreada(null); onCambio(); }} />
    )}
    </>
  );
}

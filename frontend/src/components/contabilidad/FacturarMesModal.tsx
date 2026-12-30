import { useCallback, useEffect, useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import FormModal from '../common/FormModal';
import ClienteFiscalModal from './ClienteFiscalModal';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import {
  generarFacturasMes, getCamposClientesContab, getClienteContab, getPropuestaMes,
  type CampoCliente, type ClienteFiscal, type ClientePropuesta, type ContratoPropuesta, type GenerarMesResultado, type PropuestaMes,
} from '../../services/contabilidad.service';
import { ESTADO_FACTURA_LABEL, hoyIso, mensajeDe, plural } from '../../utils/facturacion';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const IVA = 0.15;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Los últimos 12 meses (el actual primero). */
function ultimosMeses(): string[] {
  const [y, m] = hoyIso().split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(y, m - 1 - i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

type EstadoFila = 'PARA_FACTURAR' | 'YA_FACTURADO' | 'QUITADO' | 'SIN_IDENTIFICACION' | 'SIN_VALOR';
const ESTADO_LABEL: Record<EstadoFila, string> = { PARA_FACTURAR: 'Se factura', QUITADO: 'Quitado', YA_FACTURADO: 'Ya facturado', SIN_IDENTIFICACION: 'Sin RUC o cédula', SIN_VALOR: 'Falta el valor' };
/** Sin RUC o falta el valor: ámbar (se resuelve aquí mismo). */
const PENDIENTE = (e: EstadoFila) => e === 'SIN_IDENTIFICACION' || e === 'SIN_VALOR';
/** Una factura sin identificación no sirve para el SRI: ese cliente sale desmarcado y no se puede marcar hasta completarla. */
const AVISO_SIN_IDENTIFICACION = 'Falta RUC o cédula: usa «Completar RUC»';
const sinIdentificacion = (c: ClientePropuesta) => !(c.identificacion ?? '').trim();

/**
 * «Facturar el mes»: propone un borrador por cliente con los contratos de servicio vigentes del mes. Se revisa en una
 * tabla: se puede quitar un cliente, ajustar el valor de cada contrato (solo para esta factura; el contrato no cambia),
 * escribir el de los que no tienen valor mensual y completar el RUC sin salir de la ventana. Crea BORRADORES (nada se emite ni se manda al SRI) y no repite a quien ya tiene factura del mes.
 */
export default function FacturarMesModal({
  mesInicial, onClose, onCreado,
}: {
  mesInicial?: string;
  onClose: () => void;
  /** Se llama al cerrar después de haber creado borradores, para recargar las listas. */
  onCreado: () => void;
}) {
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useState(mesInicial && meses.includes(mesInicial) ? mesInicial : meses[0]);
  const [propuesta, setPropuesta] = useState<PropuestaMes | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const { activos, ids: marcadas } = useEmpresasContab();
  // Empresa de cada cliente: la propuesta por sus contratos; si no hay, la única marcada en el filtro; si no, se elige.
  const [empresas, setEmpresas] = useState<Record<number, number | null>>({});
  const [quitados, setQuitados] = useState<Set<number>>(new Set());
  const [valores, setValores] = useState<Record<number, string>>({});
  const [creando, setCreando] = useState(false);
  const [resultado, setResultado] = useState<GenerarMesResultado | null>(null);
  // Ficha de facturación abierta encima de esta ventana (para completar el RUC sin salir).
  const [ficha, setFicha] = useState<{ cliente: ClienteFiscal; campos: CampoCliente[] } | null>(null);

  /** `conservar`: refresca tras corregir un cliente sin perder lo que la persona ya quitó, escribió o eligió. */
  const cargar = useCallback((conservar = false) => {
    if (!conservar) setCargando(true);
    setError('');
    getPropuestaMes(mes)
      .then((p) => {
        setPropuesta(p);
        if (!conservar) setQuitados(new Set());
        const v: Record<number, string> = {};
        const e: Record<number, number | null> = {};
        const unica = marcadas.length === 1 ? marcadas[0] : activos.length === 1 ? activos[0].id : null;
        for (const c of p.clientes) {
          for (const k of c.contratos) v[k.agreementId] = k.valorMensual > 0 ? String(k.valorMensual) : '';
          e[c.salesClientId] = c.emisorSugeridoId ?? unica;
        }
        setValores((antes) => (conservar ? { ...v, ...antes } : v));
        setEmpresas((antes) => (conservar ? { ...e, ...antes } : e));
      })
      .catch((e) => { setPropuesta(null); setError(mensajeDe(e, 'No se pudo preparar la facturación del mes. Inténtalo de nuevo.')); })
      .finally(() => setCargando(false));
  }, [mes]);
  useEffect(() => { cargar(); }, [cargar]);

  // Un contrato sin valor mensual entra solo si se le escribe el de este mes.
  const incluidos = useCallback((c: ClientePropuesta): ContratoPropuesta[] =>
    c.contratos.filter((k) => k.valorMensual > 0 || (valores[k.agreementId] ?? '').trim() !== ''), [valores]);

  const estadoDe = useCallback((c: ClientePropuesta): EstadoFila =>
    c.contratos.length === 0 ? 'YA_FACTURADO' : sinIdentificacion(c) ? 'SIN_IDENTIFICACION' : quitados.has(c.salesClientId) ? 'QUITADO' : incluidos(c).length === 0 ? 'SIN_VALOR' : 'PARA_FACTURAR', [quitados, incluidos]);

  async function abrirFicha(id: number) {
    setError('');
    try {
      const [cliente, campos] = await Promise.all([
        getClienteContab(id),
        getCamposClientesContab().catch((e) => { console.error(e); return [] as CampoCliente[]; }),
      ]);
      setFicha({ cliente, campos });
    } catch (e) {
      console.error(e);
      setError(mensajeDe(e, 'No se pudieron abrir los datos del cliente. Inténtalo de nuevo.'));
    }
  }

  const valorDe = (id: number) => Number(valores[id]);
  const subtotalDe = (c: ClientePropuesta) => r2(c.contratos.reduce((s, k) => s + (valorDe(k.agreementId) > 0 ? valorDe(k.agreementId) : 0), 0));
  const hayValorMalo = (c: ClientePropuesta) => incluidos(c).some((k) => !(valorDe(k.agreementId) > 0));

  const filasBase = propuesta?.clientes ?? [];
  const cf = useColumnFilters<ClientePropuesta>(filasBase, [
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (c) => c.clienteNombre },
    { key: 'contratos', etiqueta: 'Contratos', tipo: 'texto', getValue: (c) => c.contratos.map((k) => k.titulo || k.servicios.join(' ')).join(' ') },
    { key: 'subtotal', etiqueta: 'Subtotal', tipo: 'numero', getValue: (c) => subtotalDe(c), formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', etiquetasConocidas: ESTADO_LABEL, getValues: (c) => ({ valor: estadoDe(c), etiqueta: ESTADO_LABEL[estadoDe(c)] }) },
  ], { recordar: false });

  const aFacturar = cf.filas.filter((c) => estadoDe(c) === 'PARA_FACTURAR');
  const sinEmpresa = aFacturar.filter((c) => !empresas[c.salesClientId]);
  const subtotal = r2(aFacturar.reduce((s, c) => s + subtotalDe(c), 0));
  const iva = r2(subtotal * IVA);
  const hayMalos = aFacturar.some(hayValorMalo);

  const alternar = (id: number) => setQuitados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function crear() {
    if (!aFacturar.length) { setError('No hay ningún cliente marcado para facturar.'); return; }
    if (hayMalos) { setError('Revisa los valores en rojo: deben ser mayores que cero.'); return; }
    if (sinEmpresa.length) { setError(`Elige la empresa que factura de cada cliente marcado (falta en ${sinEmpresa.length}).`); return; }
    setCreando(true);
    setError('');
    try {
      const r = await generarFacturasMes(mes, aFacturar.map((c) => ({
        salesClientId: c.salesClientId,
        emisorId: empresas[c.salesClientId] as number,
        contratos: incluidos(c).map((k) => ({ agreementId: k.agreementId, valor: valorDe(k.agreementId) })),
      })));
      setResultado(r);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudieron crear los borradores. Inténtalo de nuevo.'));
    } finally {
      setCreando(false);
    }
  }

  if (resultado) {
    return (
      <div className="modal-overlay" onClick={() => { onCreado(); onClose(); }}>
        <div className="modal modal-ventas-md" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header"><h3>Facturación de {nombreMes(resultado.mes)}</h3></div>
          <div className="modal-body">
            <p style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: resultado.creadas.length ? '#2f855a' : '#b7791f' }}>
              {resultado.creadas.length ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
              {resultado.creadas.length} {plural(resultado.creadas.length, 'borrador')} {plural(resultado.creadas.length, 'creado')} por {dinero(r2(resultado.creadas.reduce((s, c) => s + c.total, 0)))} con IVA.
            </p>
            <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>
              Quedan en «Facturas» como borrador. Revísalos y emítelos uno por uno cuando estén listos; no se envió nada al cliente ni al SRI.
            </p>
            {resultado.omitidas.length > 0 && (
              <div className="dash-aviso" role="status">
                <span>
                  <strong>No se crearon {resultado.omitidas.length}:</strong>{' '}
                  {resultado.omitidas.map((o) => `${o.clienteNombre || `cliente ${o.salesClientId}`} (${o.motivo})`).join('; ')}
                </span>
              </div>
            )}
          </div>
          <div className="modal-actions">
            <button type="button" className="auth-btn" onClick={() => { onCreado(); onClose(); }}>Listo</button>
          </div>
        </div>
      </div>
    );
  }

  const total = r2(subtotal + iva);
  const hayContratosSinValor = filasBase.some((c) => c.contratos.some((k) => !(k.valorMensual > 0)));
  return (
    <>
    <FormModal avisarAlDescartar
      title="Facturar el mes"
      descripcion="Propone una factura por cliente con sus contratos de servicio vigentes. Revisa, quita o ajusta los valores y confirma: se crean como borrador."
      onClose={onClose}
      onSubmit={crear}
      submitLabel={`Crear ${aFacturar.length} ${plural(aFacturar.length, 'borrador')}`}
      saving={creando}
      error={error}
      tamano="lg"
      faltan={!cargando && aFacturar.length === 0 ? [{ id: 'fm-mes', etiqueta: 'Marcar al menos un cliente' }] : []}
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="form-group" style={{ margin: 0, minWidth: 200 }}>
          <label htmlFor="fm-mes">Mes a facturar</label>
          <SelectPropio id="fm-mes" value={mes} onChange={(e) => setMes(e.target.value)} disabled={creando}>
            {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
          </SelectPropio>
        </div>
        <p style={{ margin: 0, flex: 1, minWidth: 220, fontSize: 12.5, color: '#718096' }}>
          El valor mensual se toma de cada contrato <strong>antes de IVA</strong> y se suma el 15 %. Lo que cambies aquí vale solo para esta factura.
        </p>
        <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
      </div>
      <ChipsFiltros cf={cf} />

      {cargando ? (
        <div className="loading-state">Preparando la propuesta...</div>
      ) : !propuesta || propuesta.clientes.length === 0 ? (
        <div className="empty-state"><div>No hay contratos de servicio vigentes en {nombreMes(mes)}.</div></div>
      ) : (
        <>
          {propuesta.clientes.length > 0 && (
            <div className="tasks-table-wrapper" style={{ maxHeight: 'max(260px, calc(100vh - 360px))', overflow: 'auto' }}>
              <table className="tasks-table tabla-compacta">
                <thead>
                  <tr>
                    <th style={{ width: 40 }}><span className="visually-hidden">Incluir</span></th>
                    <th>Cliente <ColumnFilter cf={cf} col="cliente" orden={cf.ordenDe('cliente')} /></th>
                    <th>Contratos y valor antes de IVA <ColumnFilter cf={cf} col="contratos" orden={cf.ordenDe('contratos')} /></th>
                    <th style={{ textAlign: 'right' }}>Subtotal <ColumnFilter cf={cf} col="subtotal" orden={cf.ordenDe('subtotal')} /></th>
                    <th style={{ textAlign: 'right' }}>Con IVA</th>
                    <th style={{ minWidth: 110 }}>Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                  </tr>
                </thead>
                <tbody>
                  {cf.filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay clientes que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
                  {cf.filas.map((c) => {
                    const est = estadoDe(c);
                    const apagado = est !== 'PARA_FACTURAR';
                    const sub = subtotalDe(c);
                    return (
                      <tr key={c.salesClientId} style={apagado && !PENDIENTE(est) ? { opacity: 0.6 } : undefined}>
                        <td>
                          <input
                            type="checkbox" checked={est === 'PARA_FACTURAR'} disabled={est === 'YA_FACTURADO' || PENDIENTE(est) || creando}
                            title={est === 'SIN_IDENTIFICACION' ? AVISO_SIN_IDENTIFICACION : undefined}
                            onChange={() => alternar(c.salesClientId)} aria-label={`Facturar a ${c.clienteNombre}`}
                          />
                        </td>
                        <td style={{ minWidth: 150 }}>
                          <span style={{ fontWeight: 600 }}>{c.clienteNombre}</span>
                          {[...new Set(c.avisos.filter((a) => !/^Falta (el )?RUC/i.test(a)))].map((a) => (
                            <div key={a} style={{ fontSize: 11.5, color: '#b7791f' }}><AlertTriangle size={11} style={{ verticalAlign: -1 }} /> {a}</div>
                          ))}
                          {c.contratos.length > 0 && c.avisos.length > 0 && (
                            <button type="button" className="btn-secondary" disabled={creando} onClick={() => abrirFicha(c.salesClientId)}
                              style={{ display: 'block', marginTop: 6, padding: '3px 10px', fontSize: 12 }}>
                              {sinIdentificacion(c) ? 'Completar RUC' : 'Corregir datos'}
                            </button>
                          )}
                          {c.contratos.length > 0 && (
                            <SelectPropio
                              value={empresas[c.salesClientId] ?? ''} disabled={(apagado && est !== 'SIN_VALOR') || creando} aria-label={`Empresa que factura a ${c.clienteNombre}`}
                              title="Empresa que factura a este cliente"
                              onChange={(e) => setEmpresas((m) => ({ ...m, [c.salesClientId]: e.target.value ? Number(e.target.value) : null }))}
                              style={{ width: '100%', marginTop: 6, borderColor: !apagado && !empresas[c.salesClientId] ? '#c53030' : undefined }}
                            >
                              <option value="">Empresa…</option>
                              {activos.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
                            </SelectPropio>
                          )}
                        </td>
                        <td style={{ minWidth: 210 }}>
                          {c.contratos.map((k) => {
                            const sinMensual = !(k.valorMensual > 0);
                            const escrito = (valores[k.agreementId] ?? '').trim() !== '';
                            const malo = (escrito || !sinMensual) && !(valorDe(k.agreementId) > 0);
                            const bloqueado = (apagado && est !== 'SIN_VALOR') || creando;
                            return (
                              <div key={k.agreementId} style={{ padding: '2px 0' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span className="truncate" style={{ flex: 1, minWidth: 0 }} title={k.servicios.join(', ')}>{k.titulo || k.servicios.join(', ') || `Contrato #${k.agreementId}`}</span>
                                <input
                                  type="number" min={0} step="0.01" value={valores[k.agreementId] ?? ''} disabled={bloqueado}
                                  onChange={(e) => setValores((v) => ({ ...v, [k.agreementId]: e.target.value }))}
                                  aria-label={`Valor de ${k.titulo || `contrato ${k.agreementId}`} antes de IVA`}
                                  style={{ width: 112, height: 32, padding: '4px 8px', fontSize: 13, textAlign: 'right', fontFamily: 'monospace', ...(malo && !bloqueado ? { borderColor: '#c53030', background: '#fff5f5' } : {}) }}
                                />
                              </div>
                              {sinMensual && <div style={{ fontSize: 11.5, color: '#b7791f' }}>Este contrato no tiene valor mensual: escribe el de este mes</div>}
                              </div>
                            );
                          })}
                          {c.yaFacturados.length > 0 && (
                            <div style={{ fontSize: 11.5, color: '#718096' }}>
                              {c.contratos.length === 0 ? 'Ya tiene factura de este mes' : 'Otros contratos ya facturados este mes'}:{' '}
                              {c.yaFacturados.map((y) => `${y.numero ?? ESTADO_FACTURA_LABEL[y.estado as keyof typeof ESTADO_FACTURA_LABEL] ?? y.estado}`).join(', ')}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{c.contratos.length ? dinero(sub) : '—'}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{c.contratos.length ? dinero(r2(sub * (1 + IVA))) : '—'}</td>
                        <td style={{ minWidth: 110, maxWidth: 140 }}>
                          <span className="status-badge" style={{ whiteSpace: 'normal', display: 'inline-block', lineHeight: 1.25, background: est === 'PARA_FACTURAR' ? '#2f855a1f' : PENDIENTE(est) ? '#b7791f1f' : '#71809622', color: est === 'PARA_FACTURAR' ? '#2f855a' : PENDIENTE(est) ? '#b7791f' : '#4a5568' }}>{ESTADO_LABEL[est]}</span>
                        
                          {!apagado && hayValorMalo(c) && <div style={{ fontSize: 11.5, marginTop: 4, color: '#c53030' }}>El valor debe ser mayor que cero</div>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p style={{ margin: 0, fontSize: 13, color: '#4a5568' }}>
            <strong>{aFacturar.length}</strong> {plural(aFacturar.length, 'borrador')}: subtotal <strong>{dinero(subtotal)}</strong> + IVA {dinero(iva)} = <strong>{dinero(total)}</strong>.
          </p>
          {hayContratosSinValor && (
            <p style={{ margin: 0, fontSize: 12.5, color: '#718096' }}>Los contratos sin valor mensual entran solo si escribes el valor de este mes.</p>
          )}
        </>
      )}
    </FormModal>
    {ficha && (
      <ClienteFiscalModal cliente={ficha.cliente} campos={ficha.campos} onClose={() => setFicha(null)}
        onSaved={() => { setFicha(null); cargar(true); }} />
    )}
    </>
  );
}

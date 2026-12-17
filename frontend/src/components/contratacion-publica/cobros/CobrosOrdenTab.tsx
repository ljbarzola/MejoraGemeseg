import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import TablaFiltrable, { type ColumnaTabla } from '../TablaFiltrable';
import { dinero } from '../../ventas/dashboard/DashboardBits';
import { filtroDeValores } from '../../../utils/columnFilters';
import { getCobrosDeOrden, type CobrosDeOrden, type MesCobro } from '../../../services/contratacion-publica.service';
import CurMesModal from './CurMesModal';
import { ESTADOS_ORDEN, ETIQUETA_ESTADO, EstadoMes, diasTxt, fechaDDMMAAAA } from './cobrosComun';

/**
 * Pestaña «Cobros» de la ficha de la orden: mes a mes, desde el inicio hasta el mes actual, con la factura (la emite Contabilidad),
 * el CUR (lo registra Contratación Pública aquí) y el pago (sale del cobro que Contabilidad registra sobre la factura: no se edita
 * aquí). Un enlace del Dashboard puede traerla ya filtrada (`?paso=SIN_CUR&mes=2026-11`).
 */
export default function CobrosOrdenTab({ contratoId, puedeEscribir }: { contratoId: number; puedeEscribir: boolean }) {
  const [datos, setDatos] = useState<CobrosDeOrden | null>(null);
  const [error, setError] = useState('');
  const [editando, setEditando] = useState<MesCobro | null>(null);
  const [params] = useSearchParams();
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    setDatos(null);
    getCobrosDeOrden(contratoId)
      .then((d) => { if (vivo) { setDatos(d); setError(''); } })
      .catch((e) => { if (vivo) setError(e?.response?.data?.message || 'No se pudieron cargar los cobros de esta orden. Inténtalo de nuevo.'); });
    return () => { vivo = false; };
  }, [contratoId]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // Del más reciente al más antiguo: lo que importa está arriba.
  const filas = useMemo(() => (datos ? [...datos.meses].reverse() : []), [datos]);
  const inicial = useMemo(() => {
    const paso = params.get('paso');
    const mes = params.get('mes');
    const f: Record<string, ReturnType<typeof filtroDeValores>> = {};
    if (paso && (ESTADOS_ORDEN as string[]).includes(paso)) f.estado = filtroDeValores([paso]);
    if (mes) f.mes = filtroDeValores([mes]);
    return Object.keys(f).length ? f : undefined;
    // Solo cuenta al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const columnas: ColumnaTabla<MesCobro>[] = [
    { key: 'mes', etiqueta: 'Mes', filtro: { tipo: 'valores', getValues: (m) => ({ valor: m.mes, etiqueta: m.etiqueta }), orden: filas.map((m) => m.mes) },
      celda: (m) => <span style={{ whiteSpace: 'nowrap' }}><strong>{m.etiqueta}</strong>{m.enCurso && <small style={{ color: '#718096' }}> · en curso</small>}</span> },
    { key: 'factura', etiqueta: 'Factura', filtro: { tipo: 'texto', getValue: (m) => m.factura?.numeros.join(' ') ?? '' },
      celda: (m) => (m.factura
        ? (m.factura.emitidas > 0
          ? <span title={m.factura.numeros.join(', ')}>{m.factura.numeros[0]}{m.factura.numeros.length > 1 ? ` +${m.factura.numeros.length - 1}` : ''}<small style={{ display: 'block', color: '#718096' }}>{dinero(m.factura.total)} · emitida {fechaDDMMAAAA(m.factura.fechaEmision)}</small></span>
          : <span style={{ color: '#975a16' }}>En borrador</span>)
        : <span style={{ color: '#a0aec0' }}>—</span>), ancho: 190 },
    { key: 'cur', etiqueta: 'CUR', filtro: { tipo: 'texto', getValue: (m) => (m.cur ? `${m.cur.numero ?? ''} ${m.cur.porConfirmar ? 'por confirmar' : ''}` : '') },
      celda: (m) => (
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {m.cur ? (
            m.cur.porConfirmar
              ? (
                <span>
                  {m.cur.numero && <span>{m.cur.numero}{m.cur.fecha && <small style={{ display: 'block', color: '#718096' }}>{fechaDDMMAAAA(m.cur.fecha)}</small>}</span>}
                  <span className="status-badge" style={{ background: '#fffaf0', color: '#b7791f', textTransform: 'none', letterSpacing: 0, display: 'inline-block' }} title="Se sabe que el CUR existe, pero falta su número o su fecha">
                    {!m.cur.numero ? 'Dato por confirmar' : 'Falta la fecha'}
                  </span>
                </span>
              )
              : <span>{m.cur.numero}<small style={{ display: 'block', color: '#718096' }}>{fechaDDMMAAAA(m.cur.fecha)}</small></span>
          ) : <span style={{ color: '#a0aec0' }}>—</span>}
          {puedeEscribir && (
            <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => setEditando(m)}>
              {m.cur ? <><Pencil size={12} /> {m.cur.porConfirmar ? 'Completar' : 'Editar'}</> : <><Plus size={12} /> Registrar</>}
            </button>
          )}
        </span>
      ), ancho: 220 },
    { key: 'pago', etiqueta: 'Pago', filtro: { tipo: 'texto', getValue: (m) => (m.pago ? (m.pago.completo ? 'pagado' : 'parcial') : '') },
      celda: (m) => (m.pago
        ? <span>{m.pago.completo ? fechaDDMMAAAA(m.pago.fecha) : 'Pago parcial'}<small style={{ display: 'block', color: '#718096' }}>{dinero(m.pago.monto)}{!m.pago.completo && m.factura ? ` de ${dinero(m.factura.total)}` : ''}</small></span>
        : <span style={{ color: '#a0aec0' }}>—</span>), ancho: 150 },
    { key: 'estado', etiqueta: 'Estado', filtro: { tipo: 'valores', getValues: (m) => ({ valor: m.estado, etiqueta: ETIQUETA_ESTADO[m.estado] }), orden: ESTADOS_ORDEN, etiquetasConocidas: ETIQUETA_ESTADO },
      celda: (m) => <EstadoMes estado={m.estado} detenido={m.detenido} /> },
    { key: 'dias', etiqueta: 'Días en este paso', filtro: { tipo: 'numero', getValue: (m) => m.dias }, derecha: true,
      celda: (m) => (['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO'].includes(m.estado) ? <span style={{ color: m.detenido ? '#c53030' : undefined, fontWeight: m.detenido ? 700 : undefined }}>{diasTxt(m.dias)}</span> : '—') },
  ];

  if (error && !datos) return <div className="form-error" ref={errorRef}>{error}</div>;
  if (!datos) return <div className="empty-state">Cargando cobros…</div>;

  const hayPorConfirmar = datos.meses.some((m) => m.cur?.porConfirmar);
  return (
    <div>
      <p style={{ margin: '0 0 10px', fontSize: '0.86rem', color: '#4a5568', lineHeight: 1.5 }}>
        Cada mes pasa por tres pasos: la <strong>factura</strong> la emite Contabilidad, el <strong>CUR</strong> lo registra Contratación Pública y el
        <strong> pago</strong> sale del cobro que Contabilidad registra sobre esa factura.
      </p>
      <details style={{ marginBottom: 12, fontSize: '0.84rem', color: '#4a5568' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Cómo se calcula cada paso</summary>
        <ul style={{ margin: '8px 0 0', paddingLeft: 18, lineHeight: 1.5 }}>
          {datos.explicacion.map((x) => <li key={x.paso}><strong>{x.etiqueta}:</strong> {x.texto}</li>)}
          <li><strong>Pagado:</strong> la factura del mes no tiene saldo (cobros y retenciones registrados en Contabilidad). Un pago parcial deja el mes en «Sin pago».</li>
          <li>Los meses anteriores a {datos.config.contarDesde.slice(5, 7)}/{datos.config.contarDesde.slice(0, 4)} no avisan ni cuentan como detenidos.{datos.valorMensual != null && <> Valor mensual de la orden: {dinero(datos.valorMensual)} sin IVA.</>}</li>
        </ul>
      </details>
      {hayPorConfirmar && (
        <p style={{ margin: '0 0 12px', fontSize: 13, color: '#975a16', background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: 8, padding: '8px 12px', lineHeight: 1.5 }}>
          Algunos CUR están «por confirmar»: se sabe que existen, pero falta su número o su fecha. {puedeEscribir ? 'Usa «Completar» en cada mes para completarlos.' : 'Contratación Pública los completa.'}
        </p>
      )}
      {datos.aviso ? (
        <div className="empty-state">{datos.aviso}</div>
      ) : (
        <TablaFiltrable filas={filas} columnas={columnas} clave={(m) => m.mes} vacio="Esta orden todavía no tiene meses para mostrar." titulo="Cobros mes a mes" inicial={inicial} />
      )}
      {editando && (
        <CurMesModal contratoId={contratoId} mes={editando} onClose={() => setEditando(null)} onGuardado={(d) => { setDatos(d); setEditando(null); }} />
      )}
    </div>
  );
}

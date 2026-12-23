import { useEffect, useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import { Plus, X } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import {
  emitirRetencion, getPropuestaRetencion, type CodigoRetencion, type PropuestaRetencion, type Retencion,
} from '../../services/contabilidad-retenciones.service';
import { numeroDe, r2, useCatalogosGastos } from '../../utils/gastos';
import { hoyIso, mensajeDe, textoDia } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

const MAX_RENTA = 3; // más la de IVA son las 4 líneas que admite el comprobante
const pct = (n: number) => `${Number(n)} %`;

interface LineaForm { key: number; codigoId: number | ''; base: string }

/**
 * Emitir la retención que la empresa le hace a un proveedor al pagarle un gasto: se eligen los códigos del SRI
 * (renta e IVA), las bases salen del comprobante y los valores se calculan en vivo. Al guardar, lo retenido se
 * descuenta de lo que se le debe (o del pago de contado) y se muestra el comprobante para bajar el PDF.
 */
export default function RetencionEmitidaModal({
  gastoId, onClose, onEmitida,
}: {
  gastoId: number;
  onClose: () => void;
  onEmitida: (r: Retencion) => void;
}) {
  const [p, setP] = useState<PropuestaRetencion | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    getPropuestaRetencion(gastoId).then(setP).catch((e) => setError(mensajeDe(e, 'No se pudo preparar la retención. Inténtalo de nuevo.')));
  }, [gastoId]);

  if (p && p.puedeRetener) return <Formulario p={p} onClose={onClose} onEmitida={onEmitida} />;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-label="Emitir retención" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Emitir retención</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          {!p && !error && <div className="loading-state">Preparando la retención...</div>}
          {p && <div className="gasto-nota gasto-nota--aviso">{p.motivo || 'A este gasto no se le puede emitir una retención.'}</div>}
        </div>
        <div className="modal-actions"><button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button></div>
      </div>
    </div>
  );
}

function Formulario({ p, onClose, onEmitida }: { p: PropuestaRetencion; onClose: () => void; onEmitida: (r: Retencion) => void }) {
  const cat = useCatalogosGastos();
  const hoy = hoyIso();
  const renta = useMemo(() => p.codigos.filter((c) => c.impuesto === 'RENTA'), [p.codigos]);
  const iva = useMemo(() => p.codigos.filter((c) => c.impuesto === 'IVA'), [p.codigos]);
  const porId = useMemo(() => new Map(p.codigos.map((c) => [c.id, c])), [p.codigos]);

  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [autorizacion, setAutorizacion] = useState('');
  const [lineas, setLineas] = useState<LineaForm[]>([{ key: 1, codigoId: '', base: p.baseRenta.toFixed(2) }]);
  const [ivaCodigo, setIvaCodigo] = useState<number | ''>('');
  const [ivaBase, setIvaBase] = useState(p.baseIva.toFixed(2));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const cambiar = (key: number, parcial: Partial<LineaForm>) => setLineas((ls) => ls.map((l) => (l.key === key ? { ...l, ...parcial } : l)));
  const agregar = () => setLineas((ls) => {
    const usada = ls.reduce((s, l) => s + (numeroDe(l.base) ?? 0), 0);
    const resto = Math.max(0, r2(p.baseRenta - usada));
    return [...ls, { key: Math.max(...ls.map((l) => l.key)) + 1, codigoId: '', base: resto.toFixed(2) }];
  });
  const quitar = (key: number) => setLineas((ls) => ls.filter((l) => l.key !== key));

  const valorLinea = (c: CodigoRetencion | undefined, base: string) => {
    const b = numeroDe(base);
    return c && b !== null ? r2((b * c.porcentaje) / 100) : 0;
  };
  const rentaTotal = lineas.reduce((s, l) => s + valorLinea(porId.get(Number(l.codigoId)), l.base), 0);
  const ivaCod = ivaCodigo === '' ? undefined : porId.get(ivaCodigo);
  const ivaTotal = valorLinea(ivaCod, ivaBase);
  const total = r2(rentaTotal + ivaTotal);
  const sumaBasesRenta = lineas.reduce((s, l) => s + (l.codigoId === '' ? 0 : numeroDe(l.base) ?? 0), 0);
  const ivaBaseNum = numeroDe(ivaBase);
  const rentaExcede = sumaBasesRenta > p.baseRenta + 0.01;
  const ivaExcede = !!ivaCod && (ivaBaseNum ?? 0) > p.baseIva + 0.01;
  const autValida = autorizacion === '' || [10, 37, 49].includes(autorizacion.length);
  const fechaFuera = !!fecha && (fecha > hoy || fecha < p.gasto.fechaEmision);

  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (!fecha) f.push({ id: 'ret-fecha', etiqueta: 'Fecha' });
    else if (fechaInvalida || fechaFuera) f.push({ id: 'ret-fecha', etiqueta: 'Fecha', tipo: 'revisar' });
    lineas.forEach((l, i) => {
      if (l.codigoId === '') f.push({ id: `ret-codigo-${l.key}`, etiqueta: i === 0 ? 'Código de renta' : `Código de la línea ${i + 1}` });
      else {
        const b = numeroDe(l.base);
        if (!l.base.trim()) f.push({ id: `ret-base-${l.key}`, etiqueta: 'Base de renta' });
        else if (b === null || b <= 0) f.push({ id: `ret-base-${l.key}`, etiqueta: 'Base de renta', tipo: 'revisar' });
      }
    });
    if (rentaExcede) f.push({ id: `ret-base-${lineas[0].key}`, etiqueta: 'Bases de renta', tipo: 'revisar' });
    if (ivaCod) {
      if (!ivaBase.trim()) f.push({ id: 'ret-iva-base', etiqueta: 'Base de IVA' });
      else if (ivaBaseNum === null || ivaBaseNum <= 0 || ivaExcede) f.push({ id: 'ret-iva-base', etiqueta: 'Base de IVA', tipo: 'revisar' });
    }
    if (!autValida) f.push({ id: 'ret-aut', etiqueta: 'Autorización', tipo: 'revisar' });
    if (f.length === 0 && total <= 0) f.push({ id: `ret-codigo-${lineas[0].key}`, etiqueta: 'Un valor mayor que $0', tipo: 'revisar' });
    return f;
  }, [fecha, fechaInvalida, fechaFuera, lineas, rentaExcede, ivaCod, ivaBase, ivaBaseNum, ivaExcede, autValida, total]);

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      const dto = {
        fecha,
        autorizacion: autorizacion || undefined,
        lineas: [
          ...lineas.map((l) => ({ codigoId: Number(l.codigoId), base: numeroDe(l.base) ?? 0 })),
          ...(ivaCod ? [{ codigoId: ivaCod.id, base: ivaBaseNum ?? 0 }] : []),
        ],
      };
      onEmitida(await emitirRetencion(p.gasto.id, dto));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo emitir la retención. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const g = p.gasto;
  const alPagar = Math.max(0, r2(g.total - total));
  const hayDiasFuera = !!fecha && !fechaFuera && Math.round((Date.parse(fecha) - Date.parse(g.fechaEmision)) / 86400000) > 5;

  return (
    <FormModal avisarAlDescartar
      title="Emitir retención"
      descripcion={`Retención ${p.siguienteNumero}${p.emisorNombre ? ` de ${p.emisorNombre}` : ''} sobre el comprobante ${g.numero}. La empresa es la del gasto.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Emitir retención"
      saving={guardando}
      error={error}
      tamano="md"
      alineado
      faltan={faltan}
    >
      <dl className="gasto-ficha ret-comprobante" style={{ margin: 0 }}>
        <div><dt>Proveedor</dt><dd>{g.proveedorNombre}<div style={{ color: '#718096', fontFamily: 'monospace' }}>{g.proveedorIdentificacion}</div></dd></div>
        <div><dt>Comprobante</dt><dd>{cat?.tiposComprobante[g.tipoComprobante] ?? 'Comprobante'}<div style={{ color: '#718096', fontFamily: 'monospace' }}>{g.numero}</div></dd></div>
        <div><dt>Emisión</dt><dd>{textoDia(g.fechaEmision)}</dd></div>
        <div><dt>Subtotal (sin IVA) · IVA · Total</dt><dd style={{ fontFamily: 'monospace' }}>{dinero(g.subtotal)} · {dinero(g.iva)} · <strong>{dinero(g.total)}</strong></dd></div>
      </dl>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="ret-fecha">Fecha de la retención *</label>
          <div id="ret-fecha-campo" className={fechaFuera || fechaInvalida ? 'gasto-campo-error' : undefined}>
            <DateInput id="ret-fecha" value={fecha} onChange={setFecha} onInvalidoChange={setFechaInvalida} min={g.fechaEmision} max={hoy} required placeholder="Ej: 07/12/2026" />
          </div>
          {fechaFuera && <p className="gasto-ayuda gasto-ayuda--error">Entre el {textoDia(g.fechaEmision)} (emisión) y hoy.</p>}
          {hayDiasFuera && <p className="gasto-ayuda" style={{ color: '#975a16' }}>La ley pide emitirla dentro de 5 días de recibido el comprobante.</p>}
        </div>
        <div className="form-group">
          <label htmlFor="ret-aut">Autorización del SRI</label>
          <input id="ret-aut" className={autValida ? undefined : 'gasto-campo-error'} value={autorizacion} inputMode="numeric" maxLength={49}
            onChange={(e) => setAutorizacion(e.target.value.replace(/\D/g, ''))} placeholder="Ej: 1234567890" style={{ fontFamily: 'monospace' }} />
          <p className={autValida ? 'gasto-ayuda' : 'gasto-ayuda gasto-ayuda--error'}>
            {autValida ? 'Opcional: sin número, el PDF sale como documento interno sin validez tributaria.' : 'Debe tener 10, 37 o 49 dígitos.'}
          </p>
        </div>
      </div>

      <div className="gasto-seccion">Qué se retiene</div>
      <div className="ret-lineas">
        <div className="ret-linea ret-linea--cab" aria-hidden="true">
          <span>Impuesto y código</span><span>Base</span><span className="ret-num">%</span><span className="ret-num">Valor</span><span />
        </div>
        {lineas.map((l, i) => {
          const c = l.codigoId === '' ? undefined : porId.get(l.codigoId);
          return (
            <div className="ret-linea" key={l.key}>
              <SelectPropio id={`ret-codigo-${l.key}`} value={l.codigoId} aria-label={`Código de renta ${i + 1}`}
                onChange={(e) => cambiar(l.key, { codigoId: e.target.value ? Number(e.target.value) : '' })}>
                <option value="">Renta: elige un código…</option>
                {renta.map((r) => <option key={r.id} value={r.id}>{r.codigo} · {r.descripcion} · {pct(r.porcentaje)}</option>)}
              </SelectPropio>
              <input id={`ret-base-${l.key}`} value={l.base} inputMode="decimal" aria-label={`Base de renta ${i + 1}`} placeholder="Ej: 100.00"
                className={numeroDe(l.base) === null || (rentaExcede && i === 0) ? 'gasto-campo-error' : undefined}
                onChange={(e) => cambiar(l.key, { base: e.target.value })} />
              <span className="ret-num">{c ? pct(c.porcentaje) : '—'}</span>
              <span className="ret-num ret-valor">{dinero(valorLinea(c, l.base))}</span>
              {lineas.length > 1 ? (
                <button type="button" className="btn-secondary icon-btn" title="Quitar esta línea" aria-label="Quitar esta línea" onClick={() => quitar(l.key)}><X size={14} /></button>
              ) : <span />}
            </div>
          );
        })}
        {rentaExcede && <p className="gasto-ayuda gasto-ayuda--error" style={{ margin: 0 }}>Las bases de renta suman más que el valor sin IVA del comprobante ({dinero(p.baseRenta)}).</p>}
        <div>
          <button type="button" className="btn-secondary" onClick={agregar} disabled={lineas.length >= MAX_RENTA} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Plus size={14} /> Otra línea de renta
          </button>
        </div>

        <div className="ret-linea">
          <SelectPropio id="ret-iva-codigo" value={ivaCodigo} aria-label="Porcentaje de retención de IVA" disabled={p.baseIva <= 0}
            onChange={(e) => setIvaCodigo(e.target.value ? Number(e.target.value) : '')}>
            <option value="">{p.baseIva <= 0 ? 'Sin retención de IVA (el comprobante no tiene IVA)' : 'Sin retención de IVA'}</option>
            {iva.map((r) => <option key={r.id} value={r.id}>IVA {pct(r.porcentaje)}{r.descripcion ? ` · ${r.descripcion}` : ''}</option>)}
          </SelectPropio>
          <input id="ret-iva-base" value={ivaBase} inputMode="decimal" aria-label="Base de IVA" placeholder="Ej: 15.00" disabled={!ivaCod}
            className={ivaCod && (ivaBaseNum === null || ivaExcede) ? 'gasto-campo-error' : undefined} onChange={(e) => setIvaBase(e.target.value)} />
          <span className="ret-num">{ivaCod ? pct(ivaCod.porcentaje) : '—'}</span>
          <span className="ret-num ret-valor">{dinero(ivaTotal)}</span>
          <span />
        </div>
        {ivaExcede && <p className="gasto-ayuda gasto-ayuda--error" style={{ margin: 0 }}>La base de IVA no puede pasar del IVA del comprobante ({dinero(p.baseIva)}).</p>}
      </div>

      <div className="gasto-totales ret-totales">
        <span>Renta <strong>{dinero(rentaTotal)}</strong></span>
        <span>IVA <strong>{dinero(ivaTotal)}</strong></span>
        <span className="gasto-total">Total retenido <strong>{dinero(total)}</strong></span>
      </div>
      <div className="gasto-nota">
        Se le pagará al proveedor: <strong style={{ fontFamily: 'monospace' }}>{dinero(alPagar)}</strong> ({dinero(g.total)} del comprobante menos {dinero(total)} retenidos).
      </div>
    </FormModal>
  );
}

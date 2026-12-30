import { Fragment, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { GripVertical } from 'lucide-react';
import type { QuoteComputation, ProductComputation } from '../../../utils/cotizador/pricing';
import type { CotLine } from '../../../utils/cotizador/types';
import type { CotCustodiaLine } from '../../../utils/cotizador/custodia';
import {
  removeKitComp,
  removeLine,
  setKitCompQty,
  moveLine,
  setLineMeses,
  setLineQty,
  toggleInstallActive,
} from '../../../utils/cotizador/quoteState';
import { money } from '../../../utils/cotizador/format';
import NumInput from './NumInput';

interface Props {
  items: CotLine[];
  comp: QuoteComputation;
  readOnly: boolean;
  onItems: (items: CotLine[]) => void;
  onOpenProduct: (code: string) => void;
  /** Abre la calculadora de custodia con esa línea para recalcularla. */
  onEditCustodia?: (linea: CotCustodiaLine) => void;
}

type Grupo = 'kit' | 'product' | 'custodia';

/** Lo que una fila necesita para poder reordenarse arrastrándola (asa, resaltado y zona de soltar). */
interface Arrastre {
  asa: ReactNode;
  clase: string;
  onDragOver: (e: DragEvent<HTMLTableRowElement>) => void;
  onDrop: (e: DragEvent<HTMLTableRowElement>) => void;
}

function Chips({ c }: { c: ProductComputation }) {
  const it = c.item;
  if (!it) return null;
  return (
    <div className="cot-chips" style={{ marginTop: 3 }}>
      {!it.isService && it.hasGanancia && <span className="cot-chip sup">+{c.margin}% proveedor</span>}
      {!it.isService && it.hasInstalacion && <span className="cot-chip inst">Instalación</span>}
      {!it.isService && !it.hasGanancia && !it.hasInstalacion && <span className="cot-chip none">Sin margen</span>}
      {c.change && (
        <span className="cot-warn" title={`Se cotizó a ${money(c.change.frozenCost)}; hoy cuesta ${money(c.change.currentCost)}`}>
          precio de cuando se cotizó
        </span>
      )}
      {c.legacy && (
        <span className="cot-warn" title="Esta línea de una cotización antigua se identificó por su posición en la lista. Verifica que sea el producto correcto.">
          verificar producto
        </span>
      )}
    </div>
  );
}

function ProductRow({
  c,
  num,
  readOnly,
  onQty,
  onMeses,
  onToggleInstall,
  onRemove,
  onOpen,
  isKitComp,
  arrastre,
}: {
  c: ProductComputation;
  num: number;
  readOnly: boolean;
  onQty: (qty: number) => void;
  onMeses?: (meses: number) => void;
  onToggleInstall: () => void;
  onRemove: () => void;
  onOpen: () => void;
  isKitComp?: boolean;
  arrastre?: Arrastre;
}) {
  if (c.missing || !c.item || !c.price) {
    return (
      <tr className="missing">
        <td className="num">{num}</td>
        <td colSpan={9}>
          <strong>Producto no encontrado</strong> · {c.line.code || 'sin código'}
          <br />
          <small style={{ color: '#c53030' }}>
            Ya no existe en el catálogo. No suma al total: quítalo o reemplázalo por otro.
          </small>
        </td>
        <td>
          {!readOnly && (
            <button type="button" className="cot-x" onClick={onRemove} aria-label="Quitar">
              ✕
            </button>
          )}
        </td>
      </tr>
    );
  }
  const it = c.item;
  return (
    <tr
      className={[isKitComp ? 'kit-comp' : '', arrastre?.clase ?? ''].filter(Boolean).join(' ') || undefined}
      onDragOver={arrastre?.onDragOver}
      onDrop={arrastre?.onDrop}
    >
      <td className="num">
        {arrastre?.asa}
        {num}
      </td>
      <td>
        <button type="button" className="cot-link" onClick={onOpen} title="Ver o editar el producto">
          <strong style={{ fontWeight: 600 }}>{it.name}</strong>
        </button>
        <Chips c={c} />
        <small>
          {it.code}
          {it.model ? ` · ${it.model}` : ''}
        </small>
        {it.supplier && <small className="cot-screen-only"> · {it.supplier}</small>}
      </td>
      <td className="center" style={{ fontSize: 11, fontWeight: 600 }}>
        {it.unit || (it.isService ? 'servicio' : '—')}
      </td>
      <td className="right">{money(c.price.baseCost)}</td>
      <td className="center">
        <NumInput
          value={c.line.qty ?? 1}
          min={0}
          disabled={readOnly}
          ariaLabel={isKitComp ? 'Cantidad de componente del kit' : 'Cantidad de producto'}
          className="cot-qty"
          onCommit={(n) => onQty(n ?? 0)}
        />
      </td>
      <td className="center">
        {c.line.meses !== undefined && onMeses ? (
          <span className="cot-plazo">
            <NumInput
              value={c.line.meses}
              min={1}
              disabled={readOnly}
              ariaLabel="Plazo del servicio en meses"
              className="cot-qty"
              onCommit={(n) => onMeses(n ?? 1)}
            />
            <small>{c.line.meses === 1 ? 'mes' : 'meses'}</small>
          </span>
        ) : (
          <span style={{ color: '#a0aec0' }}>—</span>
        )}
      </td>
      <td className="right">
        <strong>{money(c.costTotal)}</strong>
      </td>
      <td className="right">{c.gananciaTotal > 0 ? money(c.gananciaTotal) : <span style={{ color: '#a0aec0' }}>—</span>}</td>
      <td className="right">{money(c.pvpTotal)}</td>
      <td className="center">
        {it.hasInstalacion ? (
          <button
            type="button"
            className={`cot-inst-box ${c.line.installActive ? 'on' : ''}`}
            onClick={onToggleInstall}
            disabled={readOnly}
            title={c.line.installActive ? 'Instalación requerida (activa)' : 'Sin instalación'}
            aria-label={c.line.installActive ? 'Quitar instalación' : 'Requiere instalación'}
          />
        ) : (
          <span style={{ color: '#a0aec0' }}>—</span>
        )}
      </td>
      <td>
        {!readOnly && (
          <button type="button" className="cot-x" onClick={onRemove} title="Eliminar" aria-label="Eliminar">
            ✕
          </button>
        )}
      </td>
    </tr>
  );
}

export default function QuoteDetail({ items, comp, readOnly, onItems, onOpenProduct, onEditCustodia }: Props) {
  // Primero los kits y después los productos sueltos. Los servicios de instalación van solo en "Ganancia por instalación".
  const kits = comp.lines.map((l, index) => ({ l, index })).filter((x) => x.l.kind === 'kit');
  const prods = comp.lines.map((l, index) => ({ l, index })).filter((x) => x.l.kind === 'product');
  const custodias = comp.lines.map((l, index) => ({ l, index })).filter((x) => x.l.kind === 'custodia');
  let n = 0;

  // Ordenar arrastrando: cada grupo (kits, productos, custodias) se ordena dentro de sí mismo, porque la
  // cotización los muestra y los imprime agrupados. También se puede con las flechas ↑ ↓ sobre el asa.
  const [arrastra, setArrastra] = useState<{ index: number; grupo: Grupo } | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const indices: Record<Grupo, number[]> = {
    kit: kits.map((x) => x.index),
    product: prods.map((x) => x.index),
    custodia: custodias.map((x) => x.index),
  };
  const terminarArrastre = () => {
    setArrastra(null);
    setSobre(null);
  };
  const arrastreDe = (index: number, grupo: Grupo, nombre: string): Arrastre | undefined => {
    if (readOnly || indices[grupo].length < 2) return undefined;
    const pos = indices[grupo].indexOf(index);
    const moverA = (destino: number | undefined) => {
      if (destino !== undefined) onItems(moveLine(items, index, destino));
    };
    const clases = [
      arrastra?.index === index ? 'cot-fila-arrastrada' : '',
      arrastra && sobre === index && arrastra.grupo === grupo
        ? arrastra.index > index
          ? 'cot-soltar-antes'
          : 'cot-soltar-despues'
        : '',
    ];
    return {
      clase: clases.filter(Boolean).join(' '),
      onDragOver: (e) => {
        if (!arrastra || arrastra.grupo !== grupo || arrastra.index === index) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (sobre !== index) setSobre(index);
      },
      onDrop: (e) => {
        if (!arrastra || arrastra.grupo !== grupo) return;
        e.preventDefault();
        onItems(moveLine(items, arrastra.index, index));
        terminarArrastre();
      },
      asa: (
        <span
          className="cot-grip"
          role="button"
          tabIndex={0}
          draggable
          title="Arrastra para cambiar el orden (o usa las flechas ↑ ↓)"
          aria-label={`Cambiar el orden de ${nombre}: arrastra o usa las flechas arriba y abajo`}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', String(index));
            const fila = (e.currentTarget as HTMLElement).closest('tr');
            if (fila) e.dataTransfer.setDragImage(fila, 12, 12);
            setArrastra({ index, grupo });
          }}
          onDragEnd={terminarArrastre}
          onKeyDown={(e: KeyboardEvent<HTMLSpanElement>) => {
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              moverA(indices[grupo][pos - 1]);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              moverA(indices[grupo][pos + 1]);
            }
          }}
        >
          <GripVertical size={14} aria-hidden />
        </span>
      ),
    };
  };

  if (kits.length === 0 && prods.length === 0 && custodias.length === 0) {
    return (
      <div className="cot-empty">
        <div className="cot-empty-icon">🛒</div>
        Aún no hay productos en la cotización.
        <div className="cot-muted" style={{ marginTop: 4 }}>
          Busca y agrega productos del catálogo (panel izquierdo)
        </div>
      </div>
    );
  }

  return (
    <div className="cot-table-wrap">
      <table className={`cot-table${readOnly ? '' : ' con-arrastre'}`}>
        <thead>
          <tr>
            <th className="num">#</th>
            <th>Nombre</th>
            <th className="center">Und</th>
            <th className="right">Costo unit.</th>
            <th className="center">Cant</th>
            <th className="center">Plazo</th>
            <th className="right">Costo total</th>
            <th className="right">Ganancia</th>
            <th className="right">PVP</th>
            <th className="center">Inst</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {kits.map(({ l, index }) => {
            if (l.kind !== 'kit') return null;
            return (
              <Fragment key={`k${index}`}>
                <tr
                  className={['kit-row', arrastreDe(index, 'kit', l.line.kitName)?.clase ?? ''].filter(Boolean).join(' ')}
                  onDragOver={arrastreDe(index, 'kit', l.line.kitName)?.onDragOver}
                  onDrop={arrastreDe(index, 'kit', l.line.kitName)?.onDrop}
                >
                  <td className="num">
                    {arrastreDe(index, 'kit', l.line.kitName)?.asa}
                    📦
                  </td>
                  <td colSpan={9}>
                    {l.line.kitName}{' '}
                    <span className="cot-muted" style={{ fontWeight: 400 }}>
                      {l.comps.length} componente(s) ·
                    </span>{' '}
                    <span className="cot-muted" style={{ fontWeight: 400 }}>
                      cantidad del kit:{' '}
                    </span>
                    <NumInput
                      value={l.line.qty}
                      min={0}
                      disabled={readOnly}
                      ariaLabel="Cantidad del kit"
                      className="cot-qty"
                      onCommit={(v) => onItems(setLineQty(items, index, v ?? 0))}
                    />
                  </td>
                  <td>
                    {!readOnly && (
                      <button type="button" className="cot-x" onClick={() => onItems(removeLine(items, index))} title="Eliminar kit" aria-label="Eliminar kit">
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
                {l.comps.map((c, compIndex) => (
                  <ProductRow
                    key={`k${index}c${compIndex}`}
                    c={c}
                    num={++n}
                    readOnly={readOnly}
                    isKitComp
                    onQty={(v) => onItems(setKitCompQty(items, index, compIndex, v))}
                    onToggleInstall={() => onItems(toggleInstallActive(items, index, compIndex))}
                    onRemove={() => onItems(removeKitComp(items, index, compIndex))}
                    onOpen={() => onOpenProduct(c.line.code)}
                  />
                ))}
              </Fragment>
            );
          })}
          {kits.length > 0 && prods.length > 0 && (
            <tr className="sep">
              <td colSpan={11}>
                <div style={{ borderTop: '2px dashed #cbd5e0' }} />
              </td>
            </tr>
          )}
          {prods.map(({ l, index }) =>
            l.kind === 'product' ? (
              <ProductRow
                key={`p${l.line.code}`}
                c={l}
                num={++n}
                readOnly={readOnly}
                arrastre={arrastreDe(index, 'product', l.item?.name ?? l.line.code)}
                onQty={(v) => onItems(setLineQty(items, index, v))}
                onMeses={(v) => onItems(setLineMeses(items, index, v))}
                onToggleInstall={() => onItems(toggleInstallActive(items, index))}
                onRemove={() => onItems(removeLine(items, index))}
                onOpen={() => onOpenProduct(l.line.code)}
              />
            ) : null,
          )}
          {kits.length + prods.length > 0 && custodias.length > 0 && (
            <tr className="sep">
              <td colSpan={11}>
                <div style={{ borderTop: '2px dashed #cbd5e0' }} />
              </td>
            </tr>
          )}
          {custodias.map(({ l, index }) =>
            l.kind === 'custodia' ? (
              <tr
                key={`c${index}`}
                className={['cus-row', arrastreDe(index, 'custodia', l.line.description)?.clase ?? ''].filter(Boolean).join(' ')}
                onDragOver={arrastreDe(index, 'custodia', l.line.description)?.onDragOver}
                onDrop={arrastreDe(index, 'custodia', l.line.description)?.onDrop}
              >
                <td className="num">
                  {arrastreDe(index, 'custodia', l.line.description)?.asa}
                  {++n}
                </td>
                <td>
                  <strong style={{ fontWeight: 600 }}>{l.line.description}</strong>
                  <span className="cus-row-detalle">
                    {l.line.entrada.region} · {l.line.entrada.agentes} custodio(s), {l.line.entrada.choferes} chofer(es) · Ganancia {l.line.resultado.margenPct}% del costo
                  </span>
                  {!readOnly && onEditCustodia && (
                    <span className="cus-row-botones">
                      <button type="button" className="btn-secondary" onClick={() => onEditCustodia(l.line)}>
                        Recalcular
                      </button>
                    </span>
                  )}
                </td>
                <td className="center" style={{ fontSize: 11, fontWeight: 600 }}>servicio</td>
                <td className="right">{money(l.line.resultado.costoTotal)}</td>
                <td className="center">{l.line.qty}</td>
                <td className="center"><span style={{ color: '#a0aec0' }}>—</span></td>
                <td className="right"><strong>{money(l.costTotal)}</strong></td>
                <td className="right">{money(l.gananciaTotal)}</td>
                <td className="right">{money(l.pvpTotal)}</td>
                <td className="center"><span style={{ color: '#a0aec0' }}>—</span></td>
                <td>
                  {!readOnly && (
                    <button type="button" className="cot-x" onClick={() => onItems(removeLine(items, index))} title="Eliminar" aria-label="Eliminar custodia">
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            ) : null,
          )}
        </tbody>
      </table>
    </div>
  );
}

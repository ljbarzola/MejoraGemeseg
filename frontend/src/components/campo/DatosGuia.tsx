import { useId } from 'react';
import type { CampoGuia, ValorCampo } from '../../types/custodiaGuia';
import type { CambioGuia } from '../../types/custodiaCampo';
import { vacio, type GrupoCampos } from '../../utils/guiaCampo';
import Hoja from './Hoja';
import { Req } from './Campo';
import { AvisoBorrador, useBorrador } from './borrador';
import Selector from '../common/Selector';

/** Un campo de la guía con la entrada que le toca por su tipo, en tamaño de celular. */
export function Entrada({ campo, valor, onChange }: { campo: CampoGuia; valor: ValorCampo | undefined; onChange: (v: ValorCampo) => void }) {
  const texto = valor === null || valor === undefined ? '' : String(valor);
  const id = useId();
  let control;
  switch (campo.tipo) {
    case 'NUMERO':
      control = <input id={id} type="text" inputMode="decimal" value={texto} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value.replace(',', '.'))} />;
      break;
    case 'FECHA':
      control = <input id={id} type="date" value={texto} onChange={(e) => onChange(e.target.value || null)} />;
      break;
    case 'LISTA':
      control = (
        <Selector id={id} value={texto} onChange={(e) => onChange(e.target.value || null)}>
          <option value="">Elegir...</option>
          {campo.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
          {texto && !campo.opciones.includes(texto) && <option value={texto}>{texto}</option>}
        </Selector>
      );
      break;
    case 'SI_NO':
      control = (
        <div className="cp-opciones">
          <button type="button" className="cp-opcion" aria-pressed={valor === true} onClick={() => onChange(valor === true ? null : true)}>Sí</button>
          <button type="button" className="cp-opcion" aria-pressed={valor === false} onClick={() => onChange(valor === false ? null : false)}>No</button>
        </div>
      );
      break;
    default:
      control = <input id={id} value={texto} onChange={(e) => onChange(e.target.value)} maxLength={200} autoComplete="off" />;
  }
  return (
    <div className="cp-campo">
      <label htmlFor={id}>{campo.nombre}{campo.obligatorio && <Req />}</label>
      {control}
    </div>
  );
}

const clave = (g: GrupoCampos, c: CampoGuia) => `${g.clave}|${c.id}`;

/**
 * «Completar datos»: solo los campos de la guía que le toca llenar al custodio (sellos, etc.), agrupados por
 * viaje y contenedor (los campos de cada hacienda se llenan dentro de la hacienda). Guarda solo lo que cambió.
 */
export default function DatosGuia({ grupos, onGuardar, onClose }: {
  grupos: GrupoCampos[];
  onGuardar: (cambios: CambioGuia[]) => void;
  onClose: () => void;
}) {
  // Solo se guarda como borrador lo que la persona tocó; lo demás se lee siempre de la guía actual.
  const control = useBorrador<{ tocados: Record<string, ValorCampo> }>('datos', { tocados: {} });
  const tocados = control.valor.tocados;
  const borrador: Record<string, ValorCampo> = {};
  for (const g of grupos) {
    for (const c of g.campos) {
      const k = clave(g, c);
      borrador[k] = k in tocados ? tocados[k] : g.valores[String(c.id)] ?? null;
    }
  }

  function guardar() {
    const cambios: CambioGuia[] = [];
    for (const g of grupos) {
      for (const c of g.campos) {
        const nuevo = borrador[clave(g, c)] ?? null;
        const antes = g.valores[String(c.id)] ?? null;
        if ((vacio(nuevo) && vacio(antes)) || nuevo === antes) continue;
        let valor: ValorCampo = nuevo;
        if (c.tipo === 'NUMERO' && typeof nuevo === 'string') {
          const n = Number(nuevo);
          valor = Number.isFinite(n) ? n : nuevo;
        }
        cambios.push({ bloque: g.bloque, ...(g.indice !== undefined ? { indice: g.indice } : {}), campoId: String(c.id), valor: vacio(valor) ? null : valor });
      }
    }
    control.terminar();
    onGuardar(cambios);
  }

  return (
    <Hoja titulo="Completar datos" onClose={onClose}>
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <AvisoBorrador control={control} />
      {grupos.map((g) => (
        <div key={g.clave} className="cp-card" style={{ background: '#f8fafc' }}>
          <h3>{g.titulo}</h3>
          {g.campos.map((c) => (
            <Entrada key={c.id} campo={c} valor={borrador[clave(g, c)] ?? undefined} onChange={(v) => control.poner({ tocados: { ...tocados, [clave(g, c)]: v } })} />
          ))}
        </div>
      ))}
      <button type="button" className="cp-btn cp-btn--primario" onClick={guardar}>Guardar datos</button>
    </Hoja>
  );
}

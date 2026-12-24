import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import PuestosTab from '../operaciones/inventario/PuestosTab';
import RastrilloTab from '../operaciones/inventario/RastrilloTab';
import { TabInventario } from './informe/TabInventario';
import './informe/informePortada.css';
import type { NavCP } from './informe/informeComun';
import FiltroTipoEntidad from '../../components/common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../hooks/useTipoEntidad';

// Inventario de Operaciones visto desde Contratación Pública (2026-12-17): «Por contrato» (lo entregado en cada puesto) y «Rastrillo»
// (lo libre en la armería de Gemeseg, 2026-12-18), con los mismos componentes que Operaciones, pero solo para mirar. Una sola área
// (Operaciones) mueve las armas, así nadie se pisa. Los endpoints son los del inventario de Operaciones; el servidor deja pasar a
// quien tenga la sección de Contratación Pública.

type Pestana = 'resumen' | 'contratos' | 'rastrillo';

const PESTANAS: PageTab<Pestana>[] = [
  { key: 'resumen', label: 'Armas por clase y tipo', title: 'Cuántas armas hay de cada clase (letal, traumática…) y de cada tipo (pistola, revólver, escopeta), por contrato' },
  { key: 'contratos', label: 'Por contrato', title: 'Cada contrato con sus puestos y lo que tiene cada uno' },
  { key: 'rastrillo', label: 'Rastrillo', title: 'Armas libres en la armería de Gemeseg, listas para entregar' },
];

const sinAccion = () => undefined;
const rutaContratoCP = (id: number) => `/contratacion-publica/contratos/${id}`;

export default function InventarioCPPage() {
  const navigate = useNavigate();
  // El resumen de armas es el mismo del Dashboard, aquí sin filtros de mes ni región; los enlaces llevan al contrato.
  const [tipo, setTipo] = useTipoEntidad();
  const nav: NavCP = { mes: '', tipo, region: '', horas: '', arma: '', tab: sinAccion, contratos: sinAccion, entidades: sinAccion, ruta: (r) => navigate(r) };
  const [pestana, setPestana] = useState<Pestana>('resumen');

  return (
    <div className="page-container" data-op-pagina="">
      <PageHeader eyebrow="Contratación Pública" title="Inventario" description="Armas y dotación entregadas en cada puesto y armas libres en el rastrillo (la armería de Gemeseg). Solo para ver: Operaciones lo actualiza." />
      <PageTabs tabs={PESTANAS} value={pestana} onChange={setPestana} label="Secciones del inventario" />
      {/* «Por contrato» tiene el selector en su barra de filtros; el rastrillo (armería) no es de ninguna entidad. */}
      {pestana === 'resumen' && <div style={{ marginBottom: 12 }}><FiltroTipoEntidad value={tipo} onChange={setTipo} /></div>}
      {pestana === 'resumen' ? (
        <TabInventario nav={nav} />
      ) : pestana === 'contratos' ? (
        <PuestosTab puedeEscribir={false} recarga={0} onAviso={sinAccion} onCambio={sinAccion} onMovimiento={sinAccion} rutaContrato={rutaContratoCP} />
      ) : (
        <RastrilloTab />
      )}
    </div>
  );
}

import { useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import PuestosTab from '../operaciones/inventario/PuestosTab';
import RastrilloTab from '../operaciones/inventario/RastrilloTab';

// Inventario de Operaciones visto desde Contratación Pública (2026-12-17): «Por contrato» (lo entregado en cada puesto) y «Rastrillo»
// (lo libre en la armería de Gemeseg, 2026-12-18), con los mismos componentes que Operaciones, pero solo para mirar. Una sola área
// (Operaciones) mueve las armas, así nadie se pisa. Los endpoints son los del inventario de Operaciones; el servidor deja pasar a
// quien tenga la sección de Contratación Pública.

type Pestana = 'contratos' | 'rastrillo';

const PESTANAS: PageTab<Pestana>[] = [
  { key: 'contratos', label: 'Por contrato', title: 'Cada contrato con sus puestos y lo que tiene cada uno' },
  { key: 'rastrillo', label: 'Rastrillo', title: 'Armas libres en la armería de Gemeseg, listas para entregar' },
];

const sinAccion = () => undefined;
const rutaContratoCP = (id: number) => `/contratacion-publica/contratos/${id}`;

export default function InventarioCPPage() {
  const [pestana, setPestana] = useState<Pestana>('contratos');

  return (
    <div className="page-container">
      <PageHeader eyebrow="Contratación Pública" title="Inventario" description="Armas y dotación entregadas en cada puesto y armas libres en el rastrillo. Solo para ver: Operaciones lo actualiza." />
      <PageTabs tabs={PESTANAS} value={pestana} onChange={setPestana} label="Secciones del inventario" />
      {pestana === 'contratos' ? (
        <PuestosTab puedeEscribir={false} recarga={0} onAviso={sinAccion} onCambio={sinAccion} onMovimiento={sinAccion} rutaContrato={rutaContratoCP} />
      ) : (
        <RastrilloTab />
      )}
    </div>
  );
}

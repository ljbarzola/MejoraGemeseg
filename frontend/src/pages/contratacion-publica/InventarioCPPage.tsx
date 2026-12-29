import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import RastrilloTab from '../operaciones/inventario/RastrilloTab';
import { TabInventario } from './informe/TabInventario';
import './informe/informePortada.css';
import type { NavCP } from './informe/informeComun';
import FiltroTipoEntidad from '../../components/common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../hooks/useTipoEntidad';

// Inventario de Operaciones visto desde Contratación Pública (2026-12-17): las armas y la dotación de cada contrato y el «Rastrillo»
// (lo guardado en la armería de Gemeseg, 2026-12-18). Solo para mirar: una sola área (Operaciones) mueve las armas, así nadie se
// pisa. Los endpoints son los del inventario de Operaciones; el servidor deja pasar a quien tenga la sección de Contratación Pública.
// La pestaña «Por contrato» se unió a «Armas por clase y tipo» (2026-12-28): eran casi lo mismo.

type Pestana = 'resumen' | 'rastrillo';

const PESTANAS: PageTab<Pestana>[] = [
  { key: 'resumen', label: 'Armas por clase y tipo', title: 'Cuántas armas hay de cada clase (letal, traumática…) y de cada tipo (pistola, revólver, escopeta), y qué tiene cada contrato' },
  { key: 'rastrillo', label: 'Rastrillo', title: 'Armas libres y material guardado en la armería de Gemeseg' },
];

const sinAccion = () => undefined;

export default function InventarioCPPage() {
  const navigate = useNavigate();
  // El resumen de armas es el mismo del Dashboard, aquí sin filtros de mes ni región; los enlaces llevan al contrato.
  const [tipo, setTipo] = useTipoEntidad();
  const nav: NavCP = { mes: '', tipo, region: '', horas: '', arma: '', tab: sinAccion, contratos: sinAccion, entidades: sinAccion, ruta: (r) => navigate(r) };
  const [pestana, setPestana] = useEstadoRecordado<Pestana>('pestana', 'resumen');

  return (
    <div className="page-container" data-op-pagina="">
      <PageHeader eyebrow="Contratación Pública" title="Inventario" description="Armas y dotación entregadas en cada puesto y lo guardado en el rastrillo (la armería de Gemeseg). La dotación de cada contrato se ve y se completa en «Ver listado»." />
      <PageTabs tabs={PESTANAS} value={pestana} onChange={setPestana} label="Secciones del inventario" />
      {/* El rastrillo (armería) no es de ninguna entidad. */}
      {pestana === 'resumen' && <div style={{ marginBottom: 12 }}><FiltroTipoEntidad value={tipo} onChange={setTipo} /></div>}
      {pestana === 'resumen' ? <TabInventario nav={nav} completo /> : <RastrilloTab />}
    </div>
  );
}

import { useSearchParams } from 'react-router-dom';
import { Star, Scale, CalendarClock, ListChecks, MapPin, BadgeCheck } from 'lucide-react';
import PageHeader from '../../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../../components/common/PageTabs';
import { getUser } from '../../../services/auth.service';
import CalidadesPanel from './CalidadesPanel';
import UnidadesPanel from './UnidadesPanel';
import PlazosPanel from './PlazosPanel';
import MotivosPanel from './MotivosPanel';
import PuntosPanel from './PuntosPanel';
import PagosPanel from './PagosPanel';
import { usePerm } from '../../../contexts/PermissionsContext';
import SoloConPagos from '../SoloConPagos';

type Pestana = 'calidades' | 'puntos' | 'unidades' | 'plazos' | 'pagos' | 'motivos';

const PESTANAS: PageTab<Pestana>[] = [
  { key: 'calidades', label: 'Calidades', icon: Star, title: 'Calidades de cacao y sus descuentos' },
  { key: 'puntos', label: 'Puntos de acopio', icon: MapPin, title: 'Las sucursales donde recibes cacao' },
  { key: 'unidades', label: 'Unidades de medida', icon: Scale, title: 'Cuánto pesa un saco en tu empresa' },
  { key: 'plazos', label: 'Plazos', icon: CalendarClock, title: 'Plazos de pago y de cobro' },
  { key: 'pagos', label: 'Pagos', icon: BadgeCheck, title: 'Autorización de pagos y monto de aprobación de liquidaciones' },
  { key: 'motivos', label: 'Motivos', icon: ListChecks, title: 'Motivos de rechazo y anulación' },
];

/**
 * Lo que cambia de una empresa a otra en Cacao (línea blanca): sus calidades, sus puntos de acopio, el peso
 * de su saco, sus plazos, cómo se autorizan sus pagos y sus motivos de rechazo y anulación. Una empresa nueva empieza sin nada de esto y lo configura aquí.
 */
function ConfiguracionCacaoPageContenido() {
  const [params, setParams] = useSearchParams();
  // Plazos y Pagos son de dinero: solo con el permiso «Cacao · Pagos y cobros».
  const conDinero = usePerm().canView('CACAO_PAGOS');
  const pestanas = conDinero ? PESTANAS : PESTANAS.filter((p) => p.key !== 'plazos' && p.key !== 'pagos');
  const pedida = params.get('tab');
  const pestana: Pestana = pestanas.some((p) => p.key === pedida) ? (pedida as Pestana) : 'calidades';
  // El servidor solo deja guardar al administrador de la empresa; los demás lo ven en solo lectura.
  const puedeEditar = getUser()?.role === 'ADMIN';

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Configuración"
        description={conDinero ? 'Lo propio de tu empresa: tus calidades de cacao, tus puntos de acopio, cuánto pesa tu saco, tus plazos, si los pagos necesitan autorización y tus motivos de rechazo y anulación.' : 'Lo propio de tu empresa: tus calidades de cacao, tus puntos de acopio, cuánto pesa tu saco y tus motivos de rechazo y anulación.'}
      />
      {!puedeEditar && (
        <div className="auth-info-banner" style={{ marginBottom: 16 }}>
          Estás viendo esta configuración en modo solo lectura. Para cambiarla, contacta a un administrador de tu empresa.
        </div>
      )}
      <PageTabs tabs={pestanas} value={pestana} onChange={(key) => setParams({ tab: key }, { replace: true })} label="Secciones de la configuración de Cacao" />
      {pestana === 'calidades' && <CalidadesPanel puedeEditar={puedeEditar} />}
      {pestana === 'puntos' && <PuntosPanel puedeEditar={puedeEditar} />}
      {pestana === 'unidades' && <UnidadesPanel puedeEditar={puedeEditar} />}
      {pestana === 'plazos' && <PlazosPanel puedeEditar={puedeEditar} />}
      {pestana === 'pagos' && <PagosPanel puedeEditar={puedeEditar} />}
      {pestana === 'motivos' && <MotivosPanel puedeEditar={puedeEditar} />}
    </div>
  );
}

// Solo con el permiso de Pagos y cobros (ver SoloConPagos).
export default function ConfiguracionCacaoPage() {
  return <SoloConPagos><ConfiguracionCacaoPageContenido /></SoloConPagos>;
}

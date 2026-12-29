import { Navigate, useSearchParams } from 'react-router-dom';
import { Tag, Clock, Smartphone, Mail, Package } from 'lucide-react';
import { usePerm } from '../../../contexts/PermissionsContext';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import PageTabs from '../../../components/common/PageTabs';
import CodigosTurnoConfig from './CodigosTurnoConfig';
import InventarioConfig from './InventarioConfig';
import HorasTurnoModal from '../bitacoras/HorasTurnoModal';
import AvisoHorasCodigos from '../../../components/operaciones/AvisoHorasCodigos';
import AppGuardiaConfig from './guardia/AppGuardiaConfig';
import CorreoEnvioPanel from '../../../components/personal/CorreoEnvioPanel';

type Pestana = 'codigos' | 'horas' | 'guardia' | 'inventario' | 'correo';

const PESTANAS = [
  { key: 'codigos' as const, label: 'Códigos de turno', icon: Tag },
  { key: 'horas' as const, label: 'Horario de los turnos', icon: Clock },
  { key: 'guardia' as const, label: 'App del guardia', icon: Smartphone },
  { key: 'inventario' as const, label: 'Inventario', icon: Package },
  { key: 'correo' as const, label: 'Correo de envío', icon: Mail },
];

/**
 * Configuración de Operaciones: lo que se ajusta una vez y usan los horarios y las bitácoras. Antes
 * vivía en la Configuración de Contratación Pública (2026-10-30); con el módulo propio se separó.
 */
export default function ConfiguracionOperacionesPage() {
  const { canView, canWrite } = usePerm();
  const puedeEditar = canWrite('OPERACIONES');
  const [params, setParams] = useSearchParams();
  const pedida = params.get('pestana');
  const pestana: Pestana = PESTANAS.some((p) => p.key === pedida) ? (pedida as Pestana) : 'codigos';

  // Enlace viejo: la plantilla del informe mensual es de Contratación Pública (se movió allá el 2026-11-25).
  // Solo a quien tiene Contratación Pública; los demás se quedan en la configuración de Operaciones.
  if (pedida === 'informe' && canView('CONTRATACION_PUBLICA')) return <Navigate to="/contratacion-publica/configuracion?pestana=informe" replace />;
  // Enlace viejo: la configuración de los viajes se movió al menú Custodias (conserva la sub-pestaña).
  if (pedida === 'custodias') {
    const sub = params.get('sub');
    return <Navigate to={sub ? `/custodias/configuracion?sub=${encodeURIComponent(sub)}` : '/custodias/configuracion'} replace />;
  }

  return (
    <div className="page-container">
      <OperacionesPageHeader
        pantalla="configuracion"
        title="Configuración"
        description="Lo que se ajusta una vez: los códigos y el horario de los turnos, la app del guardia (celulares, PIN, puestos, consignas y llegada) y el plazo del mantenimiento de las armas. La configuración de los viajes de custodia está en el menú Custodias."
      />

      <PageTabs
        label="Configuración de Operaciones"
        tabs={PESTANAS}
        value={pestana}
        onChange={(key) => setParams({ pestana: key }, { replace: true })}
      />

      {pestana === 'codigos' && <CodigosTurnoConfig />}
      {pestana === 'horas' && <><AvisoHorasCodigos enConfiguracion /><HorasTurnoModal embebido puedeEditar={puedeEditar} /></>}
      {pestana === 'guardia' && <AppGuardiaConfig puedeEscribir={puedeEditar} />}
      {pestana === 'inventario' && <InventarioConfig puedeEscribir={puedeEditar} />}
      {pestana === 'correo' && <CorreoEnvioPanel modulo="OPERACIONES" />}
    </div>
  );
}

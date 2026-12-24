import PersonalFieldsConfigModal from './PersonalFieldsConfigModal';

type Tab = 'GENERALES' | 'LABORALES' | 'DOCUMENTOS';

const PESTANA: Record<Tab, string> = { GENERALES: 'generales', LABORALES: 'laborales', DOCUMENTOS: 'documentos' };

/**
 * Configuración de Personal Administrativo: los campos de la ficha (Datos generales con su Contacto de emergencia, y
 * Datos laborales) y los Documentos requeridos, en las mismas pestañas que la ficha. Desde 2026-12-24 es la misma ventana
 * que la de Guardias (PersonalFieldsConfigModal con scope PERSONAL_ADMIN), así que se ordena, se mueve y se avisa igual.
 */
export default function AdministrativeStaffConfigModal({
  initialTab = 'GENERALES',
  onClose,
  onFieldsChanged,
}: {
  initialTab?: Tab;
  onClose: () => void;
  onFieldsChanged: () => void;
}) {
  return <PersonalFieldsConfigModal scope="PERSONAL_ADMIN" pestanaInicial={PESTANA[initialTab]} onClose={onClose} onChanged={onFieldsChanged} />;
}

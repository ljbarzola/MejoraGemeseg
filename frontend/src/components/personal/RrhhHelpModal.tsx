import { ComoFuncionaVentana, type AyudaContenido } from '../common/ComoFuncionaPanel';

// «Cómo funciona Recursos Humanos» (rehecho 2026-12-11): corto, por pasos y con el flujo acordado entre módulos.
const AYUDA: AyudaContenido = {
  titulo: 'Cómo funciona Recursos Humanos',
  modulo: 'RRHH',
  quien: 'el equipo de Recursos Humanos. Aquí se registra a las personas y se cuida su documentación.',
  pasos: [
    {
      pantalla: 'Reclutamiento',
      menu: 'Recursos Humanos → Reclutamiento',
      accion: 'Publicas la vacante, revisas a quienes se postulan con sus documentos y pulsas «Marcar como Contratado» en quien entra.',
      resultado: 'La persona pasa al Listado de Guardias, todavía sin entidad.',
    },
    {
      pantalla: 'Listado de Guardias',
      menu: 'Recursos Humanos → Listado de Guardias',
      accion: 'Con «Nueva persona» registras a quien no pasó por Reclutamiento; abres cada ficha para completar sus datos y registras las salidas.',
      resultado: 'Queda un solo listado de personas. Operaciones y Custodias lo usan para elegir guardias, y desde un puesto de Operaciones se les asigna su lugar de trabajo.',
    },
    {
      pantalla: 'Entidades y Requisitos',
      menu: 'Recursos Humanos → Entidades y Requisitos',
      accion: 'Revisas qué documentos exige cada entidad. Las entidades se crean solas al sincronizar Drive.',
      resultado: 'Cumplimiento ya sabe qué revisar en cada guardia.',
    },
    {
      pantalla: 'Cumplimiento',
      menu: 'Recursos Humanos → Cumplimiento',
      accion: 'Ves el semáforo de documentos de cada guardia, apruebas o rechazas con un motivo y envías recordatorios.',
      resultado: 'Cada guardia queda «al día», «por vencer» o «vencido».',
    },
    {
      pantalla: 'Contratos',
      menu: 'Recursos Humanos → Contratos',
      accion: 'Eliges una plantilla de Word y a la persona (o «Llenar a mano»), revisas los datos y generas el documento.',
      resultado: 'Sale el contrato laboral en PDF, guardado en Drive. No son los contratos de clientes: esos están en Contratación Pública.',
    },
    {
      pantalla: 'Dashboard de Personal',
      menu: 'Recursos Humanos → Dashboard',
      accion: 'Eliges «Perfil del personal» (cuántas personas hay por sexo, edad, antigüedad, provincia, cargo, entidad y entrenamiento) o «Altas y salidas» (quién entró, quién salió y por qué, mes a mes). Filtras por activos o inactivos, entidad y provincia, y pulsas una cifra para ver a las personas.',
      resultado: 'Ves los recuentos al día y quién está detrás de cada número, y puedes bajarlos a Excel. A quien le falte un dato (sexo, nacimiento) lo ves en «Sin dato» y lo completas desde su ficha.',
    },
    {
      pantalla: 'Historial',
      menu: 'Recursos Humanos → Historial',
      accion: 'Consultas los cambios de entidad, las entradas y las salidas de una persona.',
      resultado: 'Ves su recorrido completo sin buscar entidad por entidad.',
    },
  ],
  tambien: {
    texto: 'Personal Administrativo (misma revisión de documentos, para el personal de oficina), Capacitaciones, Buzón de Quejas y Sugerencias y Encuestas funcionan aparte y no dependen de los pasos de arriba.',
  },
};

export default function RrhhHelpModal({ onClose }: { onClose: () => void }) {
  return <ComoFuncionaVentana contenido={AYUDA} onClose={onClose} />;
}

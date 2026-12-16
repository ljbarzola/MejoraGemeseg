import ComoFuncionaBoton, { type AyudaContenido } from '../common/ComoFuncionaPanel';

// Panel «Cómo funciona» de Operaciones (rehecho 2026-12-11). Es el mismo en todas las pantallas del módulo
// y marca «Estás aquí» en la pantalla desde la que se abrió.

export type PantallaOperaciones = 'resumen' | 'entidades' | 'contratos' | 'horarios' | 'bitacoras' | 'supervision' | 'inventario' | 'guardias' | 'configuracion';

const AYUDA: AyudaContenido = {
  titulo: 'Cómo funciona Operaciones',
  modulo: 'OPERACIONES',
  quien: 'el equipo de Operaciones: arma los horarios, asigna los guardias a los puestos y controla lo que pasa cada día. Los viajes de custodia tienen su propio menú, «Custodias».',
  pasos: [
    {
      claves: ['entidades', 'contratos'],
      pantalla: 'Entidades y contratos',
      menu: 'Operaciones → Entidades / Contratos',
      accion: 'Consultas las entidades y los contratos que gestiona Contratación Pública. Abres un contrato y, en la pestaña «Puestos», usas «Editar / asignar guardias» en el menú de cada puesto.',
      resultado: 'Cada puesto queda con su equipo de guardias.',
    },
    {
      claves: ['guardias'],
      pantalla: 'Guardias',
      menu: 'Operaciones → Guardias',
      accion: 'Ves el listado de personal de seguridad. Es el mismo que mantiene Recursos Humanos: «Nueva persona» y «Editar» abren la misma ficha que en RRHH, y si la persona ya existe la app te avisa.',
      resultado: 'Tienes a quién elegir para cada puesto, horario y bitácora.',
    },
    {
      claves: ['horarios'],
      pantalla: 'Horarios',
      menu: 'Operaciones → Horarios',
      accion: 'Con «Nuevo horario» eliges el contrato y las fechas, y llenas la grilla de guardias por día con los códigos de turno (D, N, L). Lo envías para aprobación.',
      resultado: 'El horario pasa de Borrador a Enviado y Aprobado, y dice quién debe estar en cada puesto.',
    },
    {
      claves: ['bitacoras'],
      pantalla: 'Bitácoras',
      menu: 'Operaciones → Bitácoras',
      accion: 'Subes la foto de la hoja que llena el guardia en el puesto.',
      resultado: 'El sistema la lee y la compara con el horario: avisa si falta alguien o si apareció otra persona.',
    },
    {
      claves: ['supervision'],
      pantalla: 'Supervisión',
      menu: 'Operaciones → Supervisión',
      accion: 'En «Supervisores» ves a las personas del padrón con cargo «Supervisor» y les asignas sus puestos fijos. «Nuevo cronograma» parte de esa asignación. En «Mis visitas de hoy», cada supervisor toca «Registrar visita» (el celular toma su ubicación en ese momento) y en «Camioneta» anota la salida y la llegada.',
      resultado: 'Queda lo que realmente se visitó (en el puesto o fuera), el % de cumplimiento, los recorridos de la camioneta y un aviso en la campana de los puestos sin visita.',
    },
    {
      claves: ['resumen'],
      pantalla: 'Resumen',
      menu: 'Operaciones → Resumen',
      accion: 'Cada día miras quién debe estar en cada puesto. Si alguien no llegó, pulsas «No llegó» o «Registrar falta» y luego «Buscar reemplazo».',
      resultado: 'La falta queda registrada y el puesto queda cubierto con quien elijas.',
    },
    {
      claves: ['inventario'],
      pantalla: 'Inventario',
      menu: 'Operaciones → Inventario',
      accion: 'Registras entradas, entregas, devoluciones y bajas de uniformes, armas y municiones.',
      resultado: 'El saldo se calcula solo y llega un aviso cuando un artículo está por agotarse.',
    },
  ],
  tambien: {
    claves: ['configuracion'],
    texto: 'En Configuración se ajusta una sola vez los códigos de turno, sus horas y la «App del guardia». Los informes mensuales están dentro de cada contrato.',
  },
};

// Botón + panel. Se pone dentro de `.header-actions` de cada pantalla (siempre el primero).
export default function OperacionesComoFunciona({ pantalla }: { pantalla: PantallaOperaciones }) {
  return <ComoFuncionaBoton contenido={AYUDA} actual={pantalla} descripcion="Cómo se trabaja en Operaciones, paso a paso" />;
}

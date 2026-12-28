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
      resultado: 'La falta queda registrada y el puesto queda cubierto con quien elijas. En «Hoy» y en «Puestos» ves el factor de supervisores: puestos ÷ supervisores por provincia, en verde, amarillo o rojo según el umbral (por defecto 2, se cambia ahí mismo).',
    },
    {
      claves: ['inventario'],
      pantalla: 'Inventario',
      menu: 'Operaciones → Inventario',
      accion: 'Arriba siempre ves cuánto hay en el rastrillo. Lo que se manda a un puesto o se le retira se hace en la pestaña «Por contrato» («Enviar» y «Retirar todo»). La dotación (uniformes, chalecos, radios y munición) se registra por cantidad en «Dotación»; las armas entran con «Nueva arma» y se mueven por serie. A los chalecos les pones vida útil para controlar su caducidad.',
      resultado: 'El saldo se calcula solo, llega un aviso cuando un artículo está por agotarse y el Resumen muestra los permisos vencidos o por vencer, las inspecciones pendientes y lo que toca reponer.',
    },
  ],
  tambien: {
    claves: ['configuracion'],
    texto: 'En Configuración se ajusta una sola vez los códigos de turno, sus horas y la «App del guardia». Los informes mensuales están dentro de cada contrato.',
  },
};

// Guía propia de Inventario (2026-12-15): quien abre «Cómo funciona» desde Inventario necesita esto, no el recorrido de todo Operaciones.
const AYUDA_INVENTARIO: AyudaContenido = {
  titulo: 'Cómo funciona Inventario',
  modulo: 'OPERACIONES',
  quien: 'el equipo de Operaciones que cuida la dotación y las armas: lo que llega, lo que se entrega a cada guardia o puesto y lo que toca reponer o renovar.',
  pasos: [
    {
      pantalla: 'Resumen',
      menu: 'Inventario → Resumen',
      accion: 'Miras las cifras de hoy (armas en mantenimiento, inspecciones, permisos vencidos o por vencer, dotación por reponer o vencida) y debajo una tarjeta por cada cosa que pide atención. Cada cifra abre su lista.',
      resultado: 'Sabes qué arma inspeccionar, qué permiso renovar, qué puesto vaciar y qué dotación reponer.',
    },
    {
      pantalla: 'Por contrato',
      menu: 'Inventario → Por contrato',
      accion: 'Cada contrato con sus puestos y lo que tiene cada uno. En un contrato vigente, «Enviar» le manda armas en condiciones y dotación del rastrillo. En uno terminado solo sale «Retirar todo»: revisas cada arma al recibirla y todo vuelve al rastrillo. Al abrir un puesto puedes mover un arma a otro guardia o puesto, o devolver parte de la dotación.',
      resultado: 'Todo queda en el historial de cada arma y en los movimientos de la dotación.',
    },
    {
      pantalla: 'Armas',
      menu: 'Inventario → Armas',
      accion: '«Nueva arma» registra un arma que entra por primera vez (compra, traspaso, donación) con sus permisos de tenencia y porte. Un arma que vuelve de un puesto o del taller no se registra de nuevo: en su fila usas «Devolver» o «Recibir». Cada fila muestra la acción que toca según su estado y en ⋯ el resto (inspección, mantenimiento, mover, baja).',
      resultado: 'Cada arma queda con su historial, sus permisos y sus plazos.',
    },
    {
      pantalla: 'Inspección',
      menu: 'Armas → ⋯ → Inspeccionar (o «Inspeccionar varias a la vez»)',
      accion: 'Anotas la fecha de la revisión, qué se revisó (seis puntos: bien o novedad), el resultado (apta o no apta) y qué encontraste.',
      resultado: 'La inspección del arma queda al día; si sale «No apta», el arma no se puede entregar hasta su mantenimiento. El plazo se cambia en Configuración → Inventario.',
    },
    {
      pantalla: 'Dotación',
      menu: 'Inventario → Dotación',
      accion: 'Con «Nuevo artículo» creas cada uniforme (una talla = un artículo), chaleco, radio o munición, con su mínimo y, si caduca, su vida útil. «Entrada» registra lo que llega; en ⋯ entregas, recibes devoluciones, ajustas el conteo, das de baja o editas.',
      resultado: 'Cada artículo muestra su existencia (en el rastrillo y entregada) y si toca reponer.',
    },
    {
      pantalla: 'Asignaciones',
      menu: 'Inventario → Asignaciones',
      accion: 'Buscas a un guardia o un puesto.',
      resultado: 'Ves junto todo lo que tiene (dotación y armas), desde cuándo y cuándo caduca.',
    },
  ],
};

// Botón + panel. Se pone dentro de `.header-actions` de cada pantalla (siempre el primero).
export default function OperacionesComoFunciona({ pantalla }: { pantalla: PantallaOperaciones }) {
  if (pantalla === 'inventario') {
    return <ComoFuncionaBoton contenido={AYUDA_INVENTARIO} actual={pantalla} descripcion="Cómo se trabaja en Inventario, paso a paso" />;
  }
  return <ComoFuncionaBoton contenido={AYUDA} actual={pantalla} descripcion="Cómo se trabaja en Operaciones, paso a paso" />;
}

import ComoFuncionaBoton, { type AyudaContenido } from '../common/ComoFuncionaPanel';

// Panel «Cómo funciona» de Contratación Pública (rehecho 2026-12-11). Es el mismo en todas las pantallas del
// módulo y marca «Estás aquí» en la pantalla desde la que se abrió.

export type PantallaCP = 'dashboard' | 'entidades' | 'contratos' | 'por-aprobar' | 'por-entregar' | 'configuracion';

const AYUDA: AyudaContenido = {
  titulo: 'Cómo funciona Contratación Pública',
  modulo: 'CP',
  quien: 'el equipo de Contratación Pública. Los documentos del mes los entregan también otras áreas (RRHH, Financiero, Operaciones y Legal).',
  pasos: [
    {
      claves: ['entidades'],
      pantalla: 'Entidades',
      menu: 'Contratación Pública → Entidades',
      accion: 'Con «Nueva Entidad» registras al cliente, público o privado. Los campos de la entidad y la carpeta de Drive se configuran en Contratación Pública → Configuración.',
      resultado: 'La entidad queda con su resumen y su carpeta en Drive.',
    },
    {
      claves: ['contratos'],
      pantalla: 'Contratos y puestos',
      menu: 'Contratación Pública → Contratos',
      accion: 'Con «Nuevo Contrato» eliges la entidad y llenas número, vigencia y valor. Luego abres el contrato y, en la pestaña «Puestos», creas cada puesto que se requiere.',
      resultado: 'Operaciones ve los mismos contratos y puestos para asignarles guardias y armar los horarios.',
    },
    {
      claves: ['por-entregar'],
      pantalla: 'Por entregar',
      menu: 'Contratación Pública → Por entregar',
      accion: 'Subes, con un archivo o un enlace, cada documento que te piden antes de su fecha límite.',
      resultado: 'El documento pasa a revisión.',
    },
    {
      claves: ['por-aprobar'],
      pantalla: 'Por aprobar',
      menu: 'Contratación Pública → Por aprobar',
      accion: 'Revisas los documentos entregados y los apruebas, o los rechazas con un motivo.',
      resultado: 'La persona recibe el aviso y los aprobados arman el informe mensual de la entidad.',
    },
    {
      claves: ['dashboard'],
      pantalla: 'Dashboard',
      menu: 'Contratación Pública → Dashboard',
      accion: 'Miras las cifras de todas las entidades: contratos vigentes, los que vencen pronto y los documentos que llegan a tiempo. El Resumen es la portada del informe del mes, siempre al día: cada cifra clave te lleva a su detalle (Facturación, Cartera y órdenes, CUR y cobros, Puestos y regiones, Entidades, Entregas). Arriba eliges el mes, el tipo de entidad y la región, iguales para todas las pestañas. El mes en curso y el siguiente salen como proyección y no se suman al acumulado del año. Cada tarjeta tiene un botón que abre su detalle con los mismos filtros. Con «Descargar informe» bajas el informe del mes en PDF o en hoja de cálculo.',
      resultado: 'Sabes dónde hay que actuar primero y el informe mensual sale sin armarlo a mano.',
    },
  ],
  tambien: {
    claves: ['configuracion'],
    texto: 'En Configuración se ajusta una sola vez los datos extra que se piden de cada entidad y la carpeta de Drive del módulo.',
  },
};

// Botón + panel. Se pone dentro de `.header-actions` de cada pantalla (siempre el primero).
export default function CPComoFunciona({ pantalla }: { pantalla: PantallaCP }) {
  return <ComoFuncionaBoton contenido={AYUDA} actual={pantalla} descripcion="Cómo se trabaja en Contratación Pública, paso a paso" />;
}

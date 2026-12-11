import ComoFuncionaBoton, { type AyudaContenido } from '../common/ComoFuncionaPanel';

// Panel «Cómo funciona» de Custodias (nuevo 2026-12-11). Es el mismo en las pantallas principales del módulo
// y marca «Estás aquí» en la pantalla desde la que se abrió.

export type PantallaCustodias = 'resumen' | 'viajes' | 'monitoreo' | 'clientes' | 'procedimientos' | 'configuracion';

const AYUDA: AyudaContenido = {
  titulo: 'Cómo funciona Custodias',
  modulo: 'CUSTODIAS',
  quien: 'el equipo de Custodias: escoltas de carga (hacienda, contenedores, VIP). Los custodios se eligen del mismo listado de personas que registra Recursos Humanos.',
  pasos: [
    {
      claves: ['clientes'],
      pantalla: 'Clientes',
      menu: 'Custodias → Clientes',
      accion: 'Agregas al cliente del servicio. Los que ganas en Ventas llegan solos.',
      resultado: 'El cliente queda disponible para elegirlo en un viaje.',
    },
    {
      claves: ['viajes'],
      pantalla: 'Viajes',
      menu: 'Custodias → Viajes',
      accion: 'Con «Nueva custodia» eliges el tipo de servicio, el cliente, la ruta, la salida y la llegada, el chofer y los custodios, y pulsas «Registrar custodia».',
      resultado: 'El viaje queda «Programado» con su guía asignada sola.',
    },
    {
      claves: ['monitoreo'],
      pantalla: 'Monitoreo',
      menu: 'Custodias → Monitoreo',
      accion: 'Dejas abierta esta pantalla mientras hay viajes: ves cuánto falta para cada marcación y dónde estuvo la última ubicación.',
      resultado: 'Las alertas abiertas salen primero y suena la sirena si hace falta atender una.',
    },
    {
      pantalla: 'Llegada y pago',
      menu: 'Contabilidad → Pagos',
      accion: 'El viaje pasa por «Listo para salir», «En camino» y «Llegó».',
      resultado: 'Solo los viajes que llegaron se pagan en Contabilidad.',
    },
    {
      claves: ['procedimientos'],
      pantalla: 'Procedimientos',
      menu: 'Custodias → Procedimientos',
      accion: 'Subes los permisos, procedimientos e instructivos.',
      resultado: 'Los custodios los consultan desde el celular, incluso sin señal.',
    },
    {
      claves: ['resumen'],
      pantalla: 'Resumen',
      menu: 'Custodias → Resumen',
      accion: 'Eliges el mes y miras cuántos viajes hubo, su estado, para qué clientes y con qué personal.',
      resultado: 'Ves cómo va el servicio de un vistazo.',
    },
  ],
  tambien: {
    claves: ['configuracion'],
    texto: 'En Configuración se ajusta una sola vez cómo se arma el viaje, el seguimiento, lo que se envía al cliente y los celulares.',
  },
};

// Botón + panel. Se pone dentro de `.header-actions` de cada pantalla (siempre el primero).
export default function CustodiasComoFunciona({ pantalla }: { pantalla: PantallaCustodias }) {
  return <ComoFuncionaBoton contenido={AYUDA} actual={pantalla} descripcion="Cómo se trabaja en Custodias, paso a paso" />;
}

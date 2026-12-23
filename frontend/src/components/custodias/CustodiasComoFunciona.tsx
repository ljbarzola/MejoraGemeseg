import ComoFuncionaBoton, { type AyudaContenido } from '../common/ComoFuncionaPanel';

// Panel «Cómo funciona» de Custodias (nuevo 2026-12-11). Es el mismo en las pantallas principales del módulo
// y marca «Estás aquí» en la pantalla desde la que se abrió.

export type PantallaCustodias = 'resumen' | 'viajes' | 'monitoreo' | 'clientes' | 'procedimientos' | 'configuracion' | 'guardias';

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
      accion: 'Dejas abierta esta pantalla mientras hay viajes. En la misma tabla ves dos grupos: «Por salir», donde inicias el viaje con «Iniciar ahora» unos minutos antes de la hora programada, y «En camino», con cuánto falta para cada marcación y dónde estuvo la última ubicación.',
      resultado: 'Si a la hora no se inició, arranca sola con la primera foto de salida; si pasan unos minutos sin inicio ni foto suena «Custodia sin iniciar» hasta que se atienda. Las demás alertas salen primero.',
    },
    {
      pantalla: 'Llegada, novedades para cobrar y pago',
      menu: 'Custodias → Viajes → detalle',
      accion: 'El viaje pasa por «Listo para salir», «En camino» y «Llegó». Si pasó algo que se debe cobrar (espera extra, km adicionales, gasto adicional, custodio extra, pernocta), en el detalle pulsas «Novedad para cobrar», aun con el viaje ya llegado. Nunca montos.',
      resultado: 'Contabilidad recibe un aviso y ve la novedad junto al viaje en Facturas → «Viajes por cobrar», donde pone el precio y factura. A los custodios se les paga en Contabilidad → Pagos.',
    },
    {
      claves: ['guardias'],
      pantalla: 'Guardias',
      menu: 'Custodias → Guardias',
      accion: 'Ves a las personas que pueden ir en un viaje (guardias y supervisores). Es el mismo listado que mantiene Recursos Humanos. Con «Nueva persona» agregas a quien falte; la columna «PIN app» dice si ya tiene PIN para entrar al celular de Custodias.',
      resultado: 'Tienes a quién elegir como chofer o custodio al crear un viaje. Los PIN se dan en Configuración → «Custodios con PIN».',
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
    texto: 'En Configuración se ajusta una sola vez cómo se arma el viaje, el seguimiento, lo que se envía al cliente y los PIN de los custodios.',
  },
};

// Botón + panel. Se pone dentro de `.header-actions` de cada pantalla (siempre el primero).
export default function CustodiasComoFunciona({ pantalla }: { pantalla: PantallaCustodias }) {
  return <ComoFuncionaBoton contenido={AYUDA} actual={pantalla} descripcion="Cómo se trabaja en Custodias, paso a paso" />;
}

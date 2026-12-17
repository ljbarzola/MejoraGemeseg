import ComoFuncionaBoton, { type AyudaContenido } from '../common/ComoFuncionaPanel';

// Panel «Cómo funciona» de Contabilidad (nuevo 2026-12-15). Va en el Dashboard y marca «Estás aquí» en la pantalla desde la que se abrió.

export type PantallaContabilidad = 'resumen' | 'facturas' | 'cobros' | 'conciliacion' | 'gastos' | 'caja-chica' | 'plan-cuentas';

const AYUDA: AyudaContenido = {
  titulo: 'Cómo funciona Contabilidad',
  modulo: 'CONTABILIDAD',
  quien: 'el equipo de Contabilidad. Las cifras salen de lo que se factura, se cobra, se compra y se paga en la plataforma: aquí no se escribe nada dos veces.',
  pasos: [
    {
      claves: ['resumen'],
      pantalla: 'Pendientes y recomendaciones',
      menu: 'Contabilidad → Dashboard',
      accion: 'Abres el Dashboard: arriba aparece la lista de lo que hay que atender (facturas vencidas, borradores, viajes sin tarifa, retenciones sin autorizar, certificado por vencer, banco sin conciliar, ATS con errores).',
      resultado: 'Cada línea trae un botón que te lleva directo a la pantalla donde se resuelve.',
    },
    {
      claves: ['facturas'],
      pantalla: 'Facturas',
      menu: 'Contabilidad → Facturas',
      accion: 'Creas la factura (a mano, desde una venta ganada, un contrato o viajes) y la emites.',
      resultado: 'La factura entra a la cartera: queda por cobrar hasta que se registre el pago.',
    },
    {
      claves: ['cobros'],
      pantalla: 'Cobros',
      menu: 'Contabilidad → Cobros',
      accion: 'Registras cada pago con su forma: transferencia, cheque, efectivo, tarjeta o débito.',
      resultado: 'La deuda del cliente baja y el Dashboard muestra en cuántos días promedio paga cada sector (público y privado).',
    },
    {
      claves: ['conciliacion'],
      pantalla: 'Conciliación',
      menu: 'Contabilidad → Conciliación',
      accion: 'Subes el extracto del banco y emparejas cada movimiento con su cobro o pago.',
      resultado: 'Lo conciliado cuenta como «Bancos» en el balance aproximado.',
    },
    {
      claves: ['gastos'],
      pantalla: 'Gastos y proveedores',
      menu: 'Contabilidad → Gastos',
      accion: 'Registras cada comprobante de compra; en viáticos y pasajes anotas el viaje o la guía y el medio de transporte.',
      resultado: 'El reporte de gastos muestra los rubros que suman el 60 % del gasto y lo que costó cada viaje.',
    },
    {
      claves: ['caja-chica'],
      pantalla: 'Caja chica',
      menu: 'Contabilidad → Caja chica',
      accion: 'Registras los gastos menores, los ingresos que entran a la caja y, al final, repones el fondo.',
      resultado: 'El saldo de la caja siempre es: fondo + ingresos − gastos sin reponer.',
    },
    {
      claves: ['plan-cuentas'],
      pantalla: 'Plan de cuentas',
      menu: 'Contabilidad → Plan de cuentas',
      accion: 'Eliges la empresa, cargas su plan desde una hoja de cálculo (o creas las cuentas una a una) y, en la otra pestaña, indicas qué cuenta usa cada categoría de gasto.',
      resultado: 'Cada gasto de esa empresa muestra su cuenta contable. Importar nunca borra cuentas, y el último cambio se puede deshacer.',
    },
  ],
  tambien: {
    claves: ['resumen'],
    texto: 'El balance de «Activo y pasivo» del Dashboard es APROXIMADO: usa lo que la plataforma ya sabe. El balance exacto llegará cuando se registren los asientos sobre el plan de cuentas.',
  },
};

// Botón + panel. Va dentro de `.header-actions` de la pantalla (siempre el primero).
export default function ContabilidadComoFunciona({ pantalla }: { pantalla: PantallaContabilidad }) {
  return <ComoFuncionaBoton contenido={AYUDA} actual={pantalla} descripcion="Cómo se trabaja en Contabilidad, paso a paso" />;
}

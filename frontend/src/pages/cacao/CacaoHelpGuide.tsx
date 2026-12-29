import { useNavigate } from 'react-router-dom';
import { useCompany } from '../../contexts/ThemeContext';
import { ArrowRight } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import { Tarjeta } from './ui';
import './CacaoHelpGuide.css';
import { usePuedeIr } from '../../hooks/usePuedeIr';

const STEPS = [
  {
    num: 1,
    title: 'Configuración inicial',
    description: 'Tu empresa empieza sin nada cargado: antes de registrar la primera compra, deja listo lo propio de tu empresa.',
    details: [
      { label: 'Proveedores', desc: 'Registra cada proveedor con su nombre (lo único obligatorio), identificación (cédula, RUC o pasaporte, que no se repite entre proveedores), contacto, correo, dirección, condiciones de pago, cuenta bancaria (banco, tipo, número y titular) y una calificación de 1 a 5 estrellas. Los proveedores aparecerán al crear recepciones y liquidaciones.', path: '/cacao/suppliers' },
      { label: 'Documentos del proveedor', desc: 'Con el clip de la fila de cada proveedor adjuntas su cédula, RUC, certificados u otros papeles (PDF o imagen de hasta 10 MB) y los abres cuando los necesites. Subir y borrar es del administrador.', path: '/cacao/suppliers' },
      { label: 'Anticipos', desc: 'Si le adelantas dinero a un proveedor, regístralo en Pagos a proveedores → Anticipos (o con el monedero de su fila en Proveedores): fecha, monto, cómo se entregó y una referencia. La lista muestra, por proveedor, lo anticipado, lo ya descontado y el saldo, que se descuenta al liquidarle. Es parte del permiso «Cacao · Pagos y cobros».', path: '/cacao/anticipos' },
      { label: 'Clientes / Exportadores', desc: 'Registra los destinos de exportación: nombre, país, RUC o cédula y contacto. Se usarán al crear embarques. Si repites un RUC o cédula, el sistema avisa.', path: '/cacao/clients' },
      { label: 'Calidades de cacao', desc: 'Crea las calidades que maneja tu empresa con sus descuentos por humedad e impurezas, y si tienen precio fijo o provisional. También puedes poner el «Precio normal (mín.–máx.)» en $/kg: si una recepción trae un precio fuera de ese rango, el sistema pide confirmar. Está en Configuración → Calidades.', path: '/cacao/configuracion?tab=calidades' },
      { label: 'Unidades de medida', desc: 'Indica cuánto pesa un saco en tu empresa. Solo hace falta si compras o vendes en sacos; las toneladas, los quintales (100 libras) y los kilos no necesitan configuración.', path: '/cacao/configuracion?tab=unidades' },
      { label: 'Plazos', desc: 'Define en cuántos días se paga a un proveedor y en cuántos se cobra a un cliente. Cada liquidación y cada embarque puede cambiar el suyo.', path: '/cacao/configuracion?tab=plazos' },
      { label: 'Motivos (opcional)', desc: 'Arma tu lista de motivos para rechazar o anular liquidaciones y pagos, marcar entregas como «No liquidar» y anular recepciones y embarques. Si no armas ninguna, el motivo se escribe a mano.', path: '/cacao/configuracion?tab=motivos' },
    ],
    tip: 'El menú tiene tres grupos: Acopio (proveedores, recepciones y lotes), Pagos a proveedores (liquidaciones, anticipos, cuentas por pagar y fijaciones) y Ventas (clientes, embarques y cuentas por cobrar). El dinero tiene su propio permiso, «Cacao · Pagos y cobros»: sin él, esas pantallas no aparecen. El Dashboard (pestañas «Acopio» y «Dinero») y Reportes resumen lo recibido, lo comprado, lo vendido y lo que vence; las listas se pueden buscar y exportar. El sistema no trae calidades, pesos, plazos, motivos ni precio ICE de fábrica: son los de tu empresa. El Dashboard te muestra qué pasos te faltan.',
  },
  {
    num: 2,
    title: 'Recepción de cacao (ingreso a inventario)',
    description: 'Cada vez que un proveedor entrega cacao, registra una recepción en Recepciones → «Nueva recepción» (se abre en una ventana). El sistema genera automáticamente un lote que viajará por todo el sistema.',
    details: [
      { label: 'Datos que registra', desc: 'Fecha, proveedor, guía de remisión, unidad de medida (TON/QQ/KG/SACO), peso bruto, tara, humedad %, impurezas %, calidad, precio provisional y diferencial pactado.' },
      { label: 'No liquidar', desc: 'Si una entrega no se le va a pagar al proveedor, en Recepciones pulsa «No liquidar» e indica el motivo: la entrega queda como «Excluida» (de la liquidación), deja de ofrecerse al liquidar y queda registrado quién, cuándo y por qué. «Reabrir» la devuelve. No se puede marcar «No liquidar» una entrega que ya está liquidada por completo.' },
      { label: 'Anular por error', desc: 'Si registraste mal una recepción, anúlala desde el menú «⋯» de su fila en Recepciones (solo administradores): el lote queda en cero. Solo se puede si no se ha liquidado, embarcado ni fijado su precio. Un embarque mal registrado se anula con «Anular embarque» en su detalle: los kilos vuelven a sus lotes y la cuenta por cobrar se anula (si ya tiene cobros, primero anúlalos).' },
      { label: 'Punto de acopio', desc: 'Si tu empresa recibe cacao en varias sucursales, créalas en Configuración → Puntos de acopio. Desde ese momento, cada recepción debe decir en cuál se recibió, y Recepciones muestra la columna «Punto de acopio». Sin puntos creados, no se pide.' },
      { label: 'Ticket de pesaje (opcional)', desc: 'Número de ticket (no se repite en tu empresa), perfil de pesaje (por bultos o en báscula), chofer y placa del vehículo. En Recepciones puedes mostrar u ocultar estas columnas con «Columnas».' },
      { label: 'Conversión automática', desc: 'Si registras en Toneladas, Quintales o Sacos, el sistema convierte automáticamente a Kilogramos para el kárdex y el lote (un quintal son 100 libras, 45,3592 kg; el saco pesa lo que configuró tu empresa). La unidad original queda registrada para consulta.' },
      { label: 'Varias pesadas en un ticket', desc: 'Si el mismo cacao se pesó por tandas, marca «Pesar por tandas» y anota cada pesada con su bruto y su tara (con «+ Agregar pesada»). El sistema suma todas: es una sola recepción, una sola calidad y un solo lote. En el detalle del lote ves cada pesada, y Recepciones puede mostrar la columna «Pesadas» con «Columnas».' },
      { label: 'Ticket sin proveedor', desc: 'Si el camión llegó a la báscula y todavía no sabes de quién es, marca «Sin proveedor todavía». El ticket entra a inventario a nombre de «Sin proveedor» y no se puede liquidar. En Recepciones aparece la etiqueta «Sin proveedor» y el botón «Asignar proveedor» en su fila (administrador o gerente): al asignarlo queda registrado quién y cuándo, y desde ese momento se liquida como cualquier otro ticket.' },
      { label: 'Calificación %', desc: 'Un solo porcentaje por ticket que descuenta peso al liquidar, además de la humedad y las impurezas (opcional; si queda vacío es 0). Al liquidar se propone la del ticket y puedes cambiarla por lote.' },
      { label: 'Entrega en consignación', desc: 'Marca la casilla «Entrega en consignación» cuando el cacao se le paga al proveedor después de venderlo. Es solo una marca: la lista de Recepciones muestra la columna «Consignación» (con filtro) y el detalle del lote lo indica, pero no cambia cómo se liquida.' },
      { label: 'Lote generado', desc: 'El sistema asigna un código (ej: LOTE-2026-001) que identificará este cacao en liquidaciones, fijaciones, kárdex y embarques.' },
      { label: 'Precio', desc: 'Si la calidad tiene precio fijo, se asigna automáticamente. Si no ves el campo de precio es porque tu usuario no tiene «Cacao · Pagos y cobros»: registra la recepción igual y quien maneja los pagos pone el precio después desde «⋯ → Poner precio» en Recepciones. Si la calidad es provisional, escribe el precio por kg con el que se le va a pagar: ese precio es el que usa la liquidación y con el que se valora el lote (sin precio, la liquidación sale en $0 y no se puede aprobar). Si la calidad tiene un rango de precio y el que escribes queda fuera, el sistema avisa y te deja corregirlo o registrarlo igual.' },
    ],
    path: '/cacao/receptions/new',
    tip: 'Siempre verifica que la guía de remisión sea única. El peso neto se calcula automáticamente (Bruto - Tara).',
  },
  {
    num: 3,
    title: 'Liquidación de compra',
    description: 'Se registra en Liquidaciones → «Nueva liquidación» (una ventana). Cierra la recepción: aplica descuentos de calidad y calcula el valor neto a pagar al proveedor. La cuenta por pagar se genera cuando un gerente aprueba la liquidación.',
    details: [
      { label: 'Proceso', desc: 'Selecciona el proveedor y el periodo. El sistema muestra los lotes de ese proveedor con el peso que aún está pendiente de liquidar; no deja liquidar dos veces el mismo peso.' },
      { label: 'Descuentos', desc: 'Los descuentos de humedad e impurezas se proponen con lo MEDIDO en la recepción (el ticket de pesaje); solo si el lote no trae medición se usa el porcentaje de su calidad. Debajo de cada casilla se ve el porcentaje medido y el de la calidad, y puedes editarlos por lote (también la rebaja de precio por calidad); el botón ↺ vuelve a lo medido. Peso neto = peso × (1 − descuento %). Si descuentas menos de lo medido, la ventana te avisa. Se muestra el desglose completo.' },
      { label: 'Resultado', desc: 'Peso a pagar (peso neto menos descuentos) × precio/kg = subtotal por lote. Total = monto a pagar al proveedor, calculado por el sistema al guardar. La liquidación queda "Por aprobar".' },
      { label: 'Agrupación', desc: 'Una liquidación puede agrupar varios lotes del mismo proveedor en un periodo determinado. También se indica el plazo de pago en días (30 por defecto).' },
      { label: 'Aprobar varias a la vez', desc: 'En la lista de Liquidaciones marca las casillas de las pendientes (o usa «Seleccionar por aprobar») y pulsa «Aprobar seleccionadas». Cada una sigue la misma regla: no la aprueba quien la creó. Al terminar te dice cuáles se aprobaron y cuáles no, y por qué.' },
      { label: 'Anticipo del proveedor', desc: 'Si el proveedor tiene anticipos por descontar, la ventana propone descontar todo su saldo (puedes bajarlo). No cambia el valor del cacao: cambia lo que se le debe pagar, y la cuenta por pagar nace por «valor del cacao menos anticipo». No puede superar el saldo ni cubrir toda la liquidación. Si la liquidación se rechaza o se anula, el anticipo vuelve a su saldo.' },
      { label: 'Forma de pago prevista', desc: 'Opcional: indica cómo piensas pagar lo que queda (transferencia, efectivo, cheque o crédito a plazo). Si la llenas, tiene que sumar exactamente lo que se debe pagar; el sistema te dice cuánto falta o sobra. El pago real se sigue registrando en Cuentas por pagar.' },
      { label: 'Aprobación', desc: 'Un gerente (o administrador) distinto de quien la creó la aprueba o la rechaza con un motivo. Al aprobarla nace la cuenta por pagar. Una liquidación en $0 no se puede aprobar. Si se aprobó por error y aún no tiene pagos, puede anularse (se anulan también sus solicitudes de pago abiertas). En Configuración → Pagos el administrador puede fijar un monto: las liquidaciones que lo superen solo las aprueba un administrador; las demás, también un gerente.' },
    ],
    path: '/cacao/settlements/new',
    tip: 'Revisa el desglose de descuentos antes de confirmar. La cuenta por pagar solo se genera cuando otra persona aprueba la liquidación.',
  },
  {
    num: 4,
    title: 'Fijación de precio',
    description: 'Registro del precio que acordaste con el proveedor para un lote comprado a precio provisional. Es informativo: sirve para controlar cuánto cacao tienes sin fijar, pero no cambia el costo del lote ni lo que se paga.',
    details: [
      { label: 'Exposición abierta', desc: 'Los lotes comprados a precio provisional que todavía no tienen precio definitivo: su valor puede subir o bajar. Arriba eliges ver «Por fijar», «Fijadas», «Borradas» o «Todas».' },
      { label: 'Cómo fijar', desc: 'Pulsa «Nueva fijación», elige el lote y escribe el precio definitivo en $/qq o $/kg: queda fijado en ese mismo paso. Solo se ofrecen lotes con precio provisional que todavía no se liquidan; un lote liquidado o pagado ya no se puede fijar. El precio ICE y el diferencial se guardan como referencia.' },
      { label: 'Qué NO hace', desc: 'La fijación no cambia el costo del lote, ni lo que se paga en la liquidación, ni el kárdex, ni la ganancia de los embarques. La liquidación se paga al precio que tiene el lote desde la recepción; si el precio fijado es distinto, la pantalla de liquidación te lo avisa para que lo revises antes de aprobar.' },
      { label: 'Corregir', desc: 'Si te equivocaste, edita la fijación o bórrala desde el menú «⋯» de su fila (solo administradores): pide un motivo y queda registrada como «Borrada». Borrar una fijación no mueve dinero.' },
    ],
    path: '/cacao/price-fixings',
    tip: 'Fija el precio antes de liquidar el lote: después de liquidarlo ya no se puede.',
  },
  {
    num: 5,
    title: 'Kárdex (integrado en Lotes)',
    description: 'El kárdex está integrado en la sección de Lotes. Haz clic en «Ver kárdex» de cualquier lote para ver su historial de movimientos de entrada y salida.',
    details: [
      { label: 'Método', desc: 'Costeo promedio ponderado. Cada entrada recalcula el costo promedio del lote.' },
      { label: 'Entradas', desc: 'Se registran automáticamente al crear una recepción.' },
      { label: 'Salidas', desc: 'Se registran automáticamente al crear un embarque. Descuenta del saldo.' },
      { label: 'Cómo acceder', desc: 'Ve a Lotes → haz clic en «Ver kárdex» → ve el detalle con entradas, salidas y saldos. Puedes descargar en PDF.' },
      { label: 'Merma de secado', desc: 'En el detalle del lote, el administrador puede anotar el peso después de secar. El sistema calcula cuánto se perdió contra lo recibido, en kg y en %, y la lista de Lotes muestra la columna «Merma %». Es solo un dato de control: no cambia el kárdex ni lo que se paga al proveedor.' },
    ],
    path: '/cacao/lots',
    tip: 'El kárdex siempre está en kilogramos. Puedes descargar el reporte en PDF desde el detalle del lote.',
  },
  {
    num: 6,
    title: 'Embarque / exportación (salida de inventario)',
    description: 'Registra la venta o exportación de cacao en Embarques → «Nuevo embarque» (una ventana; solo con el permiso «Cacao · Pagos y cobros»; sin él puedes ver los embarques, pero sin precios ni montos). Descuenta del kárdex por lote, calcula el costo de venta y genera la cuenta por cobrar.',
    details: [
      { label: 'Datos que registra', desc: 'Fecha, cliente, referencia del contrato, unidad de venta (TON/KG/SACO), lotes a embarcar con cantidades.' },
      { label: 'Conversión', desc: 'Si vendes en Sacos, el sistema convierte a kg para validar contra el kárdex y registrar la salida.' },
      { label: 'Precio de venta', desc: 'Es el precio al que vendes; lo escribes tú. La «ganancia sobre costo» (cuánto ganas sobre lo que costó el cacao) se muestra en tiempo real.' },
      { label: 'Resultado', desc: 'Descuenta del kárdex, actualiza el estado del lote (si se agota se cierra), y genera la cuenta por cobrar.' },
    ],
    path: '/cacao/shipments/new',
    tip: 'Verifica que el lote tenga suficiente saldo antes de embarcar. El sistema valida esto automáticamente.',
  },
  {
    num: 7,
    title: 'Cuentas por pagar',
    description: 'Se generan cuando se aprueba una liquidación de compra. Controla pagos parciales, saldos y antigüedad.',
    details: [
      { label: 'Origen', desc: 'Cada liquidación aprobada crea una cuenta por pagar con el monto total a pagar al proveedor. Una liquidación anulada anula también su cuenta por pagar.' },
      { label: 'Pagos', desc: 'Registra pagos parciales o totales (no se puede pagar más que el saldo). El sistema actualiza el saldo automáticamente. El botón "Pagos" muestra el historial y permite anular un pago registrado por error, indicando el motivo.' },
      { label: 'Autorización de pagos (opcional)', desc: 'Si tu empresa lo activa en Configuración → Pagos, pagar tiene tres pasos: alguien SOLICITA el pago (botón «Solicitar»), otra persona lo AUTORIZA (o lo rechaza con motivo; nunca quien lo pidió) y el administrador lo PAGA. Se ven en la pestaña «Solicitudes de pago», con quién hizo cada paso y cuándo. Mientras la autorización esté activa, el pago directo no está disponible.' },
      { label: 'Filtros', desc: 'Puedes ver por proveedor, estado (pendiente/pagado), y antigüedad de saldos.' },
    ],
    path: '/cacao/payables',
    tip: 'Revisa la antigüedad de saldos para identificar pagos vencidos.',
  },
  {
    num: 8,
    title: 'Cuentas por cobrar',
    description: 'Generadas automáticamente por los embarques/exportaciones. Controla cobros, saldos y antigüedad.',
    details: [
      { label: 'Origen', desc: 'Cada embarque crea una cuenta por cobrar con el monto total a cobrar al cliente.' },
      { label: 'Cobros', desc: 'Registra cobros parciales o totales (no se puede cobrar más que el saldo). El botón "Cobros" muestra el historial y permite anular un cobro registrado por error, indicando el motivo.' },
      { label: 'Filtros', desc: 'Puedes ver por cliente, estado, y antigüedad de saldos.' },
    ],
    path: '/cacao/receivables',
    tip: 'Monitorea los saldos vencidos para mejorar la gestión de cobro.',
  },
  {
    num: 9,
    title: 'Agente de Cacao (el asistente del chat)',
    description: 'Un asistente de inteligencia artificial que explica cómo se hace cada cosa en Cacao y consulta los datos de tu empresa. Lo encuentras en el botón del chat, eligiendo «Agente de Cacao» en el selector de agentes.',
    details: [
      { label: 'Cómo se hace', desc: 'Pregúntale «¿cómo registro una liquidación con anticipo?» o «¿cómo registro una recepción por tandas?» y te lo explica paso a paso con los nombres de los botones de esta guía.' },
      { label: 'Por qué no me deja', desc: 'Si el sistema no te deja aprobar, pagar o guardar algo, pregúntale por qué: te dice la regla (por ejemplo, que la liquidación la aprueba otra persona o que lo que supera el monto del administrador solo lo aprueba un administrador) y qué hacer.' },
      { label: 'Datos de tu empresa', desc: 'Te dice, por ejemplo, cuánto se le debe a un proveedor y su saldo de anticipos, qué liquidaciones faltan por aprobar, qué cuentas por pagar están vencidas, qué lotes y recepciones hay, el precio promedio por calidad y qué proveedores no tienen cuenta bancaria ni documentos. Siempre con fecha, y si algo no está registrado te dice «no consta».' },
      { label: 'Qué no hace', desc: 'Solo consulta y explica: no aprueba, no paga ni crea registros; eso lo haces tú en cada pantalla. Solo ve los datos de tu empresa y solo lo ve quien tiene acceso a Cacao. Tiene un límite de 30 mensajes por día.' },
    ],
    tip: 'Pregúntale con el nombre del proveedor tal como está en la lista: «¿Cuánto le debemos a Juan Pérez?».',
  },
];

const FLOW = [
  { from: 'Proveedor', to: 'Recepción', label: 'Entrega cacao' },
  { from: 'Recepción', to: 'Lote', label: 'Se genera lote' },
  { from: 'Lote', to: 'Liquidación', label: 'Se aplica descuentos' },
  { from: 'Liquidación', to: 'Cuenta por pagar', label: 'Al aprobarla, nace la deuda' },
  { from: 'Lote', to: 'Fijación', label: 'Se fija precio' },
  { from: 'Lote', to: 'Embarque', label: 'Se vende/exporta' },
  { from: 'Embarque', to: 'Cuenta por cobrar', label: 'Se genera cobro' },
  { from: 'Embarque', to: 'Kárdex', label: 'Descuenta inventario' },
];

const GLOSARIO = [
  { term: 'Lote', def: 'Unidad de cacao que viaja por todo el sistema. Se genera automáticamente al crear una recepción.' },
  { term: 'Kárdex', def: 'La libreta de un lote: registro de cada movimiento de entrada/salida de inventario por lote. Siempre en kilogramos.' },
  { term: 'Costo promedio', def: 'Costo por kilogramo calculado con el método de promedio ponderado.' },
  { term: 'Diferencial', def: 'Monto pactado ($/T) sobre el precio de referencia del mercado. Se guarda como dato de la fijación de precio; no cambia lo que se paga.' },
  { term: 'Fijación', def: 'Fijar el precio es acordar con el proveedor cuánto se paga al final por un cacao comprado a precio provisional. Es un registro informativo del precio definitivo acordado con el proveedor para un lote comprado a precio provisional. No cambia el costo del lote ni lo que se paga.' },
  { term: 'Liquidación', def: 'Cierre contable de una recepción: aplica descuentos y calcula lo que se debe al proveedor. Debe aprobarla un gerente antes de poder pagarse.' },
  { term: 'Pagos y cobros', def: 'Permiso aparte de Cacao para ver y mover el dinero: liquidaciones, anticipos, cuentas por pagar y por cobrar, fijaciones y la pestaña «Dinero» del dashboard. Se suma al permiso de Cacao.' },
  { term: 'Anticipo', def: 'Dinero que le adelantas a un proveedor y se le descuenta cuando le liquidas. Su saldo es lo anticipado menos lo ya descontado.' },
  { term: 'Consignación', def: 'Entrega de cacao que se le paga al proveedor después de venderla. En el sistema es una marca en la recepción.' },
  { term: 'Merma', def: 'Peso que pierde el cacao al secarse, medido contra lo recibido.' },
  { term: 'Cuenta por pagar', def: 'Deuda con un proveedor que se genera al aprobar una liquidación de compra.' },
  { term: 'Cuenta por cobrar', def: 'Lo que un cliente te debe por un embarque o exportación.' },
  { term: 'Unidad de medida', def: 'TON (toneladas = 1000 kg), QQ (quintales = 100 libras = 45,3592 kg), KG (kilogramos), SACO (sacos: el peso lo defines tú en Configuración → Unidades de medida).' },
  { term: 'Guía de remisión', def: 'Documento fiscal que acompaña al cacao al momento de la entrega. Número único por recepción.' },
];

export default function CacaoHelpGuide() {
  const puedeIr = usePuedeIr();
  const navigate = useNavigate();
  const { theme } = useCompany();

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Guía del módulo"
        description="Cómo se conectan las secciones de Cacao, de la compra al proveedor hasta el cobro al cliente."
        actions={<button className="btn-secondary" onClick={() => navigate('/cacao')}>Ir al Dashboard</button>}
      />

      <div className="cc-guia">
        <Tarjeta titulo="Bienvenido al módulo de Cacao">
          <p style={{ fontSize: '0.9rem', lineHeight: 1.65, margin: 0, color: '#4a5568', maxWidth: 900 }}>
            Este módulo controla el flujo completo del cacao de {theme.name}: desde la recepción del grano del proveedor hasta la exportación al cliente final.
            Cada paso está conectado: un cambio en recepción afecta el lote, el lote afecta la liquidación, la liquidación, una vez aprobada, genera la cuenta por pagar, y así sucesivamente.
          </p>
        </Tarjeta>

        <Tarjeta titulo="Flujo del sistema">
          <ol className="cc-flujo">
            {FLOW.map((f, i) => (
              <li key={i} className="cc-flujo-item">
                <span className="cc-flujo-nodo">{f.from}</span>
                <span className="cc-flujo-paso"><ArrowRight size={14} aria-hidden /><small>{f.label}</small></span>
                <span className="cc-flujo-nodo">{f.to}</span>
              </li>
            ))}
          </ol>
        </Tarjeta>

        <h2 className="cc-guia-titulo">Guía paso a paso</h2>

        {STEPS.map((step) => (
          <section key={step.num} className="cc-ficha-tarjeta">
            <div className="cc-seccion-cab" style={{ alignItems: 'center', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <span className="cc-guia-num" aria-hidden>{step.num}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="cc-guia-paso">Paso {step.num}</div>
                  <h3 className="cc-guia-nombre">{step.title}</h3>
                </div>
              </div>
              {step.path && puedeIr(step.path) && (
                <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
                  onClick={() => navigate(step.path, { state: { from: '/cacao/guia' } })}>
                  Ir a esta sección <ArrowRight size={14} aria-hidden />
                </button>
              )}
            </div>

            <p style={{ fontSize: '0.88rem', color: '#4a5568', lineHeight: 1.6, margin: '0 0 12px', maxWidth: 900 }}>{step.description}</p>

            <dl className="cc-guia-lista">
              {step.details.map((d, i) => (
                <div key={i} className="cc-guia-dato">
                  <dt>{d.label}</dt>
                  <dd>
                    {d.desc}
                    {'path' in d && d.path && puedeIr(d.path) && (
                      <button type="button" className="cc-id" style={{ fontFamily: 'inherit', fontSize: 'inherit', marginLeft: 6 }}
                        onClick={() => navigate(d.path, { state: { from: '/cacao/guia' } })}>
                        Ver
                      </button>
                    )}
                  </dd>
                </div>
              ))}
            </dl>

            <p className="cc-nota" style={{ marginTop: 14 }}><span><strong>Tip.</strong> {step.tip}</span></p>
          </section>
        ))}

        <Tarjeta titulo="Glosario">
          <dl className="cc-guia-lista">
            {GLOSARIO.map((g) => (
              <div key={g.term} className="cc-guia-dato">
                <dt>{g.term}</dt>
                <dd>{g.def}</dd>
              </div>
            ))}
          </dl>
        </Tarjeta>
      </div>
    </div>
  );
}

import { useNavigate } from 'react-router-dom';
import { useCompany } from '../../contexts/ThemeContext';
import PageHeader from '../../components/common/PageHeader';

const STEPS = [
  {
    num: 1,
    title: 'Configuración inicial',
    icon: '⚙️',
    color: '#4a5568',
    description: 'Tu empresa empieza sin nada cargado: antes de registrar la primera compra, deja listo lo propio de tu empresa.',
    details: [
      { label: 'Proveedores', desc: 'Registra cada proveedor con su nombre (lo único obligatorio), identificación (cédula, RUC o pasaporte, que no se repite entre proveedores), contacto, correo, dirección, condiciones de pago, cuenta bancaria (banco, tipo, número y titular) y una calificación de 1 a 5 estrellas. Los proveedores aparecerán al crear recepciones y liquidaciones.', path: '/cacao/suppliers' },
      { label: 'Documentos del proveedor', desc: 'Con el clip de la fila de cada proveedor adjuntas su cédula, RUC, certificados u otros papeles (PDF o imagen de hasta 10 MB) y los abres cuando los necesites. Subir y borrar es del administrador.', path: '/cacao/suppliers' },
      { label: 'Anticipos', desc: 'Si le adelantas dinero a un proveedor, regístralo en Pagos a proveedores → Anticipos (o con el monedero de su fila en Proveedores): fecha, monto, cómo se entregó y una referencia. La pantalla muestra, por proveedor, lo anticipado, lo ya descontado y el saldo, que se descuenta al liquidarle. Es parte del permiso «Cacao · Pagos y cobros».', path: '/cacao/anticipos' },
      { label: 'Clientes / Exportadores', desc: 'Registra los destinos de exportación: nombre, país, contacto. Se usarán al crear embarques.', path: '/cacao/clients' },
      { label: 'Calidades de cacao', desc: 'Crea las calidades que maneja tu empresa con sus descuentos por humedad e impurezas, y si tienen precio fijo o provisional. También puedes poner un precio mínimo y máximo esperado ($/kg): si una recepción trae un precio fuera de ese rango, el sistema avisa y pide confirmar. Está en Configuración → Calidades.', path: '/cacao/configuracion?tab=calidades' },
      { label: 'Unidades de medida', desc: 'Indica cuánto pesa un saco en tu empresa. Solo hace falta si compras o vendes en sacos; las toneladas, los quintales (100 libras) y los kilos no necesitan configuración.', path: '/cacao/configuracion?tab=unidades' },
      { label: 'Plazos', desc: 'Define en cuántos días se paga a un proveedor y en cuántos se cobra a un cliente. Cada liquidación y cada embarque puede cambiar el suyo.', path: '/cacao/configuracion?tab=plazos' },
      { label: 'Motivos (opcional)', desc: 'Arma tu lista de motivos para rechazar o anular liquidaciones y pagos, cerrar entregas sin liquidar y anular recepciones y embarques. Si no armas ninguna, el motivo se escribe a mano.', path: '/cacao/configuracion?tab=motivos' },
    ],
    tip: 'El menú tiene tres grupos: Acopio (proveedores, recepciones y lotes), Pagos a proveedores (liquidaciones, anticipos, cuentas por pagar y fijaciones) y Ventas (clientes, embarques y cuentas por cobrar). El dinero tiene su propio permiso, «Cacao · Pagos y cobros»: sin él, esas pantallas no aparecen. El Dashboard (pestañas «Acopio» y «Dinero») y Reportes resumen lo recibido, lo comprado, lo vendido y lo que vence; las listas se pueden buscar y descargar en Excel. El sistema no trae calidades, pesos, plazos, motivos ni precio ICE de fábrica: son los de tu empresa. El Dashboard te muestra qué pasos te faltan.',
  },
  {
    num: 2,
    title: 'Recepción de Cacao (Ingreso a Inventario)',
    icon: '📦',
    color: '#2b6cb0',
    description: 'Cada vez que un proveedor entrega cacao, registra una recepción. El sistema generará automáticamente un lote que viajará por todo el sistema.',
    details: [
      { label: 'Datos que registra', desc: 'Fecha, proveedor, guía de remisión, unidad de medida (TON/QQ/KG/SACO), peso bruto, tara, humedad %, impurezas %, calidad, precio provisional y diferencial pactado.' },
      { label: 'Cerrar sin liquidar', desc: 'Si una entrega no se le va a pagar al proveedor, en Recepciones pulsa «Cerrar» e indica el motivo: deja de ofrecerse al liquidar y queda registrado quién, cuándo y por qué. «Reabrir» la devuelve. No se puede cerrar una entrega que ya está liquidada por completo.' },
      { label: 'Anular por error', desc: 'Si registraste mal una recepción, anúlala desde el menú «⋯» de su fila en Recepciones (solo administradores): el lote queda en cero. Solo se puede si no se ha liquidado, embarcado ni fijado su precio. Un embarque mal registrado se anula con «Anular embarque» en su detalle: los kilos vuelven a sus lotes y la cuenta por cobrar se anula (si ya tiene cobros, primero anúlalos).' },
      { label: 'Punto de acopio', desc: 'Si tu empresa recibe cacao en varias sucursales, créalas en Configuración → Puntos de acopio. Desde ese momento, cada recepción debe decir en cuál se recibió, y Recepciones muestra la columna «Punto de acopio». Sin puntos creados, no se pide.' },
      { label: 'Ticket de pesaje (opcional)', desc: 'Número de ticket (no se repite en tu empresa), perfil de pesaje (por bultos o en báscula), chofer y placa del vehículo. En Recepciones puedes mostrar u ocultar estas columnas con «Columnas».' },
      { label: 'Conversión automática', desc: 'Si registras en Toneladas, Quintales o Sacos, el sistema convierte automáticamente a Kilogramos para el kárdex y el lote (un quintal son 100 libras, 45,36 kg; el saco pesa lo que configuró tu empresa). La unidad original queda registrada para consulta.' },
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
    title: 'Liquidación de Compra',
    icon: '📋',
    color: '#6b46c1',
    description: 'Cierra la recepción: aplica descuentos de calidad, calcula el valor neto a pagar al proveedor. La cuenta por pagar se genera cuando un gerente aprueba la liquidación.',
    details: [
      { label: 'Proceso', desc: 'Selecciona el proveedor y el periodo. El sistema muestra los lotes de ese proveedor con el peso que aún está pendiente de liquidar; no deja liquidar dos veces el mismo peso.' },
      { label: 'Descuentos', desc: 'Los descuentos de humedad e impurezas se proponen con lo MEDIDO en la recepción (el ticket de pesaje); solo si el lote no trae medición se usa el porcentaje de su calidad. Debajo de cada casilla se ve el porcentaje medido y el de la calidad, y puedes editarlos por lote (también el castigo de calidad en $/kg); el botón ↺ vuelve a lo medido. Peso neto = peso × (1 − descuento %). Si descuentas menos de lo medido, el formulario te avisa. Se muestra el desglose completo.' },
      { label: 'Resultado', desc: 'Peso neto descontado × precio/kg = subtotal por lote. Total = monto a pagar al proveedor, calculado por el sistema al guardar. La liquidación queda "Por aprobar".' },
      { label: 'Agrupación', desc: 'Una liquidación puede agrupar varios lotes del mismo proveedor en un periodo determinado. También se indica el plazo de pago en días (30 por defecto).' },
      { label: 'Aprobar varias a la vez', desc: 'En la lista de Liquidaciones marca las casillas de las pendientes (o usa «Seleccionar por aprobar») y pulsa «Aprobar seleccionadas». Cada una sigue la misma regla: no la aprueba quien la creó. Al terminar te dice cuáles se aprobaron y cuáles no, y por qué.' },
      { label: 'Anticipo del proveedor', desc: 'Si el proveedor tiene anticipos por descontar, el formulario propone descontar todo su saldo (puedes bajarlo). No cambia el valor del cacao: cambia lo que se le debe pagar, y la cuenta por pagar nace por «valor del cacao menos anticipo». No puede superar el saldo ni cubrir toda la liquidación. Si la liquidación se rechaza o se anula, el anticipo vuelve a su saldo.' },
      { label: 'Forma de pago prevista', desc: 'Opcional: indica cómo piensas pagar lo que queda (transferencia, efectivo, cheque o crédito a plazo). Si la llenas, tiene que sumar exactamente lo que se debe pagar; el sistema te dice cuánto falta o sobra. El pago real se sigue registrando en Cuentas por pagar.' },
      { label: 'Aprobación', desc: 'Un gerente (o administrador) distinto de quien la creó la aprueba o la rechaza con un motivo. Al aprobarla nace la cuenta por pagar. Una liquidación en $0 no se puede aprobar. Si se aprobó por error y aún no tiene pagos, puede anularse (se anulan también sus solicitudes de pago abiertas). En Configuración → Pagos el administrador puede fijar un monto: las liquidaciones que lo superen solo las aprueba un administrador; las demás, también un gerente.' },
    ],
    path: '/cacao/settlements/new',
    tip: 'Revisa el desglose de descuentos antes de confirmar. La cuenta por pagar solo se genera cuando otra persona aprueba la liquidación.',
  },
  {
    num: 4,
    title: 'Fijación de Precio',
    icon: '💰',
    color: '#b7791f',
    description: 'Registro del precio que acordaste con el proveedor para un lote comprado a precio provisional. Es informativo: sirve para controlar cuánto cacao tienes sin fijar, pero no cambia el costo del lote ni lo que se paga.',
    details: [
      { label: 'Tabla de exposición', desc: 'Muestra las fijaciones registradas por lote, junto con el precio de referencia del día y la fecha límite. Una fijación abierta cuenta como cacao pendiente de fijar.' },
      { label: 'Cómo registrar', desc: 'Elige el lote y escribe el precio fijado por kilo (mayor a cero y de hasta $30/kg). El precio ICE y el diferencial se guardan como referencia. Un lote ya fijado no se ofrece otra vez: edita su fijación. Se rechaza repetir la misma fijación (mismo lote y mismo precio).' },
      { label: 'Qué NO hace', desc: 'La fijación no cambia el costo del lote, ni lo que se paga en la liquidación, ni el kárdex, ni el margen de los embarques. La liquidación se paga al precio que tiene el lote desde la recepción; si el precio fijado es distinto, la pantalla de liquidación te lo avisa para que lo revises antes de aprobar.' },
      { label: 'Corregir', desc: 'Si te equivocaste, edita la fijación o bórrala desde el menú «⋯» de su fila (solo administradores): pide un motivo y queda registrada como «Borrada». Borrar una fijación no mueve dinero.' },
    ],
    path: '/cacao/price-fixings',
    tip: 'Monitorea la tabla de exposición regularmente. Los lotes con fecha límite cercana son prioridad.',
  },
  {
    num: 5,
    title: 'Kárdex (integrado en Lotes)',
    icon: '📊',
    color: '#e53e3e',
    description: 'El kárdex está integrado en la sección de Lotes. Haz clic en "Ver Kardex" de cualquier lote para ver su historial de movimientos de entrada y salida.',
    details: [
      { label: 'Método', desc: 'Costeo promedio ponderado. Cada entrada recalcula el costo promedio del lote.' },
      { label: 'Entradas', desc: 'Se registran automáticamente al crear una recepción.' },
      { label: 'Salidas', desc: 'Se registran automáticamente al crear un embarque. Descuenta del saldo.' },
      { label: 'Cómo acceder', desc: 'Ve a Lotes → haz clic en "Ver Kardex" → ve el detalle con entradas, salidas y saldos. Puedes descargar en PDF.' },
      { label: 'Merma de secado', desc: 'En el detalle del lote, el administrador puede anotar el peso después de secar. El sistema calcula cuánto se perdió contra lo recibido, en kg y en %, y la lista de Lotes muestra la columna «Merma %». Es solo un dato de control: no cambia el kárdex ni lo que se paga al proveedor.' },
    ],
    path: '/cacao/lots',
    tip: 'El kárdex siempre está en kilogramos. Puedes descargar el reporte en PDF desde el detalle del lote.',
  },
  {
    num: 6,
    title: 'Embarque / Exportación (Salida de Inventario)',
    icon: '🚢',
    color: '#2f855a',
    description: 'Registra la venta o exportación de cacao (solo con el permiso «Cacao · Pagos y cobros»; sin él puedes ver los embarques, pero sin precios ni montos). Descuenta del kárdex por lote, calcula el costo de venta y genera la cuenta por cobrar.',
    details: [
      { label: 'Datos que registra', desc: 'Fecha, cliente, referencia del contrato, unidad de venta (TON/KG/SACO), lotes a embarcar con cantidades.' },
      { label: 'Conversión', desc: 'Si vendes en Sacos, el sistema convierte a kg para validar contra el kárdex y registrar la salida.' },
      { label: 'Precio de venta', desc: 'Se auto-calcula del precio fijo + margen, pero es editable. El margen se muestra en tiempo real.' },
      { label: 'Resultado', desc: 'Descuenta del kárdex, actualiza el estado del lote (si se agota se cierra), y genera la CxC.' },
    ],
    path: '/cacao/shipments/new',
    tip: 'Verifica que el lote tenga suficiente saldo antes de embarcar. El sistema valida esto automáticamente.',
  },
  {
    num: 7,
    title: 'Cuentas por Pagar (CxP)',
    icon: '📤',
    color: '#c53030',
    description: 'Se generan cuando se aprueba una liquidación de compra. Controla pagos parciales, saldos y antigüedad.',
    details: [
      { label: 'Origen', desc: 'Cada liquidación aprobada crea una CxP con el monto total a pagar al proveedor. Una liquidación anulada anula también su CxP.' },
      { label: 'Pagos', desc: 'Registra pagos parciales o totales (no se puede pagar más que el saldo). El sistema actualiza el saldo automáticamente. El botón "Pagos" muestra el historial y permite anular un pago registrado por error, indicando el motivo.' },
      { label: 'Autorización de pagos (opcional)', desc: 'Si tu empresa lo activa en Configuración → Pagos, pagar tiene tres pasos: alguien SOLICITA el pago (botón «Solicitar»), otra persona lo AUTORIZA (o lo rechaza con motivo; nunca quien lo pidió) y el administrador lo PAGA. Se ven en la pestaña «Solicitudes de pago», con quién hizo cada paso y cuándo. Mientras la autorización esté activa, el pago directo no está disponible.' },
      { label: 'Filtros', desc: 'Puedes ver por proveedor, estado (pendiente/pagado), y antigüedad de saldos.' },
    ],
    path: '/cacao/payables',
    tip: 'Revisa la antigüedad de saldos para identificar pagos vencidos.',
  },
  {
    num: 8,
    title: 'Cuentas por Cobrar (CxC)',
    icon: '📥',
    color: '#276749',
    description: 'Generadas automáticamente por los embarques/exportaciones. Controla cobros, saldos y antigüedad.',
    details: [
      { label: 'Origen', desc: 'Cada embarque crea una CxC con el monto total a cobrar al cliente.' },
      { label: 'Cobros', desc: 'Registra cobros parciales o totales (no se puede cobrar más que el saldo). El botón "Cobros" muestra el historial y permite anular un cobro registrado por error, indicando el motivo.' },
      { label: 'Filtros', desc: 'Puedes ver por cliente, estado, y antigüedad de saldos.' },
    ],
    path: '/cacao/receivables',
    tip: 'Monitorea los saldos vencidos para mejorar la gestión de cobro.',
  },
  {
    num: 9,
    title: 'Agente de Cacao (el asistente del chat)',
    icon: '🍫',
    color: '#8a5a2b',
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
  { from: 'Proveedor', to: 'Recepción', label: 'Entrega cacao', color: '#2b6cb0' },
  { from: 'Recepción', to: 'Lote', label: 'Se genera lote', color: '#2c7a7b' },
  { from: 'Lote', to: 'Liquidación', label: 'Se aplica descuentos', color: '#6b46c1' },
  { from: 'Liquidación', to: 'CxP', label: 'Al aprobarla, nace la deuda', color: '#c53030' },
  { from: 'Lote', to: 'Fijación', label: 'Se fija precio', color: '#b7791f' },
  { from: 'Lote', to: 'Embarque', label: 'Se vende/exporta', color: '#2f855a' },
  { from: 'Embarque', to: 'CxC', label: 'Se genera cobro', color: '#276749' },
  { from: 'Embarque', to: 'Kárdex', label: 'Descuenta inventario', color: '#e53e3e' },
];

export default function CacaoHelpGuide() {
  const navigate = useNavigate();
  const { theme } = useCompany();

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Guía del módulo"
        description="Cómo se conectan las pantallas de Cacao, de la compra al proveedor hasta el cobro al cliente."
        actions={<button className="btn-secondary" onClick={() => navigate('/cacao')}>Ir al Dashboard</button>}
      />

      {/* Intro */}
      <div style={{
        padding: '24px 28px',
        background: 'linear-gradient(135deg, #2d3748 0%, #1a365d 100%)',
        borderRadius: '14px',
        color: 'white',
        marginBottom: '24px',
      }}>
        <h2 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '8px', marginTop: 0 }}>Bienvenido al Módulo de Cacao</h2>
        <p style={{ fontSize: '14px', lineHeight: 1.7, margin: 0, opacity: 0.9 }}>
          Este módulo controla el flujo completo del cacao de {theme.name}: desde la recepción del grano del proveedor hasta la exportación al cliente final.
          Cada paso está conectado: un cambio en recepción afecta el lote, el lote afecta la liquidación, la liquidación, una vez aprobada, genera la CxP, y así sucesivamente.
        </p>
      </div>

      {/* Flujo visual */}
      <div style={{
        padding: '24px 28px',
        background: 'white',
        border: '1px solid #e2e8f0',
        borderRadius: '14px',
        marginBottom: '24px',
      }}>
        <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#2d3748', marginTop: 0, marginBottom: '16px' }}>Flujo del Sistema</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', justifyContent: 'center' }}>
          {FLOW.map((f, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{
                padding: '6px 12px',
                backgroundColor: `${f.color}12`,
                border: `1px solid ${f.color}40`,
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                color: f.color,
              }}>{f.from}</span>
              <span style={{ fontSize: '11px', color: '#a0aec0', maxWidth: '80px', textAlign: 'center', lineHeight: 1.2 }}>
                {f.label}
                <span style={{ color: f.color, fontSize: '14px' }}> → </span>
              </span>
              <span style={{
                padding: '6px 12px',
                backgroundColor: `${f.color}12`,
                border: `1px solid ${f.color}40`,
                borderRadius: '6px',
                fontSize: '12px',
                fontWeight: 600,
                color: f.color,
              }}>{f.to}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Pasos detallados */}
      <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#2d3748', marginBottom: '16px' }}>Guía Paso a Paso</h2>

      {STEPS.map((step) => (
        <div key={step.num} style={{
          background: 'white',
          border: '1px solid #e2e8f0',
          borderRadius: '14px',
          marginBottom: '16px',
          overflow: 'hidden',
        }}>
          {/* Header */}
          <div style={{
            padding: '18px 24px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            borderBottom: '1px solid #f0f0f0',
          }}>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '10px',
              backgroundColor: `${step.color}12`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '20px',
              flexShrink: 0,
            }}>
              {step.icon}
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: '11px', color: '#a0aec0', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                Paso {step.num}
              </div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#2d3748', margin: 0 }}>{step.title}</h3>
            </div>
            {step.path && (
              <button
                onClick={() => navigate(step.path, { state: { from: '/cacao/guia' } })}
                style={{
                  padding: '8px 16px',
                  backgroundColor: step.color,
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  fontSize: '13px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Ir →
              </button>
            )}
          </div>

          {/* Body */}
          <div style={{ padding: '18px 24px' }}>
            <p style={{ fontSize: '14px', color: '#4a5568', lineHeight: 1.6, margin: '0 0 14px 0' }}>{step.description}</p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px', marginBottom: '14px' }}>
              {step.details.map((d, i) => (
                <div key={i} style={{
                  padding: '12px 14px',
                  backgroundColor: '#f7fafc',
                  borderRadius: '8px',
                  fontSize: '13px',
                }}>
                  <strong style={{ color: '#2d3748' }}>{d.label}:</strong>{' '}
                  <span style={{ color: '#718096' }}>{d.desc}</span>
                  {'path' in d && d.path && (
                    <span
                      onClick={() => navigate(d.path, { state: { from: '/cacao/guia' } })}
                      style={{ color: step.color, cursor: 'pointer', marginLeft: '6px', fontWeight: 600, textDecoration: 'underline' }}
                    >
                      Ver →
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div style={{
              padding: '10px 14px',
              backgroundColor: '#fffbeb',
              border: '1px solid #f6e05e',
              borderRadius: '8px',
              fontSize: '12px',
              color: '#975a16',
            }}>
              <strong>💡 Tip:</strong> {step.tip}
            </div>
          </div>
        </div>
      ))}

      {/* Glossary */}
      <div style={{
        padding: '24px 28px',
        background: 'white',
        border: '1px solid #e2e8f0',
        borderRadius: '14px',
        marginTop: '8px',
      }}>
        <h2 style={{ fontSize: '16px', fontWeight: 700, color: '#2d3748', marginTop: 0, marginBottom: '16px' }}>Glosario</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '12px' }}>
          {[
            { term: 'Lote', def: 'Unidad de cacao que viaja por todo el sistema. Se genera automáticamente al crear una recepción.' },
            { term: 'Kárdex', def: 'Registro de cada movimiento de entrada/salida de inventario por lote. Siempre en kilogramos.' },
            { term: 'Costo Promedio', def: 'Costo por kilogramo calculado con el método de promedio ponderado.' },
            { term: 'Diferencial', def: 'Monto pactado ($/T) sobre el precio de referencia del mercado. Se guarda como dato de la fijación de precio; no cambia lo que se paga.' },
            { term: 'Fijación', def: 'Registro informativo del precio definitivo acordado con el proveedor para un lote comprado a precio provisional. No cambia el costo del lote ni lo que se paga.' },
            { term: 'Liquidación', def: 'Cierre contable de una recepción: aplica descuentos y calcula lo que se debe al proveedor. Debe aprobarla un gerente antes de poder pagarse.' },
            { term: 'Pagos y cobros', def: 'Permiso aparte de Cacao para ver y mover el dinero: liquidaciones, anticipos, cuentas por pagar y por cobrar, fijaciones y la pestaña «Dinero» del dashboard. Se suma al permiso de Cacao.' },
            { term: 'Anticipo', def: 'Dinero que le adelantas a un proveedor y se le descuenta cuando le liquidas. Su saldo es lo anticipado menos lo ya descontado.' },
            { term: 'Consignación', def: 'Entrega de cacao que se le paga al proveedor después de venderla. En el sistema es una marca en la recepción.' },
            { term: 'Merma', def: 'Peso que pierde el cacao al secarse, medido contra lo recibido.' },
            { term: 'CxP', def: 'Cuenta por Pagar. Deuda con proveedores que se genera al aprobar una liquidación de compra.' },
            { term: 'CxC', def: 'Cuenta por Cobrar. Derecho de cobro generado por embarques/exportaciones.' },
            { term: 'Unidad de Medida', def: 'TON (Toneladas = 1000 kg), QQ (Quintales = 100 libras = 45,36 kg), KG (Kilogramos), SACO (Sacos: el peso lo defines tú en Configuración → Unidades de medida).' },
            { term: 'Guía de Remisión', def: 'Documento fiscal que acompaña al cacao al momento de la entrega. Número único por recepción.' },
          ].map((g, i) => (
            <div key={i} style={{ fontSize: '13px' }}>
              <strong style={{ color: '#2d3748' }}>{g.term}:</strong>{' '}
              <span style={{ color: '#718096' }}>{g.def}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

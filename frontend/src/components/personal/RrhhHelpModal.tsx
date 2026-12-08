import { useState } from 'react';
import { X, ArrowDown } from 'lucide-react';

interface Submodulo {
  nombre: string;
  ruta: string;
  parrafos: string[];
}

const FLUJO_PRINCIPAL: Submodulo[] = [
  {
    nombre: '1. Reclutamiento',
    ruta: '/rrhh/reclutamiento',
    parrafos: [
      'Punto de partida: vacantes publicadas y candidatos que se postulan subiendo sus documentos a una carpeta de Drive (fija, no se cambia desde la app). El botón "Ver carpeta" abre esa carpeta en Drive. Al crear la vacante se elige si quien entre será guardia o personal administrativo, y eso decide a dónde va su carpeta al contratarlo.',
      'Cuando alguien queda contratado, se lo marca desde su ficha con "Marcar como Contratado": si es guardia va a la sub-carpeta "Sin Asignar" (todavía sin entidad, eso se decide en el siguiente paso), y si es administrativo va a Personal Administrativo, renombrando la carpeta. En todas partes la carpeta de una persona se llama igual: "Apellidos Nombres", sin guion, sin cédula y sin puesto. La cédula y el puesto viajan dentro del archivo de datos de la carpeta, no en su nombre.',
      'Si esa carpeta destino todavía no está configurada, el sistema avisa y no mueve nada. No existe ningún tablero ni paso intermedio: contratar es una sola acción, en esta pantalla.',
      'Al postularse, la persona elige si sube un archivo por documento o todo junto en un solo PDF. En ese segundo caso su ficha lo avisa y aparece el botón "Analizar con IA", que lee el archivo y propone qué documento es cada página. Si subió un archivo por documento, "Revisar con IA" dice si cada archivo es de verdad el documento que se pidió (alta, media o baja). En los archivos adicionales, sea uno por uno o todo junto, deja una frase de qué documento parece ser.',
      'Se abre una pantalla con todas las páginas en miniatura, cada una con su documento ya marcado y una probabilidad: alta solo si la página se parece de verdad a ese documento; si no, queda en media, baja o sin asignar. Clic en una miniatura la abre en grande: ahí se puede acercar, alejar, arrastrar cuando está ampliada y volver al 100% con el porcentaje. Dos páginas marcadas con el mismo documento se guardan juntas en un solo archivo, aunque no estén seguidas.',
      'Nada se modifica hasta que confirmes: recién ahí se separan los documentos y se conserva el original. Si la IA no logra leer el archivo, se puede seguir trabajando a mano como siempre.',
      'Este mismo botón también aparece junto a cualquier archivo que quede en "Archivos Adicionales" (los que no coincidieron con ningún documento pedido): sirve para el caso de alguien que dijo subir por separado pero en realidad mandó todo junto, o mezcló varios documentos en un solo PDF por error.',
    ],
  },
  {
    nombre: '2. Listado de Guardias',
    ruta: '/rrhh/guardias',
    parrafos: [
      'Aquí aparecen los guardias que ya pasaron por Reclutamiento (o que ya existían). Cada carpeta de guardia se llama "Apellidos Nombres" (ej. PEREZ GARCIA JUAN CARLOS). Mayúsculas y minúsculas valen igual. "Sincronizar Drive" lee esa estructura y decide en qué entidad está cada guardia, o si sigue en "Sin Asignar", esperando que alguien mueva su carpeta a Público/Privado/<Entidad> a mano. Si todavía no hay cédula, la lista dice "Sin cédula" y el campo de la ficha queda vacío.',
      'En Datos personales de la ficha se editan apellidos, nombres, cédula y correo de contacto. Ese correo es el que usa Cumplimiento para el recordatorio. La carpeta de Drive no cambia de nombre al guardar.',
      'También desde aquí se configuran la carpeta de Drive de Guardias, la carpeta de archivo, campos personalizados de cada ficha y se registra la salida cuando alguien deja de trabajar. En "Mostrar fuera", la X pide confirmación, quita a esa persona de la lista y manda su carpeta a la papelera de Drive de quien es dueño. No vuelve a aparecer al sincronizar. Desde esa papelera se puede restaurar.',
    ],
  },
  {
    nombre: '3. Entidades y Requisitos',
    ruta: '/rrhh/entidades',
    parrafos: [
      'Catálogo de las entidades (públicas o privadas) donde terminan asignados los guardias del paso anterior, y qué documentos exige cada una — esa lista de requisitos es la que usa Cumplimiento para saber qué revisar.',
      'Las entidades se crean solas al sincronizar Drive, según las carpetas que existan. El nombre recomendado es "Provincia - Entidad" (ej. GUAYAS - ZUMOCACAO): da igual si el espacio alrededor del guion falta o sobra. Un administrador también puede fusionar aquí cédulas duplicadas, si un guardia quedó registrado dos veces por error.',
    ],
  },
  {
    nombre: '4. Cumplimiento',
    ruta: '/rrhh/cumplimiento',
    parrafos: [
      'Semáforo de documentos: para cada guardia, compara lo que subió contra lo que exige su entidad (definido en el paso anterior) y marca qué está al día, por vencer o vencido.',
      'Desde aquí se aprueba o rechaza cada documento con motivo, se puede leer una fecha de vencimiento con IA, y se envía un recordatorio puntual a un guardia por correo.',
    ],
  },
  {
    nombre: '5. Contratos',
    ruta: '/rrhh/contracts',
    parrafos: [
      'Generador de contratos y otros documentos a partir de plantillas Word.',
      'Al crear una plantilla nueva el documento Word (.docx) se puede traer de dos formas: pegando el enlace de Google Drive o subiendo el archivo desde tu computador (máximo 10 MB).',
      'Hay dos formas de generar: eligiendo un guardia registrado, y entonces sus datos (nombre, cédula, entidad, horario, salario) se rellenan solos; o "Llenar a mano", para un documento dirigido a alguien que no está en el listado de guardias. En ese segundo caso la cédula no es obligatoria y los datos personales se escriben a mano (los del contrato y la empresa sí se llenan solos): basta el nombre, y el PDF se guarda en la carpeta general de documentos.',
      'Si elegiste un guardia, al generar se pregunta si el PDF va a la carpeta general o a la carpeta de Drive de esa persona. Revisa siempre los datos antes de generar: lo autocompletado sale de la ficha y puede estar desactualizado.',
      'Al configurar una plantilla, la columna "Autocompletar con" ofrece tres grupos de datos: "Datos personales del guardia", "Datos laborales del guardia" y "Datos del contrato" (fecha de hoy, fecha en letras, día, mes, año, ciudad de firma, y de la empresa: nombre, RUC y representante legal). Los campos que agregaste a la ficha del guardia aparecen al final de su grupo.',
      'El sistema sugiere solo el dato de cada variable según el parecido del nombre (por ejemplo [Cedula], [Dia], [Mes], [Anio] o [Ciudad]) y lo marca como "Sugerido"; revisa las sugeridas y cámbialas si hace falta. En plantillas ya guardadas está el botón "Sugerir autocompletado".',
      'La "Ciudad de firma" y los demás datos propios del contrato se escriben una vez en la plantilla, en el bloque "Datos del contrato de esta plantilla"; el RUC y el representante legal se registran en "Mi Empresa". Los datos del contrato y de la empresa se llenan solos también en "Llenar a mano", y al generar siempre se pueden corregir.',
      'El botón "Configurar datos del contrato" (arriba, en Contratos) abre la lista de datos que ofrece "Autocompletar con → Datos del contrato". Todos se pueden editar y eliminar. Los "del sistema" (fecha, empresa…) se llenan solos; si eliminas uno y te arrepientes, lo vuelves a agregar en la misma ventana, y las plantillas que ya lo usaban lo siguen llenando. Con "Agregar dato" creas los tuyos (por ejemplo, Jornada o Plazo): su valor se escribe en cada plantilla (Jornada: 40 horas semanales en una, 20 en otra). Cada uno tiene un tipo que eliges y puedes cambiar con "Editar": texto (acepta cualquier carácter), texto largo, número, dinero, porcentaje, fecha, hora, correo, teléfono, lista de opciones o Sí/No; el tipo decide qué campo ves y qué se acepta, y el documento recibe el valor tal como lo escribiste. Si cambias el tipo y una plantilla ya tenía un valor que no encaja, al abrirla lo verás en rojo para corregirlo. Si eliminas un dato propio, las plantillas que lo usaban quedan con ese campo en manual.',
      'Para escribir menos: el primer valor que pones a un dato propio se vuelve su "valor habitual" y las plantillas nuevas ya lo traen puesto; la ciudad de firma se copia de la última plantilla. Si el RUC o la razón social ya están en Facturación electrónica, no hace falta escribirlos otra vez. Un campo en manual que no es del guardia se convierte en dato del contrato desde su propio desplegable: "+ Crear … como dato del contrato".',
      'En "Generar documento", arriba sale "Faltan N datos" con un botón para ir a cada uno; los grupos ya completos quedan plegados. Si prefieres completarlo en la ficha del guardia, "Completar en la ficha del guardia" la abre y, al cerrarla, vuelves solo al documento con lo que habías escrito.',
      'Al detectar las variables del Word, la etiqueta de cada campo se escribe legible (por ejemplo, [FECHA_EN_LETRAS] queda como "Fecha en letras" y [ANIO] como "Año"); puedes cambiarla en la plantilla.',
      'Un documento generado se puede eliminar con el ícono de papelera en "Documentos Generados": se borra también su copia en Google Drive y no se puede deshacer. Una plantilla solo se elimina cuando ya no tiene documentos generados.',
    ],
  },
  {
    nombre: '6. Historial',
    ruta: '/rrhh/historial',
    parrafos: [
      'Esta pantalla junta las asignaciones de puesto y las entradas o salidas. Cada vez que un guardia cambia de entidad (paso 2) o sale de la empresa, queda un registro aquí.',
      'Es el lugar para reconstruir el recorrido completo de una persona, sin tener que ir entidad por entidad. Las rutas antiguas de movimientos y asignaciones abren esta misma pantalla.',
    ],
  },
];

const MODULOS_INDEPENDIENTES: Submodulo[] = [
  {
    nombre: 'Personal Administrativo',
    ruta: '/rrhh/administrativo',
    parrafos: [
      'Igual que Cumplimiento (checklist de documentos con semáforo), pero para personal de oficina en vez de guardias. Vive en una carpeta de Drive separada de la de Guardias (esa sí se configura aquí con la tuerca), así que es independiente de los pasos 1 a 6.',
      'Se nombra igual que en Guardias: "Apellidos Nombres". Al sincronizar, una carpeta con ese nombre entra a la lista y se le crea el archivo de datos solo con apellidos y nombres. La cédula queda vacía hasta que se escriba en Datos generales, junto con apellidos, nombres y correo de contacto.',
      'Para agregar a alguien sin esperar a que exista su carpeta, usa el botón "Nuevo": escribes apellidos, nombres y, si quieres, cédula y puesto, y el sistema crea su carpeta en Drive y lo deja en el listado. El puesto se puede editar después en Datos laborales de su ficha.',
    ],
  },
  {
    nombre: 'Capacitaciones',
    ruta: '/rrhh/capacitaciones',
    parrafos: [
      'Plan anual o capacitaciones puntuales, con cumplimiento general: se marca completada una sola vez, no por guardia. Se puede registrar la capacitación, la fecha y un enlace aunque todavía no haya carpeta de Drive.',
      'Cuando la carpeta de Capacitaciones está definida, cada capacitación crea la suya: las del plan anual dentro de la carpeta Anual, y las puntuales directo en Capacitaciones. Si Anual no existe, se crea. Si ya hay una carpeta con el mismo nombre, se pregunta si se agregan los documentos ahí o si se usa otro nombre.',
    ],
  },
  {
    nombre: 'Buzón de Quejas y Sugerencias',
    ruta: '/rrhh/quejas',
    parrafos: [
      'Cualquier empleado puede enviar una queja o sugerencia, identificado o de forma anónima, sin necesitar acceso a RRHH.',
      'RRHH la gestiona en un tablero arrastrable con 5 etapas (recibida, sensibilización, comunicación, solución, cerrada) desde "Gestión de Quejas y Sugerencias", y puede agregar campos extra al formulario de envío (ej. Departamento).',
      'En el botón de etapas se pueden cambiar, agregar o quitar las columnas del tablero. La primera etapa que se crea queda como etapa inicial (la de la estrella): ahí entra toda queja nueva.',
      'Cada queja lleva una etiqueta: «Interna» (la envió una persona con cuenta desde este buzón) o «Externa» (la envió, sin cuenta, quien recibe la inducción o la reinducción por quejas.gemeseg.com). Arriba del tablero puedes filtrar por Todas, Internas o Externas.',
      'El botón del código QR abre la configuración del formulario público: lo enciende o apaga, edita las sedes y los tipos de queja que ofrece, y deja descargar el QR para presentarlo en la inducción. Quien lo llena puede ir anónimo o dejar un correo o teléfono; las externas muestran en su detalle el tipo, la sede, la fecha de inducción, las personas involucradas (si las indicaron) y ese contacto. Quien la envía debe aceptar la política de privacidad. La web gemeseg.com tiene además una página «Canal de quejas» que explica el canal y lleva al formulario.',
    ],
  },
  {
    nombre: 'Encuestas',
    ruta: '/rrhh/encuestas',
    parrafos: [
      'RRHH arma una encuesta con preguntas de distinto tipo (texto, opción única/múltiple, escala) y elige por dónde se responde: enviándola a personas con cuenta en la app, generando un enlace público, o las dos cosas a la vez. Al publicarla, cada destinatario con cuenta recibe un aviso por correo y una notificación dentro de la app (arriba a la derecha).',
      'El enlace público lo puede abrir cualquiera, sin cuenta y sin iniciar sesión, desde el computador o el celular — sirve para proveedores, clientes o postulantes. Si necesitas saber quién respondió, agrégalo como una pregunta más de la encuesta.',
      'Desde "Gestión de Encuestas" se copia o se desactiva ese enlace en cualquier momento, y se ven los resultados agregados. Si se cerró por error, "Volver a abrir" la deja otra vez activa sin perder las respuestas. Quien tiene cuenta responde una sola vez.',
      'En los resultados se cuenta cada canal por separado: "a través de la app" dice cuántos de los destinatarios ya respondieron (con porcentaje) y "a través del enlace" solo cuántas respuestas llegaron, porque por enlace no hay un total definido. La pestaña "Destinatarios" muestra a quién se le asignó y quién ya respondió; allí se puede quitar a quienes aún no responden y agregar gente nueva (recibe un aviso en la app). Quien ya respondió no se puede quitar y su respuesta se conserva.',
    ],
  },
];

function AccordionItem({
  item,
  isOpen,
  onToggle,
}: {
  item: Submodulo;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <div className={`rrhh-help-item ${isOpen ? 'open' : ''}`}>
      <button type="button" className="rrhh-help-item-header" onClick={onToggle} aria-expanded={isOpen}>
        <span className="rrhh-help-item-title">{item.nombre}</span>
        <svg
          className={`rrhh-help-chevron ${isOpen ? 'rotated' : ''}`}
          width="16" height="16" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      <div className="rrhh-help-item-body">
        <div className="rrhh-help-item-body-inner">
          {item.parrafos.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function RrhhHelpModal({ onClose }: { onClose: () => void }) {
  const [expanded, setExpanded] = useState<string | null>(FLUJO_PRINCIPAL[0].nombre);

  const toggle = (nombre: string) => {
    setExpanded((current) => (current === nombre ? null : nombre));
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-lg rrhh-help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Cómo funciona Recursos Humanos</h3>
          <button className="modal-close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body rrhh-help-body">
          <p className="rrhh-help-intro">
            Todo parte de la misma idea: la carpeta de Drive de cada guardia manda
            sobre dónde está trabajando hoy. Los 7 pasos de abajo van en el orden real
            en que se usan — cada uno alimenta al siguiente. Toca un paso para verlo
            en detalle.
          </p>

          <div className="rrhh-help-timeline">
            {FLUJO_PRINCIPAL.map((item, i) => (
              <div className="rrhh-help-timeline-step" key={item.nombre}>
                <AccordionItem
                  item={item}
                  isOpen={expanded === item.nombre}
                  onToggle={() => toggle(item.nombre)}
                />
                {i < FLUJO_PRINCIPAL.length - 1 && (
                  <div className="rrhh-help-connector" aria-hidden="true">
                    <ArrowDown size={16} />
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="rrhh-help-divider">
            <span>Módulos independientes</span>
          </div>
          <p className="rrhh-help-intro">
            No dependen de en qué entidad esté un guardia, y dos de ellos (Quejas y
            Sugerencias, Encuestas) están abiertos a cualquier empleado de la empresa,
            no solo a quienes usan RRHH. Una encuesta puede además compartirse por un
            enlace que responde gente de fuera, sin cuenta.
          </p>

          <div className="rrhh-help-group">
            {MODULOS_INDEPENDIENTES.map((item) => (
              <AccordionItem
                key={item.nombre}
                item={item}
                isOpen={expanded === item.nombre}
                onToggle={() => toggle(item.nombre)}
              />
            ))}
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}

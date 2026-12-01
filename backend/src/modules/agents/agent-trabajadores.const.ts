// Agentes "trabajadores": no conversan en el chat, hacen una tarea sobre algo que
// se les entrega (hoy, leer la foto de una bitácora). Viven en el mismo catálogo
// que los agentes de chat (Sistemas → Agentes) para que Sistemas vea qué hacen,
// los apague o ajuste su texto, pero NO aparecen en el selector del chat.
//
// `Agent.instructions` guarda solo lo que la empresa puede ajustar (cómo es SU
// hoja). Las reglas que evitan que el lector invente o "arregle" nombres van en
// código (bitacora-prompt.util.ts) y aquí abajo, documentadas para Sistemas.

export const SCOPE_BITACORAS = 'BITACORAS';

/** Scopes de agentes que no conversan: el chat no los ofrece ni los acepta. */
export const SCOPE_ENTREGAS = 'ENTREGAS';

export const SCOPE_BITACORA_RESUMEN = 'BITACORA_RESUMEN';

// Marketing: dos trabajadores invisibles en el chat. El estratega arma el plan y
// los borradores; el revisor deja avisos antes de la aprobación.
export const SCOPE_MARKETING_ESTRATEGA = 'MARKETING_ESTRATEGA';
export const SCOPE_MARKETING_REVISOR = 'MARKETING_REVISOR';

// Ventas: el planificador propone la semana de visitas de cada vendedor; la persona aprueba o rechaza.
export const SCOPE_VENTAS_PLANIFICADOR = 'VENTAS_PLANIFICADOR';

export const SCOPES_SIN_CHAT: readonly string[] = [
  SCOPE_BITACORAS,
  SCOPE_ENTREGAS,
  SCOPE_BITACORA_RESUMEN,
  SCOPE_MARKETING_ESTRATEGA,
  SCOPE_MARKETING_REVISOR,
  SCOPE_VENTAS_PLANIFICADOR,
];

export const esAgenteSinChat = (scope: string | null | undefined): boolean =>
  !!scope && SCOPES_SIN_CHAT.includes(scope);

export const NOMBRE_AGENTE_BITACORAS = 'Agente Revisor de Bitácoras';

export const INSTRUCCIONES_BITACORAS_POR_DEFECTO = [
  'Describe aquí cómo es la hoja de bitácora de tu empresa, para que el lector la entienda mejor. Ejemplos:',
  '- Las columnas son: fecha, hora, novedad y firma del guardia.',
  '- El nombre del guardia que recibe el turno va arriba de la hoja.',
  '- «S/N» significa «sin novedad».',
  '',
  '(Mientras no cambies este texto, el lector usa solo sus reglas fijas.)',
].join('\n');

export const NOMBRE_AGENTE_ENTREGAS = 'Agente Revisor de Entregas';

export const INSTRUCCIONES_ENTREGAS_POR_DEFECTO = [
  'Describe aquí qué documentos recibe tu empresa y cómo son, para que el lector los entienda mejor. Ejemplos:',
  '- Las planillas del IESS llevan sello digital, no firma manuscrita.',
  '- Los certificados de antecedentes penales valen 90 días desde su emisión.',
  '- Los oficios de la entidad siempre llevan la firma del administrador del contrato.',
  '',
  '(Mientras no cambies este texto, el lector usa solo sus reglas fijas.)',
].join('\n');

export const NOMBRE_AGENTE_BITACORA_RESUMEN = 'Agente Redactor del Resumen del Día';

export const INSTRUCCIONES_BITACORA_RESUMEN_POR_DEFECTO = [
  'Describe aquí cómo quieres que se redacte el resumen del día de la Bitácora. Ejemplos:',
  '- Escribe en tercera persona («Trabajó en…»).',
  '- Nombra primero lo que se hizo en Ventas y CRM.',
  '- «Contratación Pública» se escribe siempre completo.',
  '',
  '(Mientras no cambies este texto, el redactor usa solo sus reglas fijas.)',
].join('\n');

export const NOMBRE_AGENTE_MARKETING_ESTRATEGA = 'Agente Estratega de Marketing';

export const INSTRUCCIONES_MARKETING_ESTRATEGA_POR_DEFECTO = [
  'Describe aquí cómo quieres que se redacten los planes y el contenido de tu empresa. Ejemplos:',
  '- Habla de servicios, no de precios ni descuentos.',
  '- Usa un tono cercano pero formal.',
  '- Para videos, entrega primero guion y prompts, no archivos.',
  '',
  '(Mientras no cambies este texto, el estratega usa solo sus reglas fijas.)',
].join('\n');

export const NOMBRE_AGENTE_MARKETING_REVISOR = 'Agente Revisor de Marketing';

export const INSTRUCCIONES_MARKETING_REVISOR_POR_DEFECTO = [
  'Describe aquí qué debe revisarse siempre antes de aprobar contenido de tu empresa. Ejemplos:',
  '- No prometer resultados concretos.',
  '- No publicar precios sin autorización.',
  '- Avisar cuando algo necesite revisión legal.',
  '',
  '(Mientras no cambies este texto, el revisor usa solo sus reglas fijas.)',
].join('\n');

export const NOMBRE_AGENTE_VENTAS_PLANIFICADOR = 'Agente Planificador de Visitas';

export const INSTRUCCIONES_VENTAS_PLANIFICADOR_POR_DEFECTO = [
  'Describe aquí cómo quieres que se planifiquen las visitas de tu equipo de ventas. Ejemplos:',
  '- Prioriza a los clientes con cotización enviada sin respuesta.',
  '- Máximo 2 visitas por día y agrupadas por ciudad.',
  '- Los viernes solo seguimiento de clientes actuales, no prospección.',
  '- Al visitar a un cliente actual, pregunta siempre por la satisfacción del servicio.',
  '',
  '(Mientras no cambies este texto, el planificador usa solo sus reglas fijas.)',
].join('\n');

export interface DocumentacionAgente {
  scope: string;
  nombre: string;
  resumen: string;
  dondeSeUsa: string;
  recibe: string[];
  hace: string[];
  noHace: string[];
  decide: string[];
  datos: string[];
  limites: string[];
}

export const DOCUMENTACION_AGENTES: DocumentacionAgente[] = [
  {
    scope: SCOPE_BITACORAS,
    nombre: NOMBRE_AGENTE_BITACORAS,
    resumen:
      'Lee la foto de una bitácora de guardianía y la compara con el horario del puesto para avisar cuando quien aparece en la hoja no es quien debía estar.',
    dondeSeUsa:
      'Contratación Pública → Bitácoras. Lo ve y lo usa quien tenga Contratación Pública con permiso de escribir.',
    recibe: [
      'Una foto (JPG, PNG, WebP o HEIC) o un PDF de la hoja de bitácora, de hasta 15 MB.',
      'El puesto al que pertenece, elegido por quien la sube (entidad → contrato → puesto).',
      'El texto de «Instrucciones» de este agente (cómo es la hoja de la empresa) y la fecha de hoy, para completar el año de las fechas.',
    ],
    hace: [
      'Transcribe la hoja: el día, cada guardia con su hora de entrada y de salida, y cada novedad con su hora.',
      'Clasifica cada novedad en una categoría fija (ingreso de personas, vehículos, rondas, cambio de turno, equipos, incidente, sin novedad u otra).',
      'Marca como poco legible lo que no puede leer, en vez de adivinarlo.',
    ],
    decide: [
      'NO decide si algo está bien o mal. La comparación la hace el sistema con reglas fijas (no el modelo), igual cada vez:',
      'El guardia de la hoja se empareja por nombre con los guardias asignados al puesto (sin importar el orden «Nombre Apellido» o «Apellidos Nombres» ni una letra mal leída).',
      'Se compara con el horario que cubre ese día: quién debía trabajar, quién estaba libre y en qué turno.',
      'Hallazgos: otro guardia en lugar del programado, guardia ausente, guardia que estaba libre, nombre que no es del puesto, horas distintas a las del turno (tolera 30 minutos), nombre dudoso o ambiguo, día sin horario, horario sin aprobar, fecha fuera del contrato, puesto distinto, hoja repetida.',
      'La gravedad de una novedad sale de su categoría (un incidente es ALTA, un equipo dañado MEDIA, lo demás BAJA).',
    ],
    noHace: [
      'No conoce el horario mientras lee: así no «corrige» un nombre equivocado por el que esperaba ver.',
      'No modifica horarios, guardias ni contratos.',
      'No envía avisos ni correos a nadie.',
      'No guarda nada fuera de Contratación Pública y de este registro de actividad.',
    ],
    datos: [
      'La foto se guarda en la base de datos de la aplicación (tabla de archivos), no en Google Drive.',
      'La foto se envía a Google Vertex AI (Gemini) solo para leerla; no se envía el horario ni nombres de guardias.',
      'Cada lectura queda en el registro de actividad con quién la pidió, cuánto tardó, el modelo y los tokens usados.',
    ],
    limites: [
      'La letra a mano difícil o una foto movida se lee mal: por eso toda lectura se puede corregir en pantalla y la comparación se repite al guardar.',
      'Una hoja con varios días se separa por fecha; si no se lee la fecha, la línea se descarta y se avisa en observaciones.',
      'Sin horas configuradas en el código del turno (Contratación Pública → Horarios de los turnos) solo se compara la persona, no la hora.',
      'Si el agente se desactiva o la IA no está configurada, la foto se guarda sin leer y se puede transcribir a mano.',
    ],
  },
  {
    scope: SCOPE_ENTREGAS,
    nombre: NOMBRE_AGENTE_ENTREGAS,
    resumen:
      'Mira cada documento que otra área entrega y deja una nota para quien aprueba: «Parece correcto» o «Revisar» con el motivo (sin firma o sello, vencido, ilegible, de otro periodo).',
    dondeSeUsa:
      'Contratación Pública → Por aprobar (lista y panel de revisión). Solo lo ve quien tenga Contratación Pública con permiso de escribir.',
    recibe: [
      'El archivo entregado: PDF, imagen (JPG, PNG, WebP), Word o Excel (estos dos se convierten antes a PDF), de hasta 15 MB.',
      'El texto de «Instrucciones» de este agente (cómo son los documentos de la empresa) y la fecha de hoy.',
    ],
    hace: [
      'Describe lo que ve: si el documento se lee bien, qué parece ser, si un documento de ese tipo lleva firma o sello y si lo tiene, la fecha de vencimiento si el propio documento la escribe y el periodo que dice cubrir (por ejemplo «del 24 de agosto al 23 de septiembre»). No recibe el mes de la solicitud: lo compara el sistema.',
      'Deja la nota en «Por aprobar»: una etiqueta en la lista y un cuadro en el panel de revisión, con el motivo y una propuesta de texto para rechazar.',
    ],
    decide: [
      'NO aprueba ni rechaza: lo hace una persona. El agente solo sugiere.',
      'El veredicto sale de reglas fijas del sistema, iguales cada vez: «Revisar» si no se lee, si debería llevar firma o sello y no se ve (o no está claro), si la fecha de vencimiento que escribe el documento ya pasó, o si el periodo que dice cubrir no toca el mes de la solicitud (un periodo que cruza de mes vale para los dos). Si no, «Parece correcto».',
    ],
    noHace: [
      'No comprueba que sea el documento que se pidió, ni que sea del mes correcto: no conoce el nombre pedido, la entidad ni el mes.',
      'No lee documentos entregados como enlace externo, ni ZIP.',
      'No aprueba, rechaza, avisa ni envía correos a nadie.',
      'No modifica ni borra el archivo.',
    ],
    datos: [
      'El archivo se envía a Google Vertex AI (Gemini) solo para leerlo; se descarga de la carpeta de Drive de la entidad y no se guarda copia.',
      'Cada revisión queda en el registro de actividad con quién la disparó, cuánto tardó, el modelo y los tokens usados; el resultado se guarda junto al documento y se rehace si se vuelve a entregar.',
    ],
    limites: [
      'Que el agente diga «Parece correcto» no es garantía: solo cubre firma o sello, vigencia, periodo y que se lea. Quien aprueba sigue mirando el documento.',
      'Si el documento no escribe fecha de vencimiento, no se puede saber si está vigente; si no dice qué periodo cubre, no se compara el mes. Un documento que se pide de un mes distinto al de la solicitud (por ejemplo una planilla del mes anterior) saldrá como «Revisar»: es solo una sugerencia.',
      'Una firma pequeña en una foto de baja calidad puede salir como «no está claro»: por eso es una sugerencia.',
      'Lo dispara el navegador de quien entrega justo después de entregar; si esa persona cierra la pestaña antes, quien aprueba puede pedir la revisión desde el panel.',
    ],
  },
  {
    scope: SCOPE_BITACORA_RESUMEN,
    nombre: NOMBRE_AGENTE_BITACORA_RESUMEN,
    resumen:
      'Redacta el «resumen del día» de la Bitácora del equipo: un párrafo corto y unas viñetas con lo que una persona hizo ese día, usando solo las cifras que calcula el sistema.',
    dondeSeUsa:
      'Bitácora → Mi hoja del día (botón «Generar resumen») y Bitácora → Actividad del día. Lo genera la propia persona o quien tenga permiso de ver la bitácora del equipo.',
    recibe: [
      'Las cifras del día ya calculadas por el sistema: primera y última actividad, acciones por módulo con ejemplos, sitios web con su título y minutos, eventos de Google, silencios y tiempo extra.',
      'Lo que la persona anotó a mano ese día («Lo que anoté yo»), marcado aparte.',
      'El texto de «Instrucciones» de este agente (cómo quiere la empresa que se redacte).',
    ],
    hace: [
      'Escribe un párrafo de máximo 3 frases y entre 3 y 6 viñetas, en español, con esas cifras.',
      'Presenta lo anotado por la persona como «según anotó la persona», separado de lo registrado automáticamente.',
    ],
    decide: [
      'NO calcula ni decide nada: las cifras salen de código. Si el modelo no responde o no devuelve el formato esperado, el sistema guarda un resumen calculado con una plantilla fija, igual de exacto.',
    ],
    noHace: [
      'No evalúa ni juzga la productividad de nadie.',
      'No inventa cifras, tareas ni nombres.',
      'No envía avisos ni correos; no modifica la hoja ni las anotaciones.',
    ],
    datos: [
      'Se envían a Google Vertex AI (Gemini, Estados Unidos) las cifras del día, los títulos de las páginas visitadas (nunca el enlace completo) y el texto que la persona anotó.',
      'Cada resumen queda en el registro de actividad con quién lo pidió, cuánto tardó, el modelo y los tokens usados; el resultado se guarda en la Bitácora y se reutiliza mientras no haya datos nuevos.',
    ],
    limites: [
      'Solo resume lo que la Bitácora ve: app.gemeseg, Google y el navegador con la extensión. Poca actividad registrada no significa poco trabajo.',
      'Se puede regenerar hasta 10 veces por persona y día; sin datos nuevos se devuelve el ya guardado.',
      'Si el agente se desactiva o la IA no está configurada, el resumen sale con la plantilla calculada.',
    ],
  },
  {
    scope: SCOPE_MARKETING_ESTRATEGA,
    nombre: NOMBRE_AGENTE_MARKETING_ESTRATEGA,
    resumen:
      'Convierte una idea en un plan de marketing completo y deja borradores de contenido para que una persona los apruebe.',
    dondeSeUsa: 'Marketing → Campañas (botón «Armar plan»). Solo con la sección Marketing.',
    recibe: ['La idea y el objetivo escritos por Marketing.', 'La Base de Conocimiento y los ajustes de la empresa.'],
    hace: [
      'Propone público, mercado, canales, calendario, KPIs, presupuesto y piezas de contenido.',
      'Entrega textos, guiones de video y prompts de imagen como borradores.',
    ],
    decide: ['No publica ni envía nada: todo queda como borrador hasta la aprobación humana.'],
    noHace: ['No promete precios, descuentos ni resultados.', 'No envía correos ni mensajes.'],
    datos: ['Se envían a Vertex AI solo la idea, el objetivo y el contexto de la empresa. Cada corrida queda en AgentRun.'],
    limites: ['Si el modelo no responde o cambia el formato, se guarda un plan con plantilla fija y se avisa.'],
  },
  {
    scope: SCOPE_MARKETING_REVISOR,
    nombre: NOMBRE_AGENTE_MARKETING_REVISOR,
    resumen: 'Revisa el plan propuesto y deja avisos de marca, precios y consentimiento antes de la aprobación.',
    dondeSeUsa: 'Marketing → Campañas, dentro de la pantalla de aprobación.',
    recibe: ['El plan y las piezas generadas.', 'Las reglas que la empresa escribió en las instrucciones del agente.'],
    hace: ['Marca observaciones cortas por pieza cuando algo puede necesitar revisión.'],
    decide: ['No aprueba ni rechaza: solo sugiere. La aprobación la hace una persona.'],
    noHace: ['No modifica el contenido ni lo envía.'],
    datos: ['Cada revisión queda registrada en AgentRun con el modelo y los tokens.'],
    limites: ['Es una sugerencia: la persona que aprueba sigue siendo responsable de lo que se publique.'],
  },
  {
    scope: SCOPE_VENTAS_PLANIFICADOR,
    nombre: NOMBRE_AGENTE_VENTAS_PLANIFICADOR,
    resumen:
      'Propone a cada vendedor qué clientes visitar esta semana, qué ofrecerles y qué preguntarles, para que la persona solo apruebe o rechace.',
    dondeSeUsa: 'Ventas → Planificación y campo → «Semana propuesta». Cada vendedor ve y decide las suyas.',
    recibe: [
      'Solo los clientes y oportunidades abiertas asignadas a esa persona, con su etapa, monto cotizado, próxima acción, última visita y lugar.',
      'La meta del mes de esa persona y su avance, si están definidas.',
      'Las ventas ganadas recientes de la empresa y la sección VENTAS de la Base de Conocimiento, para inferir qué perfil de cliente conviene repetir.',
      'El texto de «Instrucciones» de este agente y los nombres ya registrados en el Directorio.',
      'Un resumen de las propuestas que esa persona rechazó (con su motivo) y de cómo terminaron las visitas anteriores.',
    ],
    hace: [
      'Elige hasta 8 visitas para la semana (lunes a viernes), con el motivo de ir ahora, qué ofrecer y qué preguntar.',
      'Propone clientes NUEVOS con el perfil de las ventas ganadas (por ejemplo, otro banco si ganó con un banco) y los pone primero en la semana; el servidor verifica cada nombre en el mapa antes de mostrarlo.',
      'Reparte las visitas por día agrupando por ciudad cuando puede.',
    ],
    decide: [
      'NO agenda nada por su cuenta: toda idea queda «pendiente» hasta que la persona la acepta (se crea la visita) o la rechaza con un motivo.',
      'El lugar, el cliente y la oportunidad los toma el sistema de los datos reales: para los clientes actuales el modelo elige de una lista cerrada; para los clientes nuevos propone un nombre real que el sistema confirma en OpenStreetMap y descarta si no existe o ya está en el Directorio.',
      'Aceptar una prospección nueva crea solo la visita, con el nombre verificado, sin dar de alta un cliente en el Directorio.',
      'Si la persona pide «solo nuevos», «solo clientes actuales», «hasta 30 km» o «4 nuevos» al volver a proponer, ese pedido manda: por defecto los nuevos tienen prioridad y los actuales rellenan los cupos que queden.',
    ],
    noHace: [
      'No promete precios ni descuentos.',
      'No envía correos ni mensajes a clientes.',
      'No toca clientes de otro vendedor.',
    ],
    datos: [
      'Se envían a Google Vertex AI (Gemini) los nombres de los clientes candidatos, etapas, montos y ciudades de esa persona, no teléfonos ni correos.',
      'Cada corrida queda en el registro de actividad con el modelo y los tokens; cada propuesta guarda quién la decidió y por qué.',
    ],
    limites: [
      'Si el modelo no responde o devuelve un formato inesperado, el sistema arma la semana con reglas fijas (próximas acciones vencidas, cotizaciones sin respuesta, oportunidades estancadas) y lo indica; en ese caso no hay prospecciones nuevas.',
      'Un cliente nuevo solo se muestra si OpenStreetMap confirma que existe en Ecuador; sin ventas ganadas ni Base de Conocimiento no se propone prospección nueva.',
      'Todavía no ordena por distancia exacta: agrupa por ciudad.',
    ],
  },
];

export const documentacionDeAgente = (scope: string | null | undefined) =>
  DOCUMENTACION_AGENTES.find((d) => d.scope === scope) ?? null;

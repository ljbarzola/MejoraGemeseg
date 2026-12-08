// Guías «Cómo conectar» de cada canal de Marketing. TODO el texto que ve la empresa cliente vive aquí:
// para cambiar una guía basta editar este archivo (la clave es la misma de marketingCanales.ts).
// Español sencillo, sin jerga. Pasos: de 3 a 6. Problemas: 2 o 3.
// Origen: _informes-equipo/marketing-integraciones-investigacion.md («Qué pedirle a la empresa cliente»).

export interface GuiaConexion {
  /** Qué cuentas o cosas debe tener lista la empresa antes de empezar. */
  antes: string[];
  /** Pasos numerados y cortos. */
  pasos: string[];
  /** Problemas comunes: qué se ve y por qué pasa / cómo se arregla. */
  problemas: Array<{ problema: string; solucion: string }>;
  /** Qué podrá hacer la app y qué no, en una línea. */
  alcance: string;
  /** true = la conexión aún es simulada: se muestra la etiqueta «Disponible próximamente». */
  proximamente: boolean;
  /** Nota opcional de lo que se puede hacer mientras tanto. */
  mientrasTanto?: string;
  /** Texto propio para el aviso «próximamente» cuando no hay nada que conectar (p. ej. la landing page). */
  avisoProximo?: string;
}

export const GUIAS_CONEXION: Record<string, GuiaConexion> = {
  META: {
    antes: [
      'Una página de Facebook de tu empresa.',
      'Una cuenta de Instagram profesional (de negocio o de creador), vinculada a esa página.',
      'Ser administrador de la página. Si la maneja una agencia, ella conecta o te da el rol.',
      'Solo si harás anuncios pagados: una cuenta de anuncios activa, con método de pago y rol de anunciante o administrador.',
    ],
    pasos: [
      'Pulsa «Conectar con Meta».',
      'Inicia sesión con la cuenta que administra la página.',
      'Elige la página, la cuenta de Instagram y, si haces anuncios, la cuenta de anuncios.',
      'Acepta los permisos que te muestra Meta.',
      'Vuelves aquí y el canal dice «Conectado».',
    ],
    problemas: [
      { problema: 'No aparece mi página.', solucion: 'Casi siempre es porque no eres administrador. Pide a quien la administra que te dé ese rol y vuelve a intentar.' },
      { problema: 'No aparece mi Instagram.', solucion: 'Debe ser una cuenta profesional y estar vinculada a la página de Facebook. Se cambia en la configuración de Instagram.' },
      { problema: 'No puedo elegir la cuenta de anuncios.', solucion: 'Falta el método de pago o tu rol en esa cuenta. Revísalo en Meta y reintenta.' },
    ],
    alcance: 'Podrá publicar y programar en tu página e Instagram y dejar los anuncios creados en pausa; no activa anuncios ni gasta dinero sin que una persona lo apruebe.',
    proximamente: true,
  },

  GOOGLE_ADS: {
    antes: [
      'Una cuenta de Google Ads activa, con el pago configurado.',
      'Entrar con un correo que sea administrador o estándar en esa cuenta (con acceso de solo lectura no se pueden crear campañas).',
      'Si la cuenta la maneja una agencia, que ella la vincule a su cuenta administradora.',
    ],
    pasos: [
      'Pulsa «Conectar con Google».',
      'Inicia sesión con el correo que tiene acceso a tu cuenta de Google Ads.',
      'Elige la cuenta de Google Ads que quieres usar.',
      'Acepta el permiso que te muestra Google.',
      'Vuelves aquí y el canal dice «Conectado».',
    ],
    problemas: [
      { problema: 'No aparece mi cuenta de Google Ads.', solucion: 'Ese correo no tiene acceso. Pide a un administrador que te invite desde Google Ads y acepta la invitación.' },
      { problema: 'Me deja conectar, pero no crear campañas.', solucion: 'Tu acceso es de solo lectura. Pide el rol estándar o administrador.' },
      { problema: 'Mi cuenta la lleva una agencia.', solucion: 'La agencia debe vincular tu cuenta a la suya o conectar ella misma.' },
    ],
    alcance: 'Podrá crear campañas con palabras clave y textos, siempre en pausa; no las activa ni cambia tu presupuesto.',
    proximamente: true,
  },

  GOOGLE_PERFIL: {
    antes: [
      'La ficha de tu negocio en Google (Perfil de Negocio) ya verificada, con dirección y sitio web. Crearla no basta: tiene que estar verificada.',
      'Ser propietario o administrador de esa ficha, con el mismo correo que aparece en su lista de administradores.',
    ],
    pasos: [
      'Pulsa «Conectar con Google».',
      'Inicia sesión con el correo propietario o administrador de la ficha.',
      'Elige la ficha de tu negocio.',
      'Acepta el permiso que te muestra Google.',
      'Vuelves aquí y el canal dice «Conectado».',
    ],
    problemas: [
      { problema: 'No aparece mi ficha.', solucion: 'Puede que aún no esté verificada o que tu correo no figure como administrador. Revísalo en tu Perfil de Negocio.' },
      { problema: 'Tengo varias fichas.', solucion: 'Elige solo las que quieres usar con Marketing; puedes cambiarlas después.' },
    ],
    alcance: 'Podrá publicar novedades y preparar respuestas a reseñas para que las apruebes; no modifica los datos de tu ficha.',
    proximamente: true,
  },

  WHATSAPP: {
    antes: [
      'Un número propio para WhatsApp Business. No puede estar activo en la app normal de WhatsApp al registrarlo.',
      'Tu cuenta de Meta para empresas (Business Manager), con rol de administrador.',
      'Mensajes (plantillas) aprobados por Meta y la aceptación de cada contacto para recibirlos. Sin eso no se puede enviar marketing.',
      'Meta cobra por cada mensaje de marketing entregado, a tu cuenta.',
    ],
    pasos: [
      'Pulsa «Conectar WhatsApp».',
      'Inicia sesión con Meta con la cuenta que administra tu negocio.',
      'Registra tu número y confírmalo con el código que te llega.',
      'Acepta los permisos que te muestra Meta.',
      'Crea o elige los mensajes (plantillas); Meta los revisa antes de poder usarlos.',
      'Vuelves aquí y el canal dice «Conectado».',
    ],
    problemas: [
      { problema: 'Mi número no se deja registrar.', solucion: 'Sigue activo en la app normal de WhatsApp. Bórralo de esa app o usa otro número.' },
      { problema: 'Meta no aprueba mi mensaje.', solucion: 'Suele rechazar textos confusos o sin un motivo claro. Hazlo más simple y envíalo de nuevo.' },
      { problema: 'No puedo escribirle a un contacto.', solucion: 'No consta que haya aceptado recibir mensajes. Solo se escribe a quien lo aceptó.' },
    ],
    alcance: 'Podrá enviar mensajes aprobados a contactos que aceptaron recibirlos; no escribe a quien no dio su permiso.',
    proximamente: true,
  },

  CORREO: {
    antes: [
      'Un dominio propio (por ejemplo, tuempresa.com).',
      'Acceso a la configuración de ese dominio, o a la persona que lo administra.',
      'Que las direcciones desde las que se envía sean de ese dominio.',
      'Contactos que aceptaron recibir tus correos. No se cargan listas compradas.',
      'No necesitas cuenta de Google ni de Meta.',
    ],
    pasos: [
      'Pulsa «Conectar correo».',
      'Escribe tu dominio y la dirección desde la que saldrán los correos.',
      'Copia los datos de verificación que te muestra la app (SPF, DKIM y DMARC) y pásalos a quien administra tu dominio.',
      'Pulsa «Comprobar». Cuando estén bien verás «Conectado».',
    ],
    problemas: [
      { problema: 'Sigue «pendiente de verificar».', solucion: 'Los datos del dominio pueden tardar unas horas en activarse. Espera y vuelve a pulsar «Comprobar».' },
      { problema: 'No sé quién administra mi dominio.', solucion: 'Suele ser donde lo compraste o tu proveedor de internet. Pregunta ahí.' },
      { problema: 'Mis correos caen en spam.', solucion: 'Falta algún dato de verificación o la lista incluye personas que no aceptaron recibirlos.' },
    ],
    alcance: 'Podrá enviar correos a contactos de tu CRM, con enlace para darse de baja; no usa tu cuenta de Gmail ni envía sin aprobación.',
    proximamente: true,
  },

  LINKEDIN: {
    antes: [
      'La página de empresa de LinkedIn de tu negocio.',
      'Un correo corporativo verificado.',
      'Un superadministrador de esa página, que es quien aprueba la conexión.',
    ],
    pasos: [
      'Pulsa «Conectar con LinkedIn».',
      'Inicia sesión con la cuenta superadministradora de la página.',
      'Elige la página de tu empresa.',
      'Acepta los permisos que te muestra LinkedIn.',
      'Vuelves aquí y el canal dice «Conectado».',
    ],
    problemas: [
      { problema: 'No veo mi página.', solucion: 'Solo un superadministrador puede conectarla. Pídele ese rol a quien la administra.' },
      { problema: 'La conexión automática no está disponible.', solucion: 'Todavía no. La app deja la publicación lista y la copias a LinkedIn con un clic.' },
    ],
    alcance: 'Hoy deja la publicación lista para copiar y la subes tú; cuando se conecte, podrá publicar en la página de tu empresa.',
    proximamente: true,
    mientrasTanto: 'Mientras tanto, la pieza queda lista para copiar y publicar a mano.',
  },

  TIKTOK: {
    antes: [
      'Una cuenta de TikTok de la empresa (de negocio o de creador), a nombre de tu negocio.',
      'Que el titular de esa cuenta sea quien autorice la conexión.',
    ],
    pasos: [
      'Pulsa «Conectar con TikTok».',
      'Inicia sesión con la cuenta de la empresa.',
      'Acepta el permiso que te muestra TikTok.',
      'Vuelves aquí y el canal dice «Conectado».',
    ],
    problemas: [
      { problema: 'Mis videos quedan privados.', solucion: 'TikTok revisa primero a las apps antes de dejarlas publicar en abierto. Mientras tanto, súbelos tú.' },
      { problema: 'No me deja autorizar.', solucion: 'Debe hacerlo el titular de la cuenta. Pídele que inicie sesión él.' },
    ],
    alcance: 'Hoy entrega el guion y el video en formato vertical para que los subas tú; cuando se conecte, podrá publicarlos en tu cuenta.',
    proximamente: true,
    mientrasTanto: 'Mientras tanto, descarga el video y súbelo desde tu cuenta.',
  },

  LANDING: {
    antes: [
      'No necesitas cuentas de Facebook ni de Google.',
      'Cuando esté lista, solo si quieres una dirección propia (por ejemplo, promo.tuempresa.com): acceso a la configuración de tu dominio, o a quien lo administra.',
    ],
    pasos: [
      'Aprobarás la campaña.',
      'La IA escribirá los textos de la página.',
      'Revisarás y publicarás la página.',
      'Cada persona que llene el formulario entrará a Ventas como posible cliente.',
    ],
    problemas: [
      { problema: '¿Puedo usar esta página hoy?', solucion: 'Todavía no: la app aún no crea páginas públicas. El agente no la propone como canal y, si la eliges, la pieza queda para publicarla a mano.' },
      { problema: '¿Y las landings que ya tengo en mi sitio web?', solucion: 'Siguen funcionando aparte: sus formularios ya llegan a Ventas como posibles clientes (Ventas → Configuración).' },
    ],
    alcance: 'Cuando esté lista, creará la página con su formulario y llevará cada contacto a Ventas; no necesitará permisos de otras plataformas.',
    proximamente: true,
    avisoProximo: 'Esta función aún no está activa: no hay nada que conectar. Estos son los pasos que tendrá cuando se active.',
    mientrasTanto: 'Mientras tanto, usa las landings de tu sitio web o los otros canales.',
  },
};

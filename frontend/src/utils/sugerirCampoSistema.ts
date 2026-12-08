// Sugiere con qué dato del sistema autocompletar una variable de plantilla de
// RRHH, comparando su nombre/etiqueta con los códigos de SYSTEM_FIELDS del
// backend (contract.service.ts). Es solo una sugerencia: el usuario la revisa
// y puede cambiarla en "Autocompletar con". Ante la duda devuelve null (campo
// manual), porque un dato equivocado en un documento legal es peor que uno vacío.

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Si el texto habla de otra persona u organización, el dato NO es del guardia.
const OTRA_PERSONA = /\b(representante|gerente|apoderado|apoderada|testigo|legal|conyuge|esposo|esposa|hijo|hija|familiar|referencia|garante)\b/;
const OTRA_ENTIDAD = /\b(empresa|compania|cliente|entidad|institucion|empleador)\b/;

const NOMBRE_COMPLETO =
  /^(nombre|nombres|nombre completo|nombres completos|nombre y apellido|nombre y apellidos|nombres y apellidos|apellidos y nombres|apellidos y nombre|(nombre|nombres)( completo| completos)? (del|de la) (trabajador|trabajadora|empleado|empleada|guardia|colaborador|colaboradora|contratado|contratada|persona)|trabajador|trabajadora|empleado|empleada|guardia|colaborador|colaboradora)$/;

// ── Datos del contrato y de la empresa ──────────────────────────────────────
// «Día», «Mes», «Año», «Ciudad», «RUC», «Representante legal»… en un documento
// son del DOCUMENTO o de la EMPRESA, no del guardia, aunque la usuaria haya
// creado un campo con ese nombre en la ficha. Por eso se evalúan ANTES de
// comparar con los campos personalizados de la ficha. Solo coinciden nombres
// completos (con ^…$): «ciudad de nacimiento» o «teléfono del representante»
// no entran aquí.
const REGLAS_CONTRATO: Array<[RegExp, string]> = [
  [/^(dia|dia de hoy|dia de firma|dia firma|dia actual|dia de suscripcion)$/, 'DIA'],
  [/^(mes numero|mes en numero|mes num|numero de mes|numero del mes)$/, 'MES'],
  [/^(mes|mes actual|mes de hoy|mes de firma|mes firma|mes en letras|mes letras|mes de suscripcion)$/, 'MES_LETRAS'],
  [/^(ano|anio|ano actual|anio actual|ano de hoy|ano de firma|ano firma|ano de suscripcion)$/, 'ANIO'],
  [/^fecha( de hoy| de firma| actual| de suscripcion)? (en )?letras$/, 'FECHA_LETRAS'],
  [/^fecha( actual| de hoy| de firma| de suscripcion| de inicio| de ingreso| de contratacion)?$/, 'FECHA_INICIO'],
  [/^(ciudad|ciudad de firma|ciudad firma|ciudad de suscripcion|lugar|lugar de firma|lugar de suscripcion)$/, 'CIUDAD_FIRMA'],
  [/^(ruc|ruc de la empresa|ruc empresa|ruc del empleador|ruc empleador)$/, 'EMPRESA_RUC'],
  [/^((nombre )?(del |de la )?(representante legal|representante)( (de la|del) (empresa|compania|empleador))?)$/, 'EMPRESA_REPRESENTANTE'],
];

function sugerirContrato(t: string, candidatos: CandidatoCampo[]): string | null {
  for (const [regla, codigo] of REGLAS_CONTRATO) {
    if (!regla.test(t)) continue;
    // Si ya se cargó la lista del servidor y ese dato no está, no se sugiere un código fantasma.
    if (candidatos.length > 0 && !candidatos.some((c) => c.code === codigo)) return null;
    return codigo;
  }
  return null;
}

function sugerirDesde(t: string): string | null {
  if (!t) return null;

  if (/\bemergencia\b/.test(t)) {
    if (/\b(telefono|celular|movil|convencional|numero)\b/.test(t)) return 'CONTACTO_EMERGENCIA_TELEFONO';
    if (/\b(nombre|nombres|contacto)\b/.test(t)) return 'CONTACTO_EMERGENCIA_NOMBRE';
    return null;
  }

  // Empresa/entidad primero: "razon social" y "empleador" no son datos del guardia.
  if (/\b(razon social|empleador)\b/.test(t) || /^(empresa|compania)$/.test(t)) return 'EMPRESA';
  if (/^(entidad|cliente|institucion)( asignad[oa])?$/.test(t)) return 'ENTIDAD';

  // A partir de aquí son datos personales: si es de otra persona o empresa, manual.
  if (OTRA_PERSONA.test(t) || OTRA_ENTIDAD.test(t)) return null;

  // «Ciudad de nacimiento», «ciudad de domicilio»…: son lugares, no la fecha ni la dirección
  // (y no hay un dato para ellos): quedan manuales. «Ciudad» sola es del contrato (arriba).
  if (/\b(ciudad|lugar|provincia|canton|pais|parroquia)\b/.test(t)) return null;

  if (/\bnacimiento\b/.test(t)) return 'FECHA_NACIMIENTO';
  if (/\b(cedula|identificacion|ci)\b/.test(t)) return 'CEDULA';
  if (/\b(puesto|cargo|ocupacion)\b/.test(t)) return 'PUESTO';
  if (/\b(horario|jornada)\b/.test(t)) return 'HORARIO';
  if (/\b(salario|sueldo|remuneracion)\b/.test(t)) return 'SALARIO';
  if (/\b(telefono|celular|movil|convencional)\b/.test(t)) return 'TELEFONO';
  if (/\b(correo|email|e mail|mail)\b/.test(t)) return 'EMAIL';
  if (/\b(direccion|domicilio)\b/.test(t)) return 'DIRECCION';
  if (NOMBRE_COMPLETO.test(t)) return 'NOMBRE';

  return null;
}

export interface CandidatoCampo {
  code: string;
  label: string;
  personalizado?: boolean;
}

// ── Parecido por nombre ─────────────────────────────────────────────────────
// Para los campos que el usuario agregó a la ficha (y como red de seguridad con
// los fijos) se compara el nombre de la variable con la etiqueta del dato:
// ignora tildes, mayúsculas, plurales y el orden de las palabras, y tolera una
// errata. Si dos datos distintos empatan, NO se sugiere ninguno.

const PALABRAS_RELLENO = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'en', 'a']);

function raiz(token: string): string {
  if (token.length > 4 && token.endsWith('es')) return token.slice(0, -2);
  if (token.length > 3 && token.endsWith('s')) return token.slice(0, -1);
  return token;
}

function tokens(t: string): string[] {
  return t
    .split(' ')
    .filter((x) => x && !PALABRAS_RELLENO.has(x))
    .map(raiz)
    .sort();
}

function distancia(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** 0..1: 1 = mismo nombre (aunque cambie el orden, plural o tildes). */
function parecido(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const ja = ta.join(' ');
  const jb = tb.join(' ');
  if (ja === jb) return 1;
  // Palabras cortas (año, día, mes…): solo cuentan si son idénticas.
  if (Math.min(ja.length, jb.length) < 4) return 0;
  return 1 - distancia(ja, jb) / Math.max(ja.length, jb.length);
}

const UMBRAL_PARECIDO = 0.8;

function sugerirPorParecido(t: string, candidatos: CandidatoCampo[]): string | null {
  if (!t) return null;
  const hablaDeOtro = t.match(OTRA_PERSONA) || t.match(OTRA_ENTIDAD);
  let mejor = 0;
  let codigos: string[] = [];
  for (const c of candidatos) {
    const eti = normalizar(c.label);
    // "teléfono del representante" nunca debe caer en "Teléfono" del guardia.
    if (hablaDeOtro && !eti.includes(hablaDeOtro[0])) continue;
    const p = parecido(t, eti);
    if (p < UMBRAL_PARECIDO) continue;
    if (p > mejor + 1e-9) {
      mejor = p;
      codigos = [c.code];
    } else if (Math.abs(p - mejor) <= 1e-9 && !codigos.includes(c.code)) {
      codigos.push(c.code);
    }
  }
  return codigos.length === 1 ? codigos[0] : null;
}

/**
 * Código sugerido para «Autocompletar con» de esa variable, o null si debe
 * quedar manual. Orden: datos del contrato/empresa (día, mes, año, ciudad, RUC…)
 * → nombre idéntico a un campo de la ficha → reglas de los datos fijos del
 * guardia → parecido de nombres con cualquier dato disponible.
 */
export function sugerirCampoSistema(
  variableName: string,
  label?: string,
  candidatos: CandidatoCampo[] = [],
): string | null {
  const textos = [normalizar(variableName), label ? normalizar(label) : ''].filter(Boolean);
  const personalizados = candidatos.filter((c) => c.personalizado);

  // Datos del contrato y de la empresa: mandan sobre los campos de la ficha.
  for (const t of textos) {
    const delContrato = sugerirContrato(t, candidatos);
    if (delContrato) return delContrato;
  }
  for (const t of textos) {
    const exacto = personalizados.filter((c) => parecido(t, normalizar(c.label)) === 1);
    if (exacto.length === 1) return exacto[0].code;
  }
  // Si la lista del servidor ya llegó, nunca se sugiere un dato que no se ofrece (p. ej. «Empresa»,
  // que dejó de existir con los datos del sistema del contrato).
  const disponible = (codigo: string) => candidatos.length === 0 || candidatos.some((c) => c.code === codigo);
  for (const t of textos) {
    const porRegla = sugerirDesde(t);
    if (porRegla && disponible(porRegla)) return porRegla;
  }
  for (const t of textos) {
    const porParecido = sugerirPorParecido(t, candidatos);
    if (porParecido) return porParecido;
  }
  return null;
}

/**
 * Listas que no vienen como una tabla limpia (RRHH, 2026-12-24): una fila con el nombre de la entidad y debajo sus guardias,
 * títulos de columna repetidos en cada bloque (incluso con las columnas en otro orden), títulos de portada, totales, notas y firmas.
 * Aquí se decide qué es cada fila, se deja cada persona con su grupo y se acomodan todos los bloques en las mismas columnas.
 * Funciones puras, sin base de datos ni IA: la IA solo puede corregir las filas «dudosas» a través de `decisiones`.
 */
import { ES_CONTEO, ES_FIRMA, ES_TOTAL, pareceCedula, pareceNombre } from '../../../common/utils/listas-excel.util';
import { CampoImport, ColumnaLeida, emparejarColumnas, esTituloDeColumna, normalizar } from './padron-importar.util';

export { pareceCedula, pareceNombre };

export interface FilaHoja {
  /** Número de fila en la hoja del archivo. */
  fila: number;
  celdas: string[];
  /** Tenía celdas combinadas a lo ancho (típico de un título). */
  combinada?: boolean;
}

export type TipoSaltada = 'GRUPO' | 'ENCABEZADO' | 'NOTA' | 'SIN_PERSONA';
export type DecisionFila = 'persona' | 'grupo' | 'nota';

export interface FilaPersona {
  fila: number;
  celdas: string[];
  grupo?: string;
}

export interface FilaSaltada extends FilaPersona {
  tipo: TipoSaltada;
  texto: string;
  motivo: string;
}

export interface HojaArmada {
  encabezados: string[];
  filas: FilaPersona[];
  saltadas: FilaSaltada[];
  grupos: string[];
  /** Filas que podrían ser persona o título: se le pueden preguntar a la IA. */
  dudosas: { fila: number; texto: string }[];
  /** La hoja no trae ninguna fila de títulos de columna. */
  sinEncabezado: boolean;
}

export const MOTIVO_SALTADA: Record<TipoSaltada, string> = {
  GRUPO: 'Título de grupo (entidad)',
  ENCABEZADO: 'Títulos de columna',
  NOTA: 'Título, total, nota o firma',
  SIN_PERSONA: 'Fila sin nombre ni cédula',
};

// ───────────────────────────── Señales de una celda o fila ─────────────────────────────

const PALABRAS_ENTIDAD = new RegExp(
  '\\b(hospital|clinica|maternidad|colegio|escuela|unidad educativa|universidad|instituto|ministerio|gad|municipio|alcaldia|prefectura|agencia|bloque|edificio|torre|planta|puesto|zona|sector|cliente|entidad|empresa|' +
  'corporacion|fundacion|centro|distrito|coordinacion|direccion distrital|banco|cooperativa|consejo|cetad|cnel|cne|mall|urbanizacion|ciudadela|conjunto|residencial|bodega|terminal|aeropuerto|biblioteca|museo|parque|fabrica|' +
  'hacienda|camaronera|hotel|supermercado|sucursal|oficina|campamento|proyecto|contrato|registro civil|sede|estacion|subestacion|complejo|club|s a|cia|ltda)\\b',
);

const ETIQUETA_GRUPO = /^\s*(entidad|cliente|instituci[oó]n|puesto|lugar|sector|agencia|proyecto|unidad|sitio|sede|contrato|punto|bloque|zona)(\s+de\s+(trabajo|servicio))?\s*[:\-–]\s*(\S.*)$/i;
const SOLO_ETIQUETA_GRUPO = /^(entidad|cliente|institucion|puesto|lugar|sector|agencia|proyecto|unidad|sitio|sede|contrato|punto|bloque|zona)( de trabajo| de servicio)?$/;

const NOTA_SUELTA = /^(observacion|observaciones|obs|nota|notas|fecha|actualizado|corte|pagina|ruc|ing|lcdo|lcda|abg|msc|jefe|gerente|coordinador|supervisor)\b/;
const NOTA_CON_DOS_PUNTOS = /^\s*(direcci[oó]n|responsable|supervisor|jefe|coordinador|gerente|turno|horario|tel[eé]fono|provincia|ciudad|mes|periodo)\s*:/i;
const TITULO_DOCUMENTO = /^(listado|lista|nomina|reporte|registro|cuadro|distributivo|detalle|informe|control|personal|guardias)\b/;

/** Celdas con texto, sin las que son solo un número de orden («1», «2.»). */
const utiles = (c: string[]) => c.map((x) => x.trim()).filter((x) => x !== '' && !/^\d{1,4}[.)]?$/.test(x));

interface Info {
  f: FilaHoja;
  llenas: string[];
  /** Columna de la primera celda que parece cédula, o -1. */
  ced: number;
  /** Textos distintos (una celda combinada repetida cuenta una vez). */
  textos: string[];
  esEncabezado: boolean;
  /** Fila en blanco justo antes. */
  trasBlanco: boolean;
}

/** Fila de títulos: sin cédulas y con al menos dos celdas que son nombres de columna (y son la mayoría de lo escrito). */
function esFilaEncabezado(llenas: string[], personalizados: CampoImport[]): boolean {
  if (llenas.some(pareceCedula)) return false;
  const distintas = [...new Set(llenas.map((x) => normalizar(x)))];
  const titulos = llenas.filter((x) => esTituloDeColumna(x, personalizados));
  const n = new Set(titulos.map((x) => normalizar(x))).size;
  const indices = llenas.filter((x) => /^(n|no|nro|num|item|ord|orden)$/.test(normalizar(x))).length;
  return n >= 2 && (n >= 3 || n * 2 >= distintas.length - indices);
}

// ───────────────────────────── Columnas de un bloque ─────────────────────────────

interface Disposicion {
  /** Clave de cada columna del bloque (la misma en todos los bloques para el mismo dato). */
  claves: string[];
}

/** Acomoda las columnas de todos los bloques en una sola lista: la cédula va con la cédula aunque en un bloque esté en otro lugar. */
class Columnas {
  private readonly indice = new Map<string, number>();
  readonly titulos: string[] = [];

  posicion(clave: string, titulo?: string): number {
    let i = this.indice.get(clave);
    if (i === undefined) {
      i = this.titulos.length;
      this.indice.set(clave, i);
      this.titulos.push('');
    }
    if (titulo && !this.titulos[i]) this.titulos[i] = titulo;
    return i;
  }

  disposicion(encabezado: string[], personalizados: CampoImport[]): Disposicion {
    const cols: ColumnaLeida[] = encabezado.map((e, i) => ({ indice: i, encabezado: e, muestras: [] }));
    const mapa = emparejarColumnas(cols, personalizados);
    const veces = new Map<string, number>();
    const claves = encabezado.map((e, i) => {
      const base = mapa[i] ?? (normalizar(e) ? `h:${normalizar(e)}` : `c:${i}`);
      const k = veces.get(base) ?? 0;
      veces.set(base, k + 1);
      const clave = k ? `${base}#${k}` : base;
      this.posicion(clave, e.trim() || undefined);
      return clave;
    });
    return { claves };
  }
}

// ───────────────────────────── Armar la hoja ─────────────────────────────

const masRepetido = (n: number[]): number => {
  const c = new Map<number, number>();
  for (const x of n) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
};

export function armarHoja(
  filasHoja: FilaHoja[],
  personalizados: CampoImport[] = [],
  decisiones: Map<number, DecisionFila> = new Map(),
): HojaArmada {
  const info: Info[] = [];
  let anterior = 0;
  for (const f of filasHoja) {
    const llenas = f.celdas.map((x) => x.trim()).filter(Boolean);
    if (llenas.length === 0) continue;
    info.push({
      f,
      llenas,
      ced: f.celdas.findIndex(pareceCedula),
      textos: [...new Set(utiles(f.celdas))],
      esEncabezado: esFilaEncabezado(llenas, personalizados),
      trasBlanco: anterior > 0 && f.fila > anterior + 1,
    });
    anterior = f.fila;
  }

  // Sin ninguna fila de títulos clara: una fila con un solo título reconocible, o títulos que no conocemos, antes de la primera cédula.
  if (!info.some((x) => x.esEncabezado)) {
    const primeraCedula = info.findIndex((x) => x.ced >= 0);
    const hasta = primeraCedula >= 0 ? primeraCedula : Math.min(info.length, 1);
    const ccol = masRepetido(info.filter((x) => x.ced >= 0).map((x) => x.ced));
    for (let i = 0; i < Math.min(info.length, 15); i++) {
      const x = info[i];
      if (x.ced >= 0) break;
      const unTitulo = x.llenas.some((c) => esTituloDeColumna(c, personalizados)) && (x.llenas.length >= 2 || (info[i + 1]?.ced ?? -1) >= 0);
      const desconocidos = i < hasta && x.textos.length >= 2 && !x.llenas.some((c) => /\d{3,}/.test(c)) && (ccol < 0 || !!x.f.celdas[ccol]?.trim());
      if (unTitulo || desconocidos) { x.esEncabezado = true; break; }
    }
  }

  const sinEncabezado = !info.some((x) => x.esEncabezado);
  const conCedula = info.filter((x) => !x.esEncabezado && x.ced >= 0);
  // ¿Cuántas celdas suele llenar una persona? Si es una sola (lista de nombres), una fila de una celda no es rara.
  const tipicas = conCedula.map((x) => x.llenas.length).sort((a, b) => a - b);
  const soloNombres = tipicas.length === 0
    ? info.filter((x) => !x.esEncabezado && x.textos.length === 1).length > info.length / 2
    : tipicas[Math.floor(tipicas.length / 2)] <= 1;

  const primerDato = info.findIndex((x) => x.esEncabezado || x.ced >= 0);
  const siguienteUtil = (i: number) => info[i + 1];

  // ── 1. Clasificar cada fila ──
  interface Clase { tipo: 'PERSONA' | TipoSaltada; grupo?: string; dudosa?: boolean }
  const clases: Clase[] = [];
  let enPie = false;
  let hayGrupoFuerte = false;
  for (let i = 0; i < info.length; i++) {
    const x = info[i];
    const decidido = decisiones.get(x.f.fila);
    const poner = (c: Clase) => { clases[i] = c; };

    if (x.esEncabezado) { enPie = false; poner({ tipo: 'ENCABEZADO' }); continue; }
    if (x.ced >= 0 && !ES_TOTAL.test(normalizar(x.textos[0]))) { enPie = false; poner({ tipo: 'PERSONA' }); continue; }
    if (!x.llenas.some((c) => /[A-Za-zÁÉÍÓÚÑáéíóúñ]/.test(c))) { poner({ tipo: x.llenas.every((c) => /^[_\-.=*~\s]+$/.test(c)) ? 'NOTA' : 'SIN_PERSONA' }); continue; }
    if (decidido === 'persona') { poner({ tipo: 'PERSONA' }); continue; }

    const primero = x.textos[0] ?? '';
    const n = normalizar(primero);
    const todas = x.textos.map((t) => normalizar(t));

    // «ENTIDAD: Hospital X» en una o dos celdas.
    const etiqueta = x.textos.length === 1 ? ETIQUETA_GRUPO.exec(primero) : null;
    const dosCeldas = x.textos.length === 2 && SOLO_ETIQUETA_GRUPO.test(n);
    if (etiqueta || dosCeldas) {
      const nombre = (etiqueta ? etiqueta[4] : x.textos[1]).trim();
      enPie = false; hayGrupoFuerte = true;
      poner({ tipo: 'GRUPO', grupo: nombre });
      continue;
    }
    if (decidido === 'grupo') { hayGrupoFuerte = true; poner({ tipo: 'GRUPO', grupo: primero }); continue; }
    if (decidido === 'nota') { poner({ tipo: 'NOTA' }); continue; }

    if (todas.some((t) => ES_TOTAL.test(t) || ES_CONTEO.test(t))) { poner({ tipo: 'NOTA' }); continue; }
    if (todas.some((t) => ES_FIRMA.test(t))) { enPie = true; poner({ tipo: 'NOTA' }); continue; }
    if (NOTA_CON_DOS_PUNTOS.test(primero) || /^(observacion|observaciones|nota|notas)\b/.test(n) || /^fecha( de)? (corte|emision|elaboracion|actualizacion)\b/.test(n)) { poner({ tipo: 'NOTA' }); continue; }

    if (x.textos.length !== 1) { poner({ tipo: 'PERSONA' }); continue; }

    // ── Una sola cosa escrita en la fila ──
    if (esTituloDeColumna(primero, personalizados)) { poner({ tipo: 'ENCABEZADO' }); continue; }
    const esEntidad = PALABRAS_ENTIDAD.test(n);
    // Portada: antes de los primeros datos solo la fila pegada a ellos puede ser un grupo.
    const enPortada = primerDato >= 0 && i < primerDato;
    if (/\bgemeseg\b/.test(n)) { poner({ tipo: 'NOTA' }); continue; }
    if (TITULO_DOCUMENTO.test(n)) {
      const resto = primero.replace(/^.*?(?:\s[-–:]\s*|:\s*)/, '').trim();
      if (resto !== primero && PALABRAS_ENTIDAD.test(normalizar(resto)) && !/^(listado|lista|nomina|por entidad)/.test(normalizar(resto))) {
        hayGrupoFuerte = true; poner({ tipo: 'GRUPO', grupo: resto });
      } else poner({ tipo: 'NOTA' });
      continue;
    }
    if (NOTA_SUELTA.test(n) && !esEntidad) { poner({ tipo: 'NOTA' }); continue; }
    if (enPie && !esEntidad) { poner({ tipo: 'NOTA' }); continue; }
    if (primero.split(/\s+/).length > 10) { poner({ tipo: 'NOTA' }); continue; }

    const sig = siguienteUtil(i);
    const sigEsPersona = !!sig && !sig.esEncabezado && (sig.ced >= 0 || sig.textos.length >= 2);
    const sigEsEncabezado = !!sig?.esEncabezado;
    if (enPortada && i !== primerDato - 1 && !esEntidad) { poner({ tipo: 'NOTA' }); continue; }

    if (esEntidad || sigEsEncabezado || x.f.combinada) {
      enPie = false; hayGrupoFuerte = true;
      poner({ tipo: 'GRUPO', grupo: primero });
      continue;
    }
    if (pareceNombre(primero)) {
      if (soloNombres) { poner({ tipo: 'PERSONA' }); continue; }
      const pareceTitulo = x.trasBlanco && (sigEsPersona || !!sig);
      if (pareceTitulo && hayGrupoFuerte) { poner({ tipo: 'GRUPO', grupo: primero, dudosa: true }); continue; }
      poner(pareceTitulo ? { tipo: 'GRUPO', grupo: primero, dudosa: true } : { tipo: 'PERSONA', dudosa: true });
      continue;
    }
    // Una palabra suelta o con números («MATERNIDAD», «PISO 3»): título si debajo vienen personas.
    if (sig && (sigEsPersona || sigEsEncabezado)) { poner({ tipo: 'GRUPO', grupo: primero, dudosa: true }); continue; }
    poner({ tipo: 'NOTA' });
  }

  // ── 2. Columnas: cada fila de títulos define un bloque ──
  const columnas = new Columnas();
  const ancho = Math.max(1, ...info.map((x) => x.f.celdas.length));
  const titulosDe = (x: Info) => x.f.celdas.map((c) => c.trim());
  const posicional: Disposicion = { claves: Array.from({ length: ancho }, (_, i) => `c:${i}`) };
  const primerEnc = info.findIndex((_, i) => info[i].esEncabezado);
  let actual: Disposicion = primerEnc >= 0 ? columnas.disposicion(titulosDe(info[primerEnc]), personalizados) : posicional;
  if (primerEnc < 0) posicional.claves.forEach((k) => columnas.posicion(k));

  const disposiciones: Disposicion[] = [];
  for (let i = 0; i < info.length; i++) {
    if (info[i].esEncabezado) actual = columnas.disposicion(titulosDe(info[i]), personalizados);
    disposiciones[i] = actual;
  }

  // Un bloque sin títulos propios puede traer la cédula en otra columna que el anterior: se intercambian las dos.
  const cruces: (readonly [number, number] | null)[] = info.map(() => null);
  let inicio = 0;
  for (let i = 0; i <= info.length; i++) {
    const corta = i === info.length || clases[i].tipo === 'GRUPO' || clases[i].tipo === 'ENCABEZADO';
    if (!corta) continue;
    const bloque = Array.from({ length: i - inicio }, (_, k) => inicio + k).filter((k) => clases[k].tipo === 'PERSONA' && info[k].ced >= 0);
    if (bloque.length) {
      const d = masRepetido(bloque.map((k) => info[k].ced));
      const esperada = disposiciones[bloque[0]].claves.indexOf('cedula');
      const tituloPropio = info[inicio - 1]?.esEncabezado;
      if (!tituloPropio && esperada >= 0 && d !== esperada) for (let k = inicio; k < i; k++) cruces[k] = [d, esperada];
    }
    inicio = i + 1;
  }

  // ── 3. Repartir personas y filas saltadas, con su grupo ──
  const personas: { x: Info; i: number; grupo?: string }[] = [];
  const saltadas: { x: Info; i: number; tipo: TipoSaltada; grupo?: string }[] = [];
  const dudosas: HojaArmada['dudosas'] = [];
  const grupos: string[] = [];
  let grupo: string | undefined;
  let tituloPrevio = -2;
  for (let i = 0; i < info.length; i++) {
    const x = info[i];
    const c = clases[i];
    if (c.dudosa && x.textos.length === 1) dudosas.push({ fila: x.f.fila, texto: x.textos[0] });
    if (c.tipo === 'PERSONA') { personas.push({ x, i, grupo }); if (grupo && !grupos.includes(grupo)) grupos.push(grupo); continue; }
    if (c.tipo === 'GRUPO') {
      saltadas.push({ x, i, tipo: 'GRUPO', grupo });
      // Dos títulos seguidos (entidad y puesto) se juntan.
      grupo = tituloPrevio === i - 1 && grupo ? `${grupo} · ${c.grupo}` : c.grupo;
      grupo = grupo?.slice(0, 120);
      tituloPrevio = i;
      continue;
    }
    saltadas.push({ x, i, tipo: c.tipo, grupo });
  }

  const colocar = (x: Info, i: number): string[] => {
    const celdas = x.f.celdas.slice();
    const cruce = cruces[i];
    if (cruce && celdas[cruce[0]] !== undefined) {
      const [a, b] = cruce;
      [celdas[a], celdas[b]] = [celdas[b] ?? '', celdas[a] ?? ''];
    }
    const salida: string[] = [];
    celdas.forEach((v, c) => {
      const valor = (v ?? '').trim();
      if (!valor) return;
      const clave = disposiciones[i].claves[c] ?? `c:${c}`;
      const p = columnas.posicion(clave);
      salida[p] = salida[p] ? `${salida[p]} ${valor}` : valor;
    });
    return salida;
  };

  const filas = personas.map(({ x, i, grupo: g }) => ({ fila: x.f.fila, celdas: colocar(x, i), ...(g ? { grupo: g } : {}) }));
  const otras = saltadas.map(({ x, i, tipo, grupo: g }) => ({
    fila: x.f.fila,
    celdas: colocar(x, i),
    tipo,
    texto: [...new Set(x.llenas)].join(' · ').slice(0, 160),
    motivo: MOTIVO_SALTADA[tipo],
    ...(g ? { grupo: g } : {}),
  }));

  // Columnas sin título y sin ningún dato de persona no se muestran.
  const total = columnas.titulos.length;
  const usadas = Array.from({ length: total }, (_, c) => !!columnas.titulos[c] || filas.some((f) => !!f.celdas[c]));
  const indices = usadas.map((u, c) => (u ? c : -1)).filter((c) => c >= 0);
  const recortar = <T extends { celdas: string[] }>(f: T): T => ({ ...f, celdas: indices.map((c) => f.celdas[c] ?? '') });

  return {
    encabezados: indices.map((c, k) => columnas.titulos[c] || `Columna ${k + 1}`),
    filas: filas.map(recortar),
    saltadas: otras.map(recortar),
    grupos,
    dudosas,
    sinEncabezado,
  };
}

// ───────────────────────────── Ajustes del emparejamiento con los datos a la vista ─────────────────────────────

/** Corrige lo que los títulos solos no dicen: nombres completos sin título, «Nombres» que trae todo, «Puesto» que es un lugar. */
export function ajustarMapa(mapa: (string | null)[], encabezados: string[], filas: { celdas: string[] }[]): (string | null)[] {
  const res = mapa.slice();
  const muestras = (c: number) => filas.slice(0, 40).map((f) => (f.celdas[c] ?? '').trim()).filter(Boolean);
  const parte = (m: string[], f: (x: string) => boolean) => (m.length ? m.filter(f).length / m.length : 0);
  const tres = (x: string) => x.split(/\s+/).length >= 3;
  const hayNombre = () => res.some((m) => m === 'apellidos' || m === 'nombres' || m === 'apellidosNombres' || m === 'nombresApellidos');

  // «Nombres» (o «Apellidos») que en realidad trae el nombre completo, sin la otra columna.
  for (const [solo, otro, junto] of [['nombres', 'apellidos', 'apellidosNombres'], ['apellidos', 'nombres', 'apellidosNombres']] as const) {
    const i = res.indexOf(solo);
    if (i >= 0 && !res.includes(otro) && !res.includes('apellidosNombres') && !res.includes('nombresApellidos') && parte(muestras(i), tres) >= 0.6) res[i] = junto;
  }
  // Sin columna de nombre reconocida: la primera que se vea como nombres de personas.
  if (!hayNombre()) {
    const i = encabezados.findIndex((_, c) => !res[c] && muestras(c).length >= 1 && parte(muestras(c), pareceNombre) >= 0.7);
    if (i >= 0) res[i] = 'apellidosNombres';
  }
  // «Puesto» suele ser el cargo, pero a veces es el lugar donde trabaja.
  const cargo = res.indexOf('cargo');
  if (cargo >= 0 && !res.includes('grupo') && normalizar(encabezados[cargo]).startsWith('puesto')
      && parte(muestras(cargo), (x) => /^(guardia|supervisor|custodio|jefe|agente|conserje|administrativ)/.test(normalizar(x))) < 0.3) res[cargo] = 'grupo';
  return res;
}

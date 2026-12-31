import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { execFile } from 'child_process';
import * as os from 'os';
import { promisify } from 'util';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import {
  vertexLocation,
  vertexUrl,
} from '../../common/utils/vertex-endpoint.util';
import {
  IaLlamadasService,
  medirIa,
} from '../ai/ia-llamadas/ia-llamadas.service';
import type { AnalizarFotosDto, ModeloPrueba } from './dto/prueba-camara.dto';
import type { UsuarioCentral } from './central.types';
import { anotarPrueba } from './central-prueba-historial.util';
import { medirEnergia } from './central-prueba-energia.util';

/**
 * «Probar cámara»: banco de pruebas LOCAL (el controlador lo apaga en producción). Mira hasta 4 fotos de un
 * mismo momento con Gemini o con un modelo en esta computadora (Ollama) y devuelve qué se ve y cuánto costó.
 */

const ejecutar = promisify(execFile);
const OLLAMA = 'http://127.0.0.1:11434';
const MODELO_LOCAL: ModeloPrueba = 'qwen3-vl:2b';
export const TOPE_GEMINI_DIA = 100;

/** Dólares por millón de tokens. El fuerte lleva el precio desde 2027 (hasta el 31-dic-2026 cuesta la mitad). */
const PRECIOS: Record<string, { entrada: number; salida: number }> = {
  'gemini-3.5-flash-lite': { entrada: 0.3, salida: 2.5 },
  'gemini-3.8-flash': { entrada: 1.5, salida: 7.5 },
};

const instruccion = (cuantas: number, pregunta?: string) =>
  `${cuantas === 1 ? 'Recibes una foto.' : `Recibes ${cuantas} fotos de una cámara, en orden, tomadas en pocos segundos.`}
Di en español, en una frase corta, qué está haciendo la persona u ocurriendo en la escena. Usa solo lo visible y no identifiques a nadie.
"nivel": "normal" si es actividad corriente, "revisar" si es dudosa, "alarma" si parece intrusión, forzar algo, agresión o una caída.
${pregunta ? `Responde además en "respuesta" a esta pregunta: ${pregunta}` : 'Deja "respuesta" vacía.'}`;

/** Borrador máximo en «Piensa un poco»: con más, la respuesta tarda y casi no cambia (probado el 2026-12-30). */
const TOPE_BORRADOR = 400;
/** 4 fotos pueden pasar de 4.700 tokens (cada una pesa de 1.050 a 1.250 aunque sea chica), más borrador y respuesta. */
const CONTEXTO_LOCAL = 6144;
/** Se anota en el historial local. Subirla al cambiar instrucciones o ajustes, para poder comparar. */
const VERSION_PRUEBA = 'v7';

/** El modelo pequeño necesita pedidos más explícitos: con los de Gemini contestaba «vacía» ante una pared. */
const instruccionLocal = (cuantas: number, pregunta?: string) =>
  `${cuantas === 1 ? 'Recibes una foto de una cámara de seguridad.' : `Recibes ${cuantas} fotos de una cámara de seguridad, en orden, tomadas en pocos segundos.`}
Responde en español con estos datos:
"accion": una frase corta que describa lo que se ve y lo que ocurre, aunque no haya personas. Usa solo lo visible y no identifiques a nadie.
"nivel": "alarma" si hay fuego o humo, alguien trepando o saltando una reja o un muro, forzando una puerta, una agresión o una persona caída; "revisar" si es dudoso o la imagen está tan oscura que no se distingue; "normal" en cualquier otro caso.${pregunta ? `\n"respuesta": contesta en una frase a esta pregunta: ${pregunta}` : ''}`;

/**
 * El modelo pequeño describe regular pero contesta bien un sí o no: ante la foto de alguien trepando una reja la
 * describía como «normal» y, preguntado, decía «sí» (probado el 2026-12-30). Por eso, después de describir, se le
 * hacen estas preguntas; un «sí» marca alarma. Van una por una a propósito: juntas en una sola consulta vio un
 * choque donde solo había un camión estacionado.
 */
const ALERTAS: [string, string][] = [
  [
    'trepando una reja o un muro',
    '¿Alguien está trepando o saltando una reja o un muro?',
  ],
  ['fuego o humo', '¿Hay fuego o humo?'],
  ['forzando una puerta', '¿Alguien está forzando una puerta?'],
  ['persona caída', '¿Hay una persona caída o tirada en el suelo?'],
  [
    'pelea o agresión',
    '¿Hay personas peleando o una persona agrediendo a otra?',
  ],
  ['choque de vehículo', '¿Hay un vehículo chocando o que chocó?'],
];

interface RespuestaOllama {
  message?: { content?: string; thinking?: string };
  load_duration?: number;
  /** Todo lo que leyó en la llamada, incluido lo que reutilizó de una anterior. */
  prompt_eval_count?: number;
  prompt_eval_cached_count?: number;
  eval_count?: number;
  /** Nanosegundos escribiendo la respuesta. */
  eval_duration?: number;
}

/** Lo que gastó el modelo local en una alarma: todo medido, nada calculado a partir de ejemplos. */
export interface ConsumoLocal {
  /** Veces que se le preguntó al modelo (describir más las preguntas de alarma). */
  llamadas: number;
  /** De los tokens de entrada, los que ya tenía leídos de la llamada anterior. */
  tokensReutilizados: number;
  tokensPorSegundo: number | null;
  /** Solo la tarjeta gráfica; null si no se pudo leer su sensor. */
  vatios: number | null;
  energiaWh: number | null;
}

export interface ResultadoAnalisis {
  modelo: ModeloPrueba;
  accion: string;
  nivel: string;
  respuesta: string;
  /** Solo local: preguntas de alarma contestadas con «sí». */
  alertas?: string[];
  ms: number;
  /** Solo local: cuánto de `ms` se fue en cargar el modelo en memoria. */
  msCarga: number | null;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: number;
  /** Solo local. */
  consumo?: ConsumoLocal;
}

function leer(texto: string): {
  accion: string;
  nivel: string;
  respuesta: string;
} {
  const json = texto.slice(texto.indexOf('{'), texto.lastIndexOf('}') + 1);
  try {
    const j = JSON.parse(json) as {
      accion?: unknown;
      nivel?: unknown;
      respuesta?: unknown;
    };
    let accion = (typeof j.accion === 'string' ? j.accion : '').slice(0, 400);
    let respuesta = (typeof j.respuesta === 'string' ? j.respuesta : '').slice(
      0,
      400,
    );
    // El modelo pequeño a veces escribe el nivel donde va la frase y deja la frase en «respuesta».
    if (/^(normal|revisar|alarma)\.?$/i.test(accion) && respuesta)
      [accion, respuesta] = [respuesta, ''];
    return {
      accion,
      nivel: ['normal', 'revisar', 'alarma'].includes(String(j.nivel))
        ? String(j.nivel)
        : 'revisar',
      respuesta,
    };
  } catch {
    // Un modelo pequeño a veces no devuelve el formato: se muestra lo que dijo en vez de perderlo.
    return {
      accion: texto.trim().slice(0, 400),
      nivel: 'revisar',
      respuesta: '',
    };
  }
}

function tiemposCpu() {
  return os.cpus().reduce(
    (t, c) => {
      const total =
        c.times.user + c.times.nice + c.times.sys + c.times.idle + c.times.irq;
      return { total: t.total + total, libre: t.libre + c.times.idle };
    },
    { total: 0, libre: 0 },
  );
}

@Injectable()
export class CentralPruebaCamaraService {
  private readonly logger = new Logger(CentralPruebaCamaraService.name);
  private gemini = { dia: '', consultas: 0 };

  constructor(
    private readonly googleAuth: GoogleAuthService,
    private readonly ia: IaLlamadasService,
  ) {}

  private consultasHoy(): number {
    const hoy = new Date().toISOString().slice(0, 10);
    if (this.gemini.dia !== hoy) this.gemini = { dia: hoy, consultas: 0 };
    return this.gemini.consultas;
  }

  async estado() {
    let localListo = false;
    try {
      const r = await fetch(`${OLLAMA}/api/tags`, {
        signal: AbortSignal.timeout(2000),
      });
      const d = (await r.json()) as { models?: { name: string }[] };
      localListo = !!d.models?.some((m) => m.name === MODELO_LOCAL);
    } catch {
      localListo = false;
    }
    return {
      geminiListo:
        !!process.env.GOOGLE_VERTEX_PROJECT && this.googleAuth.hasCredentials(),
      localListo,
      consultasGemini: this.consultasHoy(),
      topeGemini: TOPE_GEMINI_DIA,
    };
  }

  /** Uso de TODA la computadora (no solo del modelo): por eso la pantalla guarda una lectura «en reposo». */
  async recursos() {
    const antes = tiemposCpu();
    await new Promise((r) => setTimeout(r, 400));
    const ahora = tiemposCpu();
    const total = ahora.total - antes.total;
    const cpu =
      total > 0
        ? Math.round(100 * (1 - (ahora.libre - antes.libre) / total))
        : 0;

    let gpu: {
      uso: number;
      memoriaMb: number;
      memoriaTotalMb: number;
      temperatura: number;
      vatios: number | null;
    } | null = null;
    try {
      const { stdout } = await ejecutar(
        'nvidia-smi',
        [
          '--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw',
          '--format=csv,noheader,nounits',
        ],
        { timeout: 3000, windowsHide: true },
      );
      const [uso, memoriaMb, memoriaTotalMb, temperatura, vatios] = stdout
        .trim()
        .split('\n')[0]
        .split(',')
        .map((v) => Number(v.trim()));
      gpu = {
        uso,
        memoriaMb,
        memoriaTotalMb,
        temperatura,
        vatios: Number.isFinite(vatios) ? vatios : null,
      };
    } catch {
      gpu = null;
    }

    let modeloCargado: { memoriaMb: number; enGpu: number } | null = null;
    try {
      const r = await fetch(`${OLLAMA}/api/ps`, {
        signal: AbortSignal.timeout(1500),
      });
      const d = (await r.json()) as {
        models?: { name: string; size: number; size_vram: number }[];
      };
      const m = d.models?.find((x) => x.name === MODELO_LOCAL);
      if (m)
        modeloCargado = {
          memoriaMb: Math.round(m.size / 1048576),
          enGpu: Math.round((100 * m.size_vram) / m.size),
        };
    } catch {
      modeloCargado = null;
    }

    return {
      cpu,
      ramUsadaGb: Number(
        ((os.totalmem() - os.freemem()) / 1073741824).toFixed(1),
      ),
      ramTotalGb: Number((os.totalmem() / 1073741824).toFixed(1)),
      gpu,
      modeloCargado,
    };
  }

  async analizar(
    user: UsuarioCentral,
    dto: AnalizarFotosDto,
  ): Promise<ResultadoAnalisis> {
    const inicio = Date.now();
    try {
      const r = await (dto.modelo === MODELO_LOCAL
        ? this.analizarLocal(dto)
        : this.analizarGemini(user, dto));
      this.anotar(dto, r);
      return r;
    } catch (e) {
      this.anotar(dto, {
        nivel: 'error',
        accion: (e as Error).message,
        respuesta: '',
        ms: Date.now() - inicio,
        costoUsd: 0,
      });
      throw e;
    }
  }

  /** El historial es una ayuda: si no se puede escribir, la consulta sigue igual. */
  private anotar(
    dto: AnalizarFotosDto,
    r: Pick<
      ResultadoAnalisis,
      'nivel' | 'accion' | 'respuesta' | 'alertas' | 'ms' | 'costoUsd'
    > &
      Partial<
        Pick<ResultadoAnalisis, 'tokensEntrada' | 'tokensSalida' | 'consumo'>
      >,
  ) {
    const modo =
      dto.modelo === MODELO_LOCAL
        ? dto.pensar
          ? 'Local, piensa un poco'
          : 'Local, rápido'
        : dto.modelo;
    try {
      anotarPrueba({
        fecha: new Date().toISOString(),
        origen: dto.origen ?? '',
        modo,
        version: VERSION_PRUEBA,
        fotos: dto.fotos.length,
        pregunta: dto.pregunta,
        nivel: r.nivel,
        accion: r.alertas?.length
          ? `${r.accion} [alertas: ${r.alertas.join(', ')}]`
          : r.accion,
        respuesta: r.respuesta,
        ms: r.ms,
        costoUsd: r.costoUsd,
        tokensEntrada: r.tokensEntrada,
        tokensSalida: r.tokensSalida,
        energiaWh: r.consumo?.energiaWh ?? undefined,
      });
    } catch (e) {
      this.logger.warn(
        `No se pudo anotar la prueba en el historial: ${(e as Error).message}`,
      );
    }
  }

  private async pedirAOllama(
    cuerpo: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<RespuestaOllama> {
    let r: Response;
    try {
      r = await fetch(`${OLLAMA}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: MODELO_LOCAL,
          stream: false,
          keep_alive: '5m',
          ...cuerpo,
        }),
      });
    } catch (e) {
      this.logger.error(`Ollama no contestó: ${(e as Error).message}`);
      throw new ServiceUnavailableException(
        'El modelo local no contestó. Revisa que Ollama esté abierto.',
      );
    }
    if (!r.ok) {
      this.logger.error(
        `Ollama ${r.status}: ${(await r.text()).slice(0, 500)}`,
      );
      throw new BadGatewayException('El modelo local no pudo mirar las fotos.');
    }
    return (await r.json()) as RespuestaOllama;
  }

  /**
   * Este modelo «piensa» aunque se le pida que no (`think: false`), y podía gastar todo el espacio sin contestar.
   * Por eso se le entrega el borrador ya cerrado: vacío en «Rápido»; en «Piensa un poco», lo que alcanzó a
   * escribir en una primera llamada cortada en TOPE_BORRADOR.
   */
  private async analizarLocal(
    dto: AnalizarFotosDto,
  ): Promise<ResultadoAnalisis> {
    const inicio = Date.now();
    const signal = AbortSignal.timeout(280_000);
    const suma = {
      llamadas: 0,
      entrada: 0,
      reutilizados: 0,
      salida: 0,
      nsSalida: 0,
    };
    const pedir = async (cuerpo: Record<string, unknown>) => {
      const r = await this.pedirAOllama(cuerpo, signal);
      suma.llamadas++;
      suma.entrada += r.prompt_eval_count ?? 0;
      suma.reutilizados += r.prompt_eval_cached_count ?? 0;
      suma.salida += r.eval_count ?? 0;
      suma.nsSalida += r.eval_duration ?? 0;
      return r;
    };
    const pararEnergia = medirEnergia();
    const opciones = (num_predict: number) => ({
      temperature: 0,
      num_ctx: CONTEXTO_LOCAL,
      num_predict,
    });
    const usuario = {
      role: 'user',
      content: instruccionLocal(dto.fotos.length, dto.pregunta),
      images: dto.fotos,
    };

    try {
      const borrador = dto.pensar
        ? await pedir({
            think: true,
            options: opciones(TOPE_BORRADOR),
            messages: [usuario],
          })
        : null;
      const d = await pedir({
        think: false,
        format: {
          type: 'object',
          properties: {
            accion: { type: 'string' },
            nivel: { type: 'string', enum: ['normal', 'revisar', 'alarma'] },
            ...(dto.pregunta ? { respuesta: { type: 'string' } } : {}),
          },
          required: ['accion', 'nivel', ...(dto.pregunta ? ['respuesta'] : [])],
        },
        options: opciones(300),
        messages: [
          usuario,
          {
            role: 'assistant',
            content: `<think>\n${borrador?.message?.thinking ?? ''}\n</think>\n\n`,
          },
        ],
      });
      const texto = d.message?.content ?? '';
      const leido = leer(
        texto || '{"accion":"No alcanzó a contestar.","nivel":"revisar"}',
      );

      const alertas: string[] = [];
      for (const [alerta, pregunta] of ALERTAS) {
        const p = await pedir({
          think: false,
          format: {
            type: 'object',
            properties: { respuesta: { type: 'string', enum: ['si', 'no'] } },
            required: ['respuesta'],
          },
          options: opciones(20),
          messages: [
            { ...usuario, content: `${pregunta} Responde "si" o "no".` },
            { role: 'assistant', content: '<think>\n\n</think>\n\n' },
          ],
        });
        if (/"si"/.test(p.message?.content ?? '')) alertas.push(alerta);
      }

      return {
        modelo: dto.modelo,
        ...leido,
        nivel: alertas.length ? 'alarma' : leido.nivel,
        alertas,
        ms: Date.now() - inicio,
        msCarga: Math.round(((borrador ?? d).load_duration ?? 0) / 1e6),
        tokensEntrada: suma.entrada,
        tokensSalida: suma.salida,
        costoUsd: 0,
        consumo: this.consumo(suma, pararEnergia()),
      };
    } finally {
      pararEnergia();
    }
  }

  private consumo(
    suma: {
      llamadas: number;
      reutilizados: number;
      salida: number;
      nsSalida: number;
    },
    energia: { vatios: number; wh: number } | null,
  ): ConsumoLocal {
    return {
      llamadas: suma.llamadas,
      tokensReutilizados: suma.reutilizados,
      tokensPorSegundo: suma.nsSalida
        ? Math.round(suma.salida / (suma.nsSalida / 1e9))
        : null,
      vatios: energia ? Math.round(energia.vatios) : null,
      energiaWh: energia ? Number(energia.wh.toFixed(3)) : null,
    };
  }

  private async analizarGemini(
    user: UsuarioCentral,
    dto: AnalizarFotosDto,
  ): Promise<ResultadoAnalisis> {
    const proyecto = process.env.GOOGLE_VERTEX_PROJECT;
    if (!proyecto || !this.googleAuth.hasCredentials())
      throw new ServiceUnavailableException(
        'Gemini no está configurado en este servidor.',
      );
    if (this.consultasHoy() >= TOPE_GEMINI_DIA) {
      throw new BadRequestException(
        `Llegaste al tope de ${TOPE_GEMINI_DIA} consultas a Gemini por hoy.`,
      );
    }
    this.gemini.consultas++;

    const meta = {
      agenteClave: 'central-prueba-camara',
      agenteNombre: 'Prueba de cámara',
      area: 'Sistemas',
      accion: 'Mirando fotos de prueba de una cámara',
      companyId: user.companyId,
      userId: user.userId,
      modelo: dto.modelo,
    };
    const inicio = Date.now();
    try {
      return await medirIa(this.ia, meta, async () => {
        const token = await this.googleAuth.getAccessToken();
        const r = await fetch(
          vertexUrl(proyecto, vertexLocation(), dto.modelo),
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            signal: AbortSignal.timeout(60_000),
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    ...dto.fotos.map((data) => ({
                      inlineData: { mimeType: 'image/jpeg', data },
                    })),
                    { text: instruccion(dto.fotos.length, dto.pregunta) },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0,
                maxOutputTokens: 1024,
                thinkingConfig: { thinkingBudget: 0 },
                responseMimeType: 'application/json',
                responseSchema: {
                  type: 'OBJECT',
                  properties: {
                    accion: { type: 'STRING' },
                    nivel: {
                      type: 'STRING',
                      enum: ['normal', 'revisar', 'alarma'],
                    },
                    respuesta: { type: 'STRING' },
                  },
                  required: ['accion', 'nivel', 'respuesta'],
                },
              },
            }),
          },
        );
        if (!r.ok)
          throw new Error(
            `Vertex ${r.status}: ${(await r.text()).slice(0, 500)}`,
          );
        const d = (await r.json()) as {
          candidates?: {
            content?: { parts?: { text?: string; thought?: boolean }[] };
          }[];
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            thoughtsTokenCount?: number;
          };
        };
        const tokensEntrada = d.usageMetadata?.promptTokenCount ?? 0;
        const tokensSalida =
          (d.usageMetadata?.candidatesTokenCount ?? 0) +
          (d.usageMetadata?.thoughtsTokenCount ?? 0);
        const texto = (d.candidates?.[0]?.content?.parts ?? [])
          .filter((p) => !p.thought)
          .map((p) => p.text ?? '')
          .join('');
        const precio = PRECIOS[dto.modelo];
        const valor: ResultadoAnalisis = {
          modelo: dto.modelo,
          ...leer(texto),
          ms: Date.now() - inicio,
          msCarga: null,
          tokensEntrada,
          tokensSalida,
          costoUsd:
            (tokensEntrada * precio.entrada + tokensSalida * precio.salida) /
            1e6,
        };
        return { valor, tokensEntrada, tokensSalida };
      });
    } catch (e) {
      this.logger.error((e as Error).message);
      throw new BadGatewayException(
        'Gemini no pudo mirar las fotos. Vuelve a intentar en un momento.',
      );
    }
  }
}

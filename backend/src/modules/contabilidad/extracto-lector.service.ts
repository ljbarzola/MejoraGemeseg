import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import { modeloVertex, vertexLocation, vertexUrl } from '../../common/utils/vertex-endpoint.util';
import { IaLlamadasService, medirIa, usoDeVertex } from '../ai/ia-llamadas/ia-llamadas.service';
import { MAX_BYTES_EXTRACTO_IA, normalizarLecturaExtracto, promptExtracto, TIPOS_EXTRACTO_IA, type LecturaExtracto } from './extracto-lector.util';

interface RespuestaVertex { candidates?: { content?: { parts?: { text?: string }[] } }[] }

/**
 * Lee un estado de cuenta en PDF o imagen con el mismo servicio de IA del resto de la app (Gemini en Google Vertex AI, igual que
 * el lector de bitácoras y el de RRHH: mismo GoogleAuthService y mismos modelos de `vertex-endpoint.util`). Solo transcribe: no guarda
 * nada; el usuario revisa y corrige la vista previa antes de importar. Nivel 'fuerte' porque son cifras de dinero.
 */
@Injectable()
export class ExtractoLectorService {
  private readonly logger = new Logger(ExtractoLectorService.name);

  constructor(
    private readonly googleAuth: GoogleAuthService,
    // Anota cada lectura en la Oficina de agentes (opcional: el registro nunca frena la lectura).
    @Optional() private readonly ia?: IaLlamadasService,
  ) {}

  estaConfigurado(): boolean {
    return !!process.env.GOOGLE_VERTEX_PROJECT;
  }

  /** Tipo de archivo por su contenido (no por el nombre): devuelve el mime aceptado por la IA o null. */
  tipoDeArchivo(buffer: Buffer): (typeof TIPOS_EXTRACTO_IA)[number] | null {
    if (buffer.length > 4 && buffer.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
    if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (buffer.length > 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
    if (buffer.length > 12 && buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
      const marca = buffer.subarray(8, 12).toString('latin1');
      if (/^(heic|heix|hevc|mif1|msf1)/.test(marca)) return 'image/heic';
    }
    return null;
  }

  async leer(buffer: Buffer | undefined, quien?: { companyId: number; userId: number }): Promise<LecturaExtracto> {
    if (!buffer?.length) throw new BadRequestException('Elige el archivo del banco.');
    if (buffer.length > MAX_BYTES_EXTRACTO_IA) throw new BadRequestException(`El archivo pesa demasiado: el máximo es ${MAX_BYTES_EXTRACTO_IA / 1024 / 1024} MB. Súbelo por partes (por mes).`);
    const mime = this.tipoDeArchivo(buffer);
    if (!mime) throw new BadRequestException('Ese tipo de archivo no se puede leer. Sube un PDF, una imagen (JPG, PNG, WEBP, HEIC), un Excel o un CSV.');
    if (!this.estaConfigurado()) {
      throw new BadRequestException('La lectura con inteligencia artificial no está conectada en este entorno. Sube el estado de cuenta en Excel o CSV, o avisa a Sistemas.');
    }
    const modelo = modeloVertex('fuerte');
    // La llamada completa (conectar, responder y entender la respuesta) queda anotada en la Oficina de agentes.
    const json = await medirIa(
      this.ia,
      {
        agenteClave: 'contabilidad-extractos',
        agenteNombre: 'Lector de extractos bancarios',
        area: 'Contabilidad',
        accion: 'Leyendo extracto bancario',
        companyId: quien?.companyId,
        userId: quien?.userId,
        modelo,
      },
      async () => {
        let respuesta: Response;
        try {
          const token = await this.googleAuth.getAccessToken();
          respuesta = await fetch(vertexUrl(process.env.GOOGLE_VERTEX_PROJECT as string, vertexLocation(), modelo), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: buffer.toString('base64') } }, { text: promptExtracto(new Date().toISOString().slice(0, 10)) }] }],
              generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 32768, thinkingConfig: { thinkingBudget: 0 } },
            }),
          });
        } catch (err) {
          this.logger.error(`No se pudo llamar a Vertex AI: ${(err as Error).message}`);
          throw new BadRequestException('No se pudo conectar con el servicio de lectura. Vuelve a intentarlo en un momento.');
        }
        if (!respuesta.ok) {
          this.logger.error(`Vertex AI ${respuesta.status}: ${(await respuesta.text()).slice(0, 500)}`);
          throw new BadRequestException('El servicio de lectura no respondió bien. Vuelve a intentarlo o sube el estado de cuenta en Excel o CSV.');
        }
        const datos = (await respuesta.json()) as RespuestaVertex;
        const crudo = (datos?.candidates?.[0]?.content?.parts ?? []).map((p) => p?.text ?? '').join('').trim();
        let leido: unknown;
        try {
          leido = JSON.parse(crudo.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
        } catch {
          this.logger.warn(`Respuesta del lector de extractos no es JSON: ${crudo.slice(0, 200)}`);
          throw new BadRequestException('No se pudo entender el archivo. Prueba con otro PDF o foto más nítida, o súbelo en Excel o CSV.');
        }
        return { valor: leido, ...usoDeVertex(datos) };
      },
    );
    const lectura = normalizarLecturaExtracto(json);
    if (!lectura.movimientos.length) {
      throw new BadRequestException('No se encontraron movimientos en ese archivo. Revisa que sea el estado de cuenta (con fechas y montos) y que se vea nítido.');
    }
    return lectura;
  }
}

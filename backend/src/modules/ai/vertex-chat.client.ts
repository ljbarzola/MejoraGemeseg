import { Injectable, Logger, Optional } from '@nestjs/common';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import {
  modeloVertex,
  NivelModelo,
  vertexLocation,
  vertexUrl,
} from '../../common/utils/vertex-endpoint.util';
import { IaLlamadasService, MetaLlamada, medirIa } from './ia-llamadas/ia-llamadas.service';

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

// Motor conversacional de Agente Gemeseg. Reemplaza a GitHub Models
// (gpt-4o-mini) — este proyecto ya paga por Google Vertex AI para RRHH
// (reclutamiento-ia.service.ts), así que el chat se mueve al mismo proveedor
// en vez de mantener dos integraciones de IA distintas.
//
// El modelo sale de dos niveles (ver common/utils/vertex-endpoint.util.ts):
// el Agente de Ventas pide 'fuerte' y el Agente Gemeseg 'ligero'. Si el nivel
// no está configurado cae a GOOGLE_VERTEX_CHAT_MODEL, la variable de antes.
@Injectable()
export class VertexChatClient {
  private readonly logger = new Logger(VertexChatClient.name);

  // IaLlamadasService es opcional: las pruebas arman la clase a mano y el registro nunca debe frenar la llamada.
  constructor(
    private readonly googleAuth: GoogleAuthService,
    @Optional() private readonly ia?: IaLlamadasService,
  ) {}

  private get project(): string {
    return process.env.GOOGLE_VERTEX_PROJECT || '';
  }

  private get location(): string {
    return vertexLocation();
  }

  estaConfigurado(): boolean {
    return !!this.project;
  }

  // Modelo que atiende un nivel; lo usa también el registro de uso (AiLog).
  modeloPara(nivel: NivelModelo): string {
    return modeloVertex(nivel, 'chat');
  }

  /**
   * `registro`: si viene, la llamada queda anotada en la Oficina de agentes (quién, qué hacía, tokens,
   * si salió bien). Sin él la llamada funciona igual y no se anota.
   */
  async sendChat(
    systemPrompt: string,
    history: ChatTurn[],
    newMessage: string,
    opciones?: {
      maxOutputTokens?: number;
      nivel?: NivelModelo;
      busquedaWeb?: boolean;
      registro?: MetaLlamada;
    },
  ): Promise<{ reply: string; tokensUsed: number; tokensEntrada: number; tokensSalida: number }> {
    const registro = opciones?.registro;
    if (!registro) return this.ejecutarChat(systemPrompt, history, newMessage, opciones);
    const meta: MetaLlamada = {
      ...registro,
      modelo: registro.modelo ?? this.modeloPara(opciones?.nivel ?? 'ligero'),
    };
    return medirIa(this.ia, meta, async () => {
      const r = await this.ejecutarChat(systemPrompt, history, newMessage, opciones);
      return { valor: r, tokensEntrada: r.tokensEntrada, tokensSalida: r.tokensSalida };
    });
  }

  private async ejecutarChat(
    systemPrompt: string,
    history: ChatTurn[],
    newMessage: string,
    opciones?: { maxOutputTokens?: number; nivel?: NivelModelo; busquedaWeb?: boolean },
  ): Promise<{ reply: string; tokensUsed: number; tokensEntrada: number; tokensSalida: number }> {
    const token = await this.googleAuth.getAccessToken();
    const url = vertexUrl(
      this.project,
      this.location,
      this.modeloPara(opciones?.nivel ?? 'ligero'),
    );

    const contents = [
      ...history.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      })),
      { role: 'user', parts: [{ text: newMessage }] },
    ];

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemPrompt }] },
        // Búsqueda de Google dentro de Gemini (solo si quien llama la pide): la respuesta se apoya en páginas reales.
        ...(opciones?.busquedaWeb ? { tools: [{ googleSearch: {} }] } : {}),
        generationConfig: {
          temperature: 0.5,
          // 1024 se quedaba corto de forma consistente (~1 de cada 3
          // llamadas llegaba con la respuesta cortada a mitad de la etiqueta
          // [INTENCION: ...], que entonces nunca se reconocía). El costo
          // extra de subir el tope es mínimo frente a romper la detección de
          // intención.
          maxOutputTokens: opciones?.maxOutputTokens ?? 2048,
          // Chat de preguntas y respuestas, no razonamiento encadenado — igual
          // que en reclutamiento-ia.service.ts, desactivarlo evita que el
          // "thinking" se coma el cupo de salida de forma impredecible.
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      this.logger.error(`Vertex AI ${response.status}: ${errorBody}`);
      throw new Error(`El servicio de IA respondió ${response.status}`);
    }

    const data: any = await response.json();
    // Con búsqueda web la respuesta puede venir en varias partes: se unen todas.
    const partes: { text?: string }[] = data?.candidates?.[0]?.content?.parts ?? [];
    const text: string | undefined = opciones?.busquedaWeb
      ? partes.map((p) => p.text ?? '').join('').trim()
      : partes[0]?.text?.trim();
    const tokensUsed: number = data?.usageMetadata?.totalTokenCount || 0;
    const tokensEntrada: number = data?.usageMetadata?.promptTokenCount || 0;
    const tokensSalida: number = data?.usageMetadata?.candidatesTokenCount || 0;

    return { reply: text || 'No pude generar una respuesta.', tokensUsed, tokensEntrada, tokensSalida };
  }
}

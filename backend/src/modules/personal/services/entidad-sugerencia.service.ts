import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { VertexChatClient } from '../../ai/vertex-chat.client';
import { emparejarEntidad, GENERICAS_ENTIDAD, mismaPalabra, palabrasEntidad } from '../padron/padron-importar.util';
import { EntidadCatalogoService } from './entidad-catalogo.service';

export interface SugerenciaEnlace {
  id: number;
  nombre: string;
  motivo: string;
  /** false = esa entidad ya tiene requisitos o guardias en RRHH: no se puede enlazar. */
  libre: boolean;
}

type Opcion = { id: number; nombre: string; libre: boolean };
/** Además de «hospital», «ministerio»…: palabras que se repiten en tantos nombres que solas no identifican a ninguno. */
const COMUNES = new Set(['casa', 'consejo', 'nacional', 'provincial', 'delegacion', 'direccion', 'zonal', 'publica', 'publico', 'servicio']);

/**
 * «¿A cuál se parece?» para enlazar una entidad vieja de RRHH (2026-12-28). Primero compara los nombres (la misma regla del
 * importador de guardias); solo si no hay coincidencia clara pregunta a la IA, a la que van únicamente nombres de entidades.
 * Solo sugiere: enlazar lo decide siempre la persona.
 */
@Injectable()
export class EntidadSugerenciaService {
  private readonly logger = new Logger(EntidadSugerenciaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: EntidadCatalogoService,
    private readonly vertex: VertexChatClient,
  ) {}

  async sugerir(id: number, companyId: number, userId: number): Promise<{ sugerencias: SugerenciaEnlace[]; noParece: string | null }> {
    const entidad = (await this.prisma.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "Entidad" WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
    if (!entidad) throw new NotFoundException('Entidad no encontrada');
    const opciones: Opcion[] = await this.catalogo.opcionesParaEnlazar(companyId);
    if (!opciones.length) return { sugerencias: [], noParece: null };

    const parecidas = this.porPalabras(entidad.nombre, opciones);
    const clara = emparejarEntidad(entidad.nombre, opciones.map((o) => o.nombre));
    const opcionClara = clara ? opciones.find((o) => o.nombre === clara) : undefined;
    if (opcionClara) {
      return {
        sugerencias: [this.como(opcionClara, 'El nombre coincide'), ...parecidas.filter((p) => p.id !== opcionClara.id)].slice(0, 3),
        noParece: null,
      };
    }
    const conIa = await this.preguntarIa(entidad.nombre, opciones, companyId, userId);
    if (conIa && (conIa.sugerencias.length || conIa.noParece)) return conIa;
    return { sugerencias: parecidas, noParece: null };
  }

  private como(o: Opcion, motivo: string): SugerenciaEnlace {
    return { id: o.id, nombre: o.nombre, libre: o.libre, motivo };
  }

  /** Hasta 3 entidades que comparten al menos una palabra que de verdad distinga («hospital» sola no cuenta). */
  private porPalabras(nombre: string, opciones: Opcion[]): SugerenciaEnlace[] {
    const t = palabrasEntidad(nombre);
    return opciones
      .map((o) => {
        const c = palabrasEntidad(o.nombre);
        const comunes = t.filter((a) => c.some((b) => mismaPalabra(a, b)));
        const distintivas = comunes.filter((p) => p.length >= 3 && !GENERICAS_ENTIDAD.has(p) && !COMUNES.has(p));
        return { o, nota: distintivas.length ? comunes.length / Math.max(t.length, c.length) : 0 };
      })
      .filter((x) => x.nota >= 0.3)
      .sort((a, b) => b.nota - a.nota)
      .slice(0, 3)
      .map((x) => this.como(x.o, 'Comparte palabras del nombre'));
  }

  private async preguntarIa(nombre: string, opciones: Opcion[], companyId: number, userId: number) {
    if (!this.vertex.estaConfigurado()) return null;
    const sistema =
      'Te doy el nombre de una carpeta o registro y la lista de entidades (clientes) de una empresa de seguridad de Ecuador. ' +
      'Di cuáles de la lista (máximo 3, la más probable primero) son la misma entidad, considerando siglas, abreviaturas, erratas y el prefijo «Provincia - ». ' +
      'Si ninguna se parece, devuelve la lista vacía. Si el nombre no parece una entidad (un cargo, un grupo de personas, una carpeta interna), pon esEntidad en false. ' +
      'Responde SOLO JSON: {"esEntidad": true, "sugerencias": [{"id": 1, "motivo": "máximo 8 palabras, en español"}]}';
    const mensaje = `Nombre: ${nombre.slice(0, 200)}\nEntidades (id | nombre):\n${opciones.slice(0, 600).map((o) => `${o.id} | ${o.nombre}`).join('\n')}`;
    try {
      const r = await this.vertex.sendChat(sistema, [], mensaje, {
        nivel: 'ligero',
        maxOutputTokens: 500,
        registro: {
          agenteClave: 'rrhh-enlazar-entidades',
          agenteNombre: 'Sugerencias para enlazar entidades',
          area: 'RRHH',
          accion: 'Buscando a qué entidad se parece un nombre',
          companyId,
          userId,
        },
      });
      const json = JSON.parse(r.reply.slice(r.reply.indexOf('{'), r.reply.lastIndexOf('}') + 1)) as {
        esEntidad?: boolean;
        sugerencias?: { id?: number; motivo?: string }[];
      };
      if (json.esEntidad === false) return { sugerencias: [], noParece: 'No parece una entidad' };
      const sugerencias = (json.sugerencias ?? [])
        .map((s) => {
          const o = opciones.find((x) => x.id === Number(s.id));
          return o ? this.como(o, String(s.motivo ?? '').slice(0, 90) || 'Nombre parecido') : null;
        })
        .filter((s): s is SugerenciaEnlace => !!s)
        .slice(0, 3);
      return { sugerencias, noParece: null };
    } catch (err) {
      this.logger.warn(`No se pudo pedir la sugerencia de enlace a la IA: ${(err as Error).message}`);
      return null;
    }
  }
}

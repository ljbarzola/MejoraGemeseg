import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { validarCorreoContacto } from '../utils/identidad-persona.util';
import { guardarContacto, leerContactoListado } from '../utils/contacto-persona.util';

// Correo de contacto del guardia, desacoplado de AsignacionGuardia (que pasó
// a ser un historial 100% auto-generado por el sync de Drive — ver
// drive.service.ts:syncEntidadesFolder). Único destino de los recordatorios
// manuales de AlertaVencimientoService.
@Injectable()
export class GuardiaContactoService {
  constructor(private readonly prisma: PrismaService) {}

  // El correo es el del listado compartido; lo guardado aquí antes solo sirve de respaldo.
  async get(companyId: number, cedula: string) {
    const [listado, contacto] = await Promise.all([
      leerContactoListado(this.prisma, companyId, cedula),
      this.prisma.guardiaContacto.findUnique({
        where: { companyId_cedula: { companyId, cedula } },
      }),
    ]);
    const email = listado.correo || contacto?.email;
    return email ? { cedula, companyId, email } : null;
  }

  async upsert(companyId: number, cedula: string, email: string) {
    const correo = validarCorreoContacto(String(email ?? ''));
    if (!correo) throw new BadRequestException('El correo es obligatorio.');
    // Guardar el mismo correo que ya se ve no toca nada.
    if ((await this.get(companyId, cedula))?.email !== correo) {
      await guardarContacto(this.prisma, companyId, cedula, { correo });
    }
    return { cedula, companyId, email: correo };
  }
}

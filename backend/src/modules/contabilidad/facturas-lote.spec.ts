import { BadRequestException } from '@nestjs/common';
import { FacturacionFase2Service } from './facturacion-fase2.service';

// Emisión en lote: un error de una factura no corta a las demás y el total solo cuenta las emitidas (cifras EJEMPLO).
describe('FacturacionFase2Service.emitirLote', () => {
  function servicio() {
    const prisma = { $queryRaw: jest.fn().mockResolvedValue([{ id: 2 }, { id: 1 }, { id: 3 }]) };
    const facturas = {
      detalle: jest.fn(async (_c: number, id: number) => ({ clienteNombre: `EJEMPLO ${id}`, total: id * 100 })),
      emitir: jest.fn(async (_c: number, _u: number, id: number) => {
        if (id === 2) throw new BadRequestException('La factura no tiene líneas.');
        if (id === 3) throw new Error('boom interno de la base');
        return { numero: `001-900-00000000${id}`, total: id * 100 };
      }),
    };
    const s = new FacturacionFase2Service(prisma as never, facturas as never, {} as never, {} as never, {} as never, {} as never);
    return { s, facturas };
  }

  it('sigue con las demás, resume y no muestra el error técnico', async () => {
    const { s, facturas } = servicio();
    const r = await s.emitirLote(1, 7, [1, 2, 3]);
    expect(facturas.emitir).toHaveBeenCalledTimes(3);
    expect(r.emitidas).toBe(1);
    expect(r.conError).toBe(2);
    expect(r.totalEmitido).toBe(100);
    const ok = r.resultados.find((x) => x.facturaId === 1);
    expect(ok?.estado).toBe('EMITIDA');
    expect(r.resultados.find((x) => x.facturaId === 2)?.mensaje).toBe('La factura no tiene líneas.');
    expect(r.resultados.find((x) => x.facturaId === 3)?.mensaje).toBe('No se pudo emitir. Inténtalo de nuevo.');
  });

  it('rechaza una lista vacía', async () => {
    const { s } = servicio();
    await expect(s.emitirLote(1, 7, [])).rejects.toBeInstanceOf(BadRequestException);
  });
});

import { esRechazoDeDestinatario } from './facturacion-fase2.service';

describe('clasificación de fallas de correo', () => {
  it('distingue una dirección rechazada de una falla del servicio', () => {
    expect(esRechazoDeDestinatario('550 5.1.1 The email account that you tried to reach does not exist (recipient)')).toBe(true);
    expect(esRechazoDeDestinatario('Invalid to header')).toBe(true);
    expect(esRechazoDeDestinatario('No hay credenciales de correo configuradas')).toBe(false);
    expect(esRechazoDeDestinatario('connect ECONNREFUSED 127.0.0.1:587')).toBe(false);
  });
});

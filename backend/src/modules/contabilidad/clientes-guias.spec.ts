import { NotFoundException } from '@nestjs/common';
import { problemasParaFacturar } from './facturacion.service';
import { GuiasContabilidadController } from './guias.controller';

// El módulo de Custodias arrastra el de autenticación (pide la clave de sesión): aquí solo se prueba el controlador.
jest.mock('../custodias/custodias.module', () => ({ CustodiasModule: class {} }));

const base = { ruc: '1790012345001', tipoIdentificacion: 'RUC', email: null, emailFacturacion: 'pagos@ejemplo.test' };

describe('Clientes de Contabilidad: qué falta para facturar', () => {
  it('con RUC válido y algún correo no falta nada', () => {
    expect(problemasParaFacturar(base)).toEqual([]);
    expect(problemasParaFacturar({ ...base, emailFacturacion: null, email: 'a@ejemplo.test' })).toEqual([]);
  });

  it('avisa lo que falta o está mal', () => {
    expect(problemasParaFacturar({ ...base, ruc: null, emailFacturacion: '' })).toEqual(['Falta RUC o cédula', 'Falta correo']);
    expect(problemasParaFacturar({ ...base, ruc: '123' })).toEqual(['RUC o cédula no válido']);
  });
});

describe('Guía desde Contabilidad', () => {
  const res = () => ({ setHeader: jest.fn(), end: jest.fn() });

  it('pide el PDF con la empresa de la sesión y lo entrega', async () => {
    const envio = { pdfDeViaje: jest.fn().mockResolvedValue({ viaje: { numeroGuia: 'GEM 1' }, buffer: Buffer.from('pdf') }) };
    const r = res();
    await new GuiasContabilidadController(envio as any).pdf({ user: { companyId: 7 } }, 5, r as any);
    expect(envio.pdfDeViaje).toHaveBeenCalledWith(5, 7);
    expect(r.setHeader).toHaveBeenCalledWith('Content-Disposition', 'inline; filename="Guia-GEM_1.pdf"');
    expect(r.end).toHaveBeenCalled();
  });

  it('el viaje de otra empresa no existe, y sin empresa no se entrega nada', async () => {
    const envio = { pdfDeViaje: jest.fn().mockRejectedValue(new NotFoundException('Custodia no encontrada.')) };
    const c = new GuiasContabilidadController(envio as any);
    await expect(c.pdf({ user: { companyId: 7 } }, 5, res() as any)).rejects.toThrow('No se encontró ese viaje.');
    await expect(c.pdf({ user: {} }, 5, res() as any)).rejects.toThrow('Entra con un usuario de una empresa');
    expect(envio.pdfDeViaje).toHaveBeenCalledTimes(1);
  });
});

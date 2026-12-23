import { BadRequestException } from '@nestjs/common';
import { FacturacionService } from './facturacion.service';

// Un borrador manual no se guarda con RUC corto, correo sin forma, sin líneas ni total $0 (revisión UX de Contabilidad).
describe('FacturacionService.exigirBorradorValido', () => {
  const servicio = Object.create(FacturacionService.prototype) as FacturacionService;
  const bueno = {
    clienteNombre: 'EJEMPLO Cliente', clienteTipoId: 'CEDULA', clienteIdentificacion: '1710034065', clienteEmail: 'ux@ejemplo.com',
    lineas: [{ descripcion: 'Servicio', cantidad: 1, precioUnitario: 10, ivaPct: 15, codigo: null }],
  };
  const probar = (cambios: Record<string, unknown>, total = 11.5) =>
    () => servicio.exigirBorradorValido({ ...bueno, ...cambios } as never, total);

  it('acepta un borrador completo', () => { expect(probar({})).not.toThrow(); });
  it('acepta consumidor final sin identificación', () => {
    expect(probar({ clienteTipoId: 'CONSUMIDOR_FINAL', clienteIdentificacion: '' })).not.toThrow();
  });
  it('acepta el correo vacío (es opcional)', () => { expect(probar({ clienteEmail: '' })).not.toThrow(); });
  it('rechaza un RUC corto', () => {
    expect(probar({ clienteTipoId: 'RUC', clienteIdentificacion: '123' })).toThrow(BadRequestException);
  });
  it('rechaza un correo sin forma de correo', () => {
    expect(probar({ clienteEmail: 'correo-malo' })).toThrow(/correo/i);
  });
  it('rechaza una factura sin nombre', () => { expect(probar({ clienteNombre: '' })).toThrow(/nombre/i); });
  it('rechaza una factura sin líneas', () => { expect(probar({ lineas: [] })).toThrow(/línea/i); });
  it('rechaza un total de $0', () => { expect(probar({}, 0)).toThrow(/mayor a \$0/); });
});

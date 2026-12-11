import { EntidadCatalogoService } from './entidad-catalogo.service';

describe('EntidadCatalogoService.clave', () => {
  it('ignora tildes, mayúsculas y el «Provincia - » del inicio para enlazar por nombre', () => {
    expect(EntidadCatalogoService.clave('Manabí - Hospital del Día')).toBe(EntidadCatalogoService.clave('HOSPITAL DEL DIA'));
    expect(EntidadCatalogoService.clave('GUAYAS- KIA')).toBe(EntidadCatalogoService.clave('Kia'));
  });

  it('no confunde dos entidades distintas', () => {
    expect(EntidadCatalogoService.clave('Hospital Quito')).not.toBe(EntidadCatalogoService.clave('Hospital Cuenca'));
  });

  it('un guion que no sigue a una provincia es parte del nombre', () => {
    expect(EntidadCatalogoService.clave('Banco Pichincha - Matriz')).toBe(EntidadCatalogoService.clave('banco pichincha matriz'));
  });
});

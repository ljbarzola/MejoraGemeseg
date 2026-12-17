import { describe, expect, it } from 'vitest';
import { camposDeContenedor, camposDeHacienda, camposFaltantes, gruposDeCarga, gruposDeDatos, gruposDeHacienda, gruposDelCustodio } from './guiaCampo';
import type { CampoGuia, GuiaCustodia } from '../types/custodiaGuia';

const campo = (over: Partial<CampoGuia>): CampoGuia => ({
  id: 1, tipoServicio: 'HACIENDA', bloque: 'HACIENDA', nombre: 'Tipo', tipo: 'LISTA', opciones: ['Baba', 'Seco'],
  obligatorio: false, llenaQuien: 'CUSTODIO', orden: 1, enPdf: true, esSello: false, activo: true, ...over,
});
const guia: GuiaCustodia = { haciendas: [{ nombre: 'La Esperanza', guia: '', sacos: 10, campos: {} }] };

describe('campos de la hacienda (2026-12-17)', () => {
  it('un campo de bloque Hacienda va en el grupo de la hacienda, no en «Completar datos»', () => {
    const grupos = gruposDelCustodio('HACIENDA', [campo({})], guia);
    expect(gruposDeHacienda(grupos).map((g) => g.bloque)).toEqual(['HACIENDA']);
    expect(gruposDeDatos(grupos).some((g) => g.campos.some((c) => c.nombre === 'Tipo'))).toBe(false);
  });

  it('camposDeHacienda sirve aunque la hacienda todavía no exista (al agregarla)', () => {
    const r = camposDeHacienda('HACIENDA', [campo({})], { haciendas: [] }, 0);
    expect(r.campos).toHaveLength(1);
    expect(r.valores).toEqual({});
  });

  it('no trae los de la oficina, los inactivos ni los de otro servicio', () => {
    const r = camposDeHacienda('HACIENDA', [campo({ id: 1, llenaQuien: 'OFICINA' }), campo({ id: 2, activo: false }), campo({ id: 3, tipoServicio: 'PUERTO' })], guia, 0);
    expect(r.campos).toEqual([]);
  });

  it('el obligatorio de la hacienda que falta se nombra con su hacienda', () => {
    const grupos = gruposDelCustodio('HACIENDA', [campo({ obligatorio: true })], guia);
    expect(camposFaltantes(gruposDeHacienda(grupos))).toEqual(['Tipo (hacienda 1)']);
    expect(camposFaltantes(gruposDeDatos(grupos))).toEqual([]);
  });

  it('lo mismo con los campos de bloque Contenedor: van dentro del contenedor y sus obligatorios bloquean', () => {
    const c = campo({ id: 5, tipoServicio: 'PUERTO', bloque: 'CONTENEDOR', nombre: 'Estado del contenedor', tipo: 'TEXTO', opciones: [], obligatorio: true });
    const g: GuiaCustodia = { contenedores: [{ numero: 'MSCU1234565', choferNombre: '', choferCedula: '', placaCabezal: '', guia: '', lote: '', cabina: null, campos: {} }] } as unknown as GuiaCustodia;
    const grupos = gruposDelCustodio('PUERTO', [c], g);
    expect(gruposDeDatos(grupos).some((x) => x.bloque === 'CONTENEDOR')).toBe(false);
    expect(camposFaltantes(gruposDeCarga(grupos))).toEqual(['Estado del contenedor (contenedor 1)']);
    expect(camposDeContenedor('PUERTO', [c], g, 0).campos).toHaveLength(1);
  });
});

import { BadRequestException } from '@nestjs/common';

/**
 * Parámetros de la URL (`?supplierId=...`, `?from=...`): si llegan mal escritos se responde 400 con un
 * mensaje claro en vez de dejar que la consulta falle y salga un «Error interno».
 */
export function idDeQuery(
  valor: string | undefined,
  nombre: string,
): number | undefined {
  if (valor === undefined || valor === '') return undefined;
  const n = Number(valor);
  if (!/^\d+$/.test(String(valor)) || !Number.isSafeInteger(n) || n <= 0) {
    throw new BadRequestException(`El filtro «${nombre}» no es válido`);
  }
  return n;
}

export function fechaDeQuery(
  valor: string | undefined,
  nombre: string,
): Date | undefined {
  if (valor === undefined || valor === '') return undefined;
  const fecha = new Date(valor);
  if (Number.isNaN(fecha.getTime())) {
    throw new BadRequestException(
      `La fecha «${nombre}» no es válida (usa AAAA-MM-DD)`,
    );
  }
  return fecha;
}

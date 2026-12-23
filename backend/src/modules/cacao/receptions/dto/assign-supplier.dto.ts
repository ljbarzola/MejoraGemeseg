import { IsBoolean, IsInt, IsOptional } from 'class-validator';

/** Proveedor real que se le asigna a un ticket que entró «Sin proveedor». */
export class AssignSupplierDto {
  @IsInt({ message: 'Selecciona el proveedor' })
  supplierId: number;

  /** Con el proveedor elegido la guía se repite y la persona confirmó que es otra pesada de la misma guía. */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación de la guía repetida no es válida' })
  confirmDuplicateGuide?: boolean;
}

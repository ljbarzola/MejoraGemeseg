import { IsInt } from 'class-validator';

/** Proveedor real que se le asigna a un ticket que entró «Sin proveedor». */
export class AssignSupplierDto {
  @IsInt({ message: 'Selecciona el proveedor' })
  supplierId: number;
}

/**
 * Lo que se debe y no es de ningún proveedor (sueldos de la estructura, impuestos, otros gastos sin proveedor).
 * En «Cobros y pagos» la cuenta de proveedores no los puede mostrar (no tienen proveedor): van en su propio bloque,
 * siempre a la vista, para que una deuda no deje de verse.
 */
export interface SinProveedor {
  proveedor: string | null;
  descripcion: string;
}
export type GrupoSinProveedor = 'Sueldos' | 'Otros pagos sin proveedor';

export const esSinProveedor = (g: SinProveedor) => g.proveedor === null || g.proveedor.trim() === '';
/** «Sueldo · Administración · …», «Saldos de sueldo de octubre…», «Remuneraciones…» */
export const grupoSinProveedor = (g: SinProveedor): GrupoSinProveedor => (/sueldo|remuneraci/i.test(g.descripcion) ? 'Sueldos' : 'Otros pagos sin proveedor');
export const sinProveedor = <T extends SinProveedor>(gastos: readonly T[]): T[] => gastos.filter(esSinProveedor);

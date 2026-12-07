/** Áreas predefinidas para tickets (portal + mesa de servicio). */
export const SERVICE_DEPARTMENTS = [
  'Caja',
  'Contabilidad',
  'Administración',
  'Gerencia',
  'Facturación',
  'Soporte / TI',
  'Operaciones',
  'Almacén',
  'Ventas',
  'Otro',
] as const;

export type ServiceDepartment = (typeof SERVICE_DEPARTMENTS)[number];

import { z } from 'zod';

export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const coordinates = z.object({
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
});

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type Coordinates = z.infer<typeof coordinates>;
export type Pagination = z.infer<typeof pagination>;

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}
export interface ApiSuccess<T> {
  success: true;
  data: T;
  requestId: string;
}
export interface ApiFailure {
  success: false;
  error: { code: string; message: string; details?: unknown };
  requestId: string;
}
export type ApiResponse<T> = ApiSuccess<T> | ApiFailure;

/**
 * Partial schema for PATCH bodies. Plain `.partial()` still applies `.default()` to absent keys,
 * which would silently overwrite stored values.
 */
export function patchOf<Shape extends z.ZodRawShape>(schema: z.ZodObject<Shape>) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape as unknown as Record<string, z.ZodType>).map(([key, field]) => [
      key,
      (field instanceof z.ZodDefault ? (field.unwrap() as z.ZodType) : field).optional(),
    ]),
  );
  return z.object(shape) as unknown as z.ZodType<Partial<z.infer<z.ZodObject<Shape>>>>;
}

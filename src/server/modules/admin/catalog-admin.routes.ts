import type { Model } from 'mongoose';
import type { z } from 'zod';
import { patchOf } from '@/contracts/common';
import { makeInput, modelInput, variantInput, variantPatch } from '@/contracts/vehicles';
import { notFound } from '@/server/core/errors';
import { route, type AnyRoute } from '@/server/core/http';
import { audit } from '@/server/core/telemetry';
import { catalogService, Makes, VehicleModels, Variants } from '@/server/modules/catalog/catalog.service';

interface Resource {
  path: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: Model<any>;
  create: z.ZodType;
  patch: z.ZodType;
  beforeRemove?: (id: string) => Promise<void>;
}

const RESOURCES: Resource[] = [
  { path: 'makes', model: Makes, create: makeInput, patch: patchOf(makeInput), beforeRemove: (id) => catalogService.assertRemovable('make', id) },
  { path: 'models', model: VehicleModels, create: modelInput, patch: patchOf(modelInput), beforeRemove: (id) => catalogService.assertRemovable('model', id) },
  { path: 'variants', model: Variants, create: variantInput, patch: variantPatch },
];

function resourceRoutes({ path, model, create, patch, beforeRemove }: Resource): AnyRoute[] {
  const base = `/admin/catalog/${path}`;
  const changed = async (actorId: string, action: string, id: string) => {
    await catalogService.reindex();
    await audit(actorId, `catalog.${path}.${action}`, id);
  };
  return [
    route({ method: 'GET', path: base, access: 'admin', handler: () => model.find().sort({ createdAt: -1 }).limit(1000) }),
    route({
      method: 'POST', path: base, access: 'admin', body: create, status: 201,
      handler: async ({ principal, body }) => {
        const doc = await model.create(body as object);
        await changed(principal.userId, 'create', String(doc._id));
        return doc;
      },
    }),
    route({
      method: 'PATCH', path: `${base}/:id`, access: 'admin', body: patch,
      handler: async ({ principal, params, body }) => {
        const doc = await model.findByIdAndUpdate(params.id, body as object, { returnDocument: 'after', runValidators: true });
        if (!doc) throw notFound('Entry');
        await changed(principal.userId, 'update', params.id!);
        return doc;
      },
    }),
    route({
      method: 'DELETE', path: `${base}/:id`, access: 'admin',
      handler: async ({ principal, params }) => {
        await beforeRemove?.(params.id!);
        await model.deleteOne({ _id: params.id });
        await changed(principal.userId, 'delete', params.id!);
      },
    }),
  ];
}

export const catalogAdminRoutes: AnyRoute[] = RESOURCES.flatMap(resourceRoutes);

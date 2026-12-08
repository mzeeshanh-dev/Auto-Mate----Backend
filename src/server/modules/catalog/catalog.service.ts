import type { Types } from 'mongoose';
import { FUEL_TYPES, VEHICLE_TYPES, type VehicleType } from '@/contracts/enums';
import type { CatalogVariant } from '@/contracts/vehicles';
import { conflict, notFound } from '@/server/core/errors';
import { defineModel, mixed, ref } from '@/server/core/model';

interface MakeDoc { _id: Types.ObjectId; name: string; types: VehicleType[]; logoUrl?: string; published: boolean }
interface ModelDoc { _id: Types.ObjectId; makeId: Types.ObjectId; name: string; type: VehicleType; published: boolean }
export interface VariantDoc {
  _id: Types.ObjectId; modelId: Types.ObjectId; name: string; yearFrom: number; yearTo: number | null; fuelType: string;
  engine: string; transmission: string; specifications: Record<string, string>; imageUrl: string | null; gallery: string[];
  model3dUrl: string | null; published: boolean; searchText: string;
}

export const Makes = defineModel<MakeDoc>('VehicleMake', {
  name: { type: String, required: true, unique: true },
  types: [{ type: String, enum: VEHICLE_TYPES }],
  logoUrl: String,
  published: { type: Boolean, default: false },
});
export const VehicleModels = defineModel<ModelDoc>(
  'VehicleModel',
  { makeId: ref('VehicleMake'), name: { type: String, required: true }, type: { type: String, enum: VEHICLE_TYPES }, published: { type: Boolean, default: false } },
  [[{ makeId: 1, name: 1 }, { unique: true }]],
);
export const Variants = defineModel<VariantDoc>(
  'VehicleVariant',
  {
    modelId: ref('VehicleModel'), name: { type: String, required: true }, yearFrom: Number, yearTo: Number,
    fuelType: { type: String, enum: FUEL_TYPES }, engine: String, transmission: String, specifications: mixed,
    imageUrl: String, gallery: [String], model3dUrl: String, published: { type: Boolean, default: false }, searchText: String,
  },
  [[{ modelId: 1, name: 1, yearFrom: 1 }, { unique: true }]],
);

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface CatalogQuery { search?: string; type?: VehicleType; makeId?: string; modelId?: string; limit?: number }

export class CatalogService {
  /** Published entries only; a variant is visible when its model and make are published too. */
  async search(query: CatalogQuery = {}): Promise<CatalogVariant[]> {
    const makes = await Makes.find({ published: true, ...(query.makeId && { _id: query.makeId }) }).lean<MakeDoc[]>();
    const models = await VehicleModels.find({
      published: true,
      makeId: { $in: makes.map((m) => m._id) },
      ...(query.type && { type: query.type }),
      ...(query.modelId && { _id: query.modelId }),
    }).lean<ModelDoc[]>();
    const terms = (query.search ?? '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    const variants = await Variants.find({
      published: true,
      modelId: { $in: models.map((m) => m._id) },
      ...(terms.length && { $and: terms.map((t) => ({ searchText: { $regex: escapeRegex(t) } })) }),
    }).limit(query.limit ?? 50).lean<VariantDoc[]>();
    return variants.map((v) => {
      const model = models.find((m) => String(m._id) === String(v.modelId))!;
      const make = makes.find((m) => String(m._id) === String(model.makeId))!;
      return this.present(v, model, make);
    });
  }

  async getVariant(id: string): Promise<CatalogVariant> {
    const variant = await Variants.findOne({ _id: id, published: true }).lean<VariantDoc>();
    const model = variant && (await VehicleModels.findOne({ _id: variant.modelId, published: true }).lean<ModelDoc>());
    const make = model && (await Makes.findOne({ _id: model.makeId, published: true }).lean<MakeDoc>());
    if (!variant || !model || !make) throw notFound('Catalogue variant');
    return this.present(variant, model, make);
  }

  listMakes(type?: VehicleType) {
    return Makes.find({ published: true, ...(type && { types: type }) }).sort({ name: 1 });
  }
  listModels(makeId: string) {
    return VehicleModels.find({ makeId, published: true }).sort({ name: 1 });
  }

  /** Keeps the denormalised search text in step after any catalogue edit. */
  async reindex(): Promise<void> {
    const [makes, models, variants] = await Promise.all([Makes.find().lean<MakeDoc[]>(), VehicleModels.find().lean<ModelDoc[]>(), Variants.find().lean<VariantDoc[]>()]);
    const updates = variants.map((v) => {
      const model = models.find((m) => String(m._id) === String(v.modelId));
      const make = makes.find((m) => String(m._id) === String(model?.makeId));
      return { updateOne: { filter: { _id: v._id }, update: { searchText: `${make?.name} ${model?.name} ${v.name} ${v.engine}`.toLowerCase() } } };
    });
    if (updates.length) await Variants.bulkWrite(updates);
  }

  async assertRemovable(kind: 'make' | 'model', id: string): Promise<void> {
    const child = kind === 'make' ? await VehicleModels.exists({ makeId: id }) : await Variants.exists({ modelId: id });
    if (child) throw conflict(`Delete the ${kind === 'make' ? 'models' : 'variants'} under this ${kind} first`);
  }

  private present(v: VariantDoc, model: ModelDoc, make: MakeDoc): CatalogVariant {
    return {
      id: String(v._id), make: make.name, model: model.name, type: model.type, name: v.name, yearFrom: v.yearFrom, yearTo: v.yearTo,
      fuelType: v.fuelType, engine: v.engine, transmission: v.transmission, specifications: v.specifications ?? {},
      imageUrl: v.imageUrl, gallery: v.gallery, model3dUrl: v.model3dUrl,
    };
  }
}

export const catalogService = new CatalogService();

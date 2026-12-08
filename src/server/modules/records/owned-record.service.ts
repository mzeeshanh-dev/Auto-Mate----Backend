import type { Model } from 'mongoose';
import type { Page } from '@/contracts/common';
import type { RecordQuery } from '@/contracts/records';
import { notFound } from '@/server/core/errors';
import { track } from '@/server/core/telemetry';
import { vehicleService, type VehicleService } from '@/server/modules/vehicles/vehicle.service';

type Data = Record<string, unknown>;

export function dateRange(field: string, from?: string, to?: string): Data {
  if (!from && !to) return {};
  const end = to && to.length === 10 ? `${to}T23:59:59.999Z` : to;
  return { [field]: { ...(from && { $gte: new Date(from) }), ...(end && { $lte: new Date(end) }) } };
}

/**
 * Base class for user-owned records. Ownership is enforced here once: every query is scoped
 * by userId, and a referenced vehicle must belong to the same user. Subclasses add behaviour
 * through the protected hooks.
 */
export class OwnedRecordService<TView extends { id: string }, TInput extends object> {
  constructor(
    protected readonly model: Model<Data>,
    protected readonly resource: string,
    protected readonly dateField: string,
    protected readonly vehicles: VehicleService = vehicleService,
  ) {
    this.vehicles.onRemove((userId, vehicleId) => this.model.deleteMany({ userId, vehicleId }));
  }

  async list(userId: string, query: Partial<RecordQuery> = {}): Promise<Page<TView>> {
    const { page = 1, limit = 20 } = query;
    const filter = {
      userId,
      ...(query.vehicleId && { vehicleId: query.vehicleId }),
      ...(query.category && { category: query.category }),
      ...dateRange(this.dateField, query.from, query.to),
    };
    const [docs, total] = await Promise.all([
      this.model.find(filter).sort({ [this.dateField]: -1 }).skip((page - 1) * limit).limit(limit),
      this.model.countDocuments(filter),
    ]);
    return { items: docs.map((d) => this.present(d.toJSON())), page, limit, total };
  }

  async get(userId: string, id: string): Promise<TView> {
    const doc = await this.model.findOne({ _id: id, userId });
    if (!doc) throw notFound(this.resource);
    return this.present(doc.toJSON());
  }

  async create(userId: string, input: TInput): Promise<TView> {
    await this.assertVehicle(userId, input);
    const doc = await this.model.create({ ...(await this.prepare(userId, input as Data)), userId });
    const view = this.present(doc.toJSON());
    await this.afterSave(userId, view);
    await track(userId, `${this.resource.toLowerCase()}.create`);
    return view;
  }

  async update(userId: string, id: string, changes: Partial<TInput>): Promise<TView> {
    const current = await this.get(userId, id);
    await this.assertVehicle(userId, changes);
    const merged = await this.prepare(userId, { ...current, ...changes } as Data);
    delete merged.id;
    await this.model.updateOne({ _id: id, userId }, merged);
    const view = await this.get(userId, id);
    await this.afterSave(userId, view);
    return view;
  }

  async remove(userId: string, id: string): Promise<void> {
    const result = await this.model.deleteOne({ _id: id, userId });
    if (!result.deletedCount) throw notFound(this.resource);
  }

  removeAllFor(userId: string) {
    return this.model.deleteMany({ userId });
  }

  protected async prepare(_userId: string, data: Data): Promise<Data> {
    return data;
  }

  protected async afterSave(_userId: string, _view: TView): Promise<void> {}

  protected present(json: Data): TView {
    const view: Data = { ...json, id: String(json.id) };
    delete view.userId;
    if (view.vehicleId) view.vehicleId = String(view.vehicleId);
    for (const [key, value] of Object.entries(view)) if (value instanceof Date) view[key] = value.toISOString();
    return view as TView;
  }

  private async assertVehicle(userId: string, input: object): Promise<void> {
    const vehicleId = (input as Data).vehicleId;
    if (typeof vehicleId === 'string') await this.vehicles.require(userId, vehicleId);
  }
}

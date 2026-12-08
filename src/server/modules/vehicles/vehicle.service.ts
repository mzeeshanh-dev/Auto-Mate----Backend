import type { Types } from 'mongoose';
import { VEHICLE_TYPES } from '@/contracts/enums';
import type { Vehicle, VehicleInput, VehiclePatch } from '@/contracts/vehicles';
import { badRequest, notFound } from '@/server/core/errors';
import { defineModel, ref } from '@/server/core/model';
import { track } from '@/server/core/telemetry';
import { catalogService } from '@/server/modules/catalog/catalog.service';
import { Users } from '@/server/modules/users/user.model';

type VehicleDoc = Omit<Vehicle, 'id' | 'label' | 'isActive' | 'variantId'> & { _id: Types.ObjectId; userId: Types.ObjectId; variantId?: Types.ObjectId | null };

export const UserVehicles = defineModel<VehicleDoc>(
  'UserVehicle',
  {
    userId: ref('User'), variantId: ref('VehicleVariant', false), type: { type: String, enum: VEHICLE_TYPES, required: true },
    make: String, model: String, variant: String, year: Number, fuelType: String, nickname: String, registration: String,
    odometer: { type: Number, default: 0 }, photoUrl: String, inspectionNotes: String,
  },
  [[{ userId: 1, createdAt: 1 }]],
);

const MAX_VEHICLES = 20;
type Cascade = (userId: string, vehicleId: string) => Promise<unknown>;

export class VehicleService {
  private readonly cascades: Cascade[] = [];

  /** Modules that store per-vehicle data register their own clean-up (open/closed). */
  onRemove(cascade: Cascade): void {
    this.cascades.push(cascade);
  }

  async list(userId: string): Promise<Vehicle[]> {
    const [docs, active] = await Promise.all([UserVehicles.find({ userId }).sort({ createdAt: 1 }).lean<VehicleDoc[]>(), this.activeId(userId)]);
    return docs.map((d) => this.present(d, active));
  }

  /** The single ownership check every vehicle-scoped feature goes through. */
  async require(userId: string, vehicleId: string): Promise<Vehicle> {
    const doc = await UserVehicles.findOne({ _id: vehicleId, userId }).lean<VehicleDoc>();
    if (!doc) throw notFound('Vehicle');
    return this.present(doc, await this.activeId(userId));
  }

  /** Explicit vehicle if given, otherwise the active one. */
  async resolve(userId: string, vehicleId?: string): Promise<Vehicle> {
    const id = vehicleId ?? (await this.activeId(userId));
    if (!id) throw badRequest('Add a vehicle or choose one first');
    return this.require(userId, id);
  }

  async create(userId: string, input: VehicleInput): Promise<Vehicle> {
    if ((await UserVehicles.countDocuments({ userId })) >= MAX_VEHICLES) throw badRequest(`A garage can hold ${MAX_VEHICLES} vehicles`);
    const doc = await UserVehicles.create({ ...input, ...(await this.fromCatalog(input)), userId });
    if (!(await this.activeId(userId))) await Users.updateOne({ _id: userId }, { activeVehicleId: doc._id });
    await track(userId, 'vehicle.create', { type: doc.get('type'), make: doc.get('make') });
    return this.require(userId, String(doc._id));
  }

  async update(userId: string, vehicleId: string, changes: VehiclePatch): Promise<Vehicle> {
    await this.require(userId, vehicleId);
    await UserVehicles.updateOne({ _id: vehicleId, userId }, changes);
    return this.require(userId, vehicleId);
  }

  /** Records move the odometer forward only; older entries never rewind it. */
  async advanceOdometer(userId: string, vehicleId: string, reading?: number): Promise<void> {
    if (reading) await UserVehicles.updateOne({ _id: vehicleId, userId }, { $max: { odometer: reading } });
  }

  async setActive(userId: string, vehicleId: string): Promise<Vehicle> {
    await this.require(userId, vehicleId);
    await Users.updateOne({ _id: userId }, { activeVehicleId: vehicleId });
    return this.require(userId, vehicleId);
  }

  async remove(userId: string, vehicleId: string): Promise<void> {
    await this.require(userId, vehicleId);
    await Promise.all(this.cascades.map((c) => c(userId, vehicleId)));
    await UserVehicles.deleteOne({ _id: vehicleId, userId });
    if ((await this.activeId(userId)) === vehicleId) {
      const next = await UserVehicles.findOne({ userId }).sort({ createdAt: 1 });
      await Users.updateOne({ _id: userId }, { activeVehicleId: next?._id ?? null });
    }
  }

  private async fromCatalog(input: VehicleInput) {
    if (!input.variantId) return {};
    const entry = await catalogService.getVariant(input.variantId);
    if (input.year < entry.yearFrom || (entry.yearTo && input.year > entry.yearTo)) {
      throw badRequest(`This variant was produced ${entry.yearFrom}-${entry.yearTo ?? 'present'}`);
    }
    return { type: entry.type, make: entry.make, model: entry.model, variant: entry.name, fuelType: input.fuelType ?? entry.fuelType, photoUrl: input.photoUrl ?? entry.imageUrl };
  }

  private async activeId(userId: string): Promise<string | null> {
    const user = await Users.findById(userId).select('activeVehicleId').lean();
    return user?.activeVehicleId ? String(user.activeVehicleId) : null;
  }

  private present(d: VehicleDoc, activeId: string | null): Vehicle {
    return {
      id: String(d._id), variantId: d.variantId ? String(d.variantId) : null, type: d.type, make: d.make, model: d.model,
      variant: d.variant, year: d.year, fuelType: d.fuelType, nickname: d.nickname, registration: d.registration,
      odometer: d.odometer, photoUrl: d.photoUrl, inspectionNotes: d.inspectionNotes,
      label: d.nickname || [d.make, d.model, d.variant].filter(Boolean).join(' '),
      isActive: String(d._id) === activeId,
    };
  }
}

export const vehicleService = new VehicleService();

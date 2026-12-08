import type { Expense, ExpenseInput, FuelEfficiency, FuelInput, FuelRecord, MaintenanceDue, MaintenanceInput, MaintenanceRecord, Reminder, ReminderInput, WashInput, WashRecord } from '@/contracts/records';
import { badRequest, conflict } from '@/server/core/errors';
import { calculateEfficiency, type Fill } from './fuel-efficiency';
import { OwnedRecordService } from './owned-record.service';
import { ExpenseModel, Fuel, Maintenance, Reminders, Wash } from './record.models';

const DAY = 86_400_000;
const UPCOMING_DAYS = 30;
const UPCOMING_DISTANCE = 500;

export class MaintenanceService extends OwnedRecordService<MaintenanceRecord, MaintenanceInput> {
  constructor() { super(Maintenance, 'Maintenance', 'date'); }

  /** Only the latest record of each category per vehicle carries a live due date. */
  async due(userId: string, vehicleId?: string, now = new Date()): Promise<MaintenanceDue[]> {
    const vehicles = await this.vehicles.list(userId);
    const docs = await this.model.find({ userId, ...(vehicleId && { vehicleId }) }).sort({ date: -1, createdAt: -1 });
    const latest = new Map<string, MaintenanceRecord>();
    for (const record of docs.map((d) => this.present(d.toJSON()))) {
      const key = `${record.vehicleId}:${record.category}:${record.customName}`;
      if (!latest.has(key)) latest.set(key, record);
    }
    return [...latest.values()].flatMap((record) => {
      const odometer = vehicles.find((v) => v.id === record.vehicleId)?.odometer ?? 0;
      const daysLeft = record.nextDueDate ? Math.ceil((new Date(record.nextDueDate).getTime() - now.getTime()) / DAY) : null;
      const distanceLeft = record.nextDueOdometer != null ? record.nextDueOdometer - odometer : null;
      const overdue = (daysLeft !== null && daysLeft < 0) || (distanceLeft !== null && distanceLeft <= 0);
      const upcoming = (daysLeft !== null && daysLeft <= UPCOMING_DAYS) || (distanceLeft !== null && distanceLeft <= UPCOMING_DISTANCE);
      if (!overdue && !upcoming) return [];
      return [{ ...record, state: overdue ? ('overdue' as const) : ('upcoming' as const), daysLeft, distanceLeft }];
    });
  }

  protected override async afterSave(userId: string, record: MaintenanceRecord): Promise<void> {
    await this.vehicles.advanceOdometer(userId, record.vehicleId, record.odometer);
  }
}

export class FuelService extends OwnedRecordService<FuelRecord, FuelInput> {
  constructor() { super(Fuel, 'Fuel', 'date'); }

  async efficiency(userId: string, vehicleId?: string): Promise<FuelEfficiency> {
    const vehicle = await this.vehicles.resolve(userId, vehicleId);
    const fills = await this.model.find({ userId, vehicleId: vehicle.id }).lean<Fill[]>();
    return calculateEfficiency(fills);
  }

  protected override async prepare(userId: string, data: Record<string, unknown>) {
    const { quantity, unitPrice, totalCost, odometer, date, vehicleId, id } = data as FuelRecord;
    // Odometer readings must not run backwards relative to the fills around this date.
    const when = new Date(date);
    const scope = { userId, vehicleId, ...(id && { _id: { $ne: id } }) };
    const [earlier, later] = await Promise.all([
      this.model.findOne({ ...scope, date: { $lt: when } }).sort({ odometer: -1 }).lean<Fill>(),
      this.model.findOne({ ...scope, date: { $gt: when } }).sort({ odometer: 1 }).lean<Fill>(),
    ]);
    if (earlier && odometer < earlier.odometer) throw badRequest(`Odometer is lower than an earlier fill (${earlier.odometer})`);
    if (later && odometer > later.odometer) throw badRequest(`Odometer is higher than a later fill (${later.odometer})`);
    return { ...data, totalCost: totalCost ?? Math.round(quantity * unitPrice * 100) / 100 };
  }

  protected override async afterSave(userId: string, record: FuelRecord): Promise<void> {
    await this.vehicles.advanceOdometer(userId, record.vehicleId, record.odometer);
  }
}

export class WashService extends OwnedRecordService<WashRecord, WashInput> {
  constructor(private readonly reminders: ReminderService) { super(Wash, 'Wash', 'date'); }

  async last(userId: string, vehicleId?: string): Promise<WashRecord | null> {
    const vehicle = await this.vehicles.resolve(userId, vehicleId);
    return (await this.list(userId, { vehicleId: vehicle.id, limit: 1 })).items[0] ?? null;
  }

  protected override async afterSave(userId: string, record: WashRecord): Promise<void> {
    if (!record.nextWashDate) return;
    await this.reminders.ensure(userId, { vehicleId: record.vehicleId, type: 'wash', title: 'Wash your vehicle', dueAt: record.nextWashDate, dueOdometer: null, notes: '' });
  }
}

export class ReminderService extends OwnedRecordService<Reminder, ReminderInput> {
  constructor() { super(Reminders, 'Reminder', 'dueAt'); }

  override async create(userId: string, input: ReminderInput): Promise<Reminder> {
    try {
      return await super.create(userId, input);
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw conflict('That reminder already exists');
      throw error;
    }
  }

  /** Creates the reminder unless an identical pending one exists. */
  async ensure(userId: string, input: ReminderInput): Promise<void> {
    await this.create(userId, input).catch((error: { status?: number }) => {
      if (error.status !== 409) throw error;
    });
  }

  async pending(userId: string, vehicleId?: string): Promise<Reminder[]> {
    const docs = await this.model.find({ userId, status: 'pending', ...(vehicleId && { vehicleId }) }).sort({ dueAt: 1 }).limit(50);
    return docs.map((d) => this.present(d.toJSON()));
  }

  setStatus(userId: string, id: string, status: 'completed' | 'cancelled'): Promise<Reminder> {
    return this.update(userId, id, { status } as Partial<ReminderInput>);
  }

  protected override async prepare(userId: string, data: Record<string, unknown>) {
    const next: Record<string, unknown> = { status: 'pending', ...data };
    // Only pending reminders are de-duplicated; completed ones release their key.
    next.dedupeKey = next.status === 'pending'
      ? [userId, next.vehicleId ?? '-', String(next.title).toLowerCase(), new Date(next.dueAt as string).toISOString().slice(0, 10)].join('|')
      : null;
    const previous = next.id ? await this.model.findById(next.id as string).lean<{ dueAt: Date; notifiedAt?: Date }>() : null;
    next.notifiedAt = previous && new Date(next.dueAt as string).getTime() === previous.dueAt.getTime() ? previous.notifiedAt : null;
    return next;
  }

  protected override present(json: Record<string, unknown>): Reminder {
    const view = super.present(json) as Reminder & { dedupeKey?: string; notifiedAt?: string };
    delete view.dedupeKey;
    delete view.notifiedAt;
    return view;
  }
}

export class ExpenseService extends OwnedRecordService<Expense, ExpenseInput> {
  constructor() { super(ExpenseModel, 'Expense', 'date'); }
}

export const maintenanceService = new MaintenanceService();
export const fuelService = new FuelService();
export const reminderService = new ReminderService();
export const washService = new WashService(reminderService);
export const expenseService = new ExpenseService();

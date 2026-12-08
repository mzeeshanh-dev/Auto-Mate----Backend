import { z } from 'zod';
import { isoDate, objectId, pagination, patchOf } from './common';
import { EXPENSE_CATEGORIES, FUEL_TYPES, MAINTENANCE_CATEGORIES, REMINDER_STATUSES, REMINDER_TYPES } from './enums';

const money = z.number().min(0).max(100_000_000);
const odometer = z.number().min(0).max(10_000_000);
const notes = z.string().trim().max(500).default('');
const place = z.string().trim().max(120).default('');

export const maintenanceInput = z.object({
  vehicleId: objectId,
  category: z.enum(MAINTENANCE_CATEGORIES),
  customName: z.string().trim().max(60).default(''),
  date: isoDate,
  odometer: odometer.optional(),
  cost: money.default(0),
  workshop: place,
  notes,
  nextDueDate: isoDate.nullable().default(null),
  nextDueOdometer: odometer.nullable().default(null),
  receiptUrl: z.url().max(500).nullable().default(null),
});

export const fuelInput = z.object({
  vehicleId: objectId,
  date: isoDate,
  fuelType: z.enum(FUEL_TYPES).default('petrol'),
  quantity: z.number().positive().max(2000),
  unitPrice: z.number().positive().max(100_000),
  totalCost: money.optional(),
  odometer,
  fullTank: z.boolean().default(true),
  station: place,
  notes,
});

export const expenseInput = z.object({ vehicleId: objectId, category: z.enum(EXPENSE_CATEGORIES), amount: money, date: isoDate, title: z.string().trim().min(1).max(80), notes });

export const washInput = z.object({ vehicleId: objectId, date: isoDate, location: place, cost: money.default(0), notes, nextWashDate: isoDate.nullable().default(null) });

export const reminderInput = z.object({
  vehicleId: objectId.nullable().default(null),
  type: z.enum(REMINDER_TYPES).default('custom'),
  title: z.string().trim().min(2).max(100),
  dueAt: isoDate,
  dueOdometer: odometer.nullable().default(null),
  notes,
});
export const reminderPatch = patchOf(reminderInput.extend({ status: z.enum(REMINDER_STATUSES) }));

export const recordQuery = pagination.extend({ vehicleId: objectId.optional(), from: isoDate.optional(), to: isoDate.optional(), category: z.string().max(30).optional() });
export const expenseReportQuery = z.object({ vehicleId: objectId.optional(), from: isoDate.optional(), to: isoDate.optional() });

export type MaintenanceInput = z.infer<typeof maintenanceInput>;
export type FuelInput = z.infer<typeof fuelInput>;
export type ExpenseInput = z.infer<typeof expenseInput>;
export type WashInput = z.infer<typeof washInput>;
export type ReminderInput = z.infer<typeof reminderInput>;
export type RecordQuery = z.infer<typeof recordQuery>;

type Stored<T> = T & { id: string };
export type MaintenanceRecord = Stored<MaintenanceInput>;
export type FuelRecord = Stored<FuelInput & { totalCost: number }>;
export type Expense = Stored<ExpenseInput>;
export type WashRecord = Stored<WashInput>;
export type Reminder = Stored<ReminderInput & { status: (typeof REMINDER_STATUSES)[number] }>;

export interface MaintenanceDue extends MaintenanceRecord { state: 'overdue' | 'upcoming'; daysLeft: number | null; distanceLeft: number | null }
export interface FuelEfficiency { available: boolean; reason?: string; kmPerUnit?: number; costPerKm?: number; distance?: number; fuelUsed?: number; segments?: number }
export interface ExpenseSummary { total: number; currency: string; byCategory: Record<string, number>; byMonth: Array<{ month: string; total: number }>; byVehicle: Record<string, number> }

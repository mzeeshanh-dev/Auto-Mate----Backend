import { z } from 'zod';
import { EXPENSE_CATEGORIES, FUEL_TYPES, MAINTENANCE_CATEGORIES, REMINDER_TYPES } from '@/contracts/enums';
import { expenseInput, fuelInput, maintenanceInput, reminderInput, reminderPatch, washInput } from '@/contracts/records';
import { expenseReportService } from '@/server/modules/records/expense-report.service';
import { expenseService, fuelService, maintenanceService, reminderService, washService } from '@/server/modules/records/record.services';
import { dateArg, forVehicle, none, resolveVehicle, today, vehicleIdArg } from './shared';
import { toolGroup, type ToolContext } from './tool';

const maintenance = toolGroup('maintenance');
const money = toolGroup('expenses');
const wash = toolGroup('wash');
const reminder = toolGroup('reminders');

const category = z.enum(MAINTENANCE_CATEGORIES);
const withVehicle = async <T extends { vehicleId?: string }>(c: ToolContext, args: T) => ({ ...args, vehicleId: (await resolveVehicle(c, args.vehicleId)).id });
const dueList = async (c: ToolContext, vehicleId: string | undefined, state: 'overdue' | 'upcoming') =>
  (await maintenanceService.due(c.userId, vehicleId ? (await resolveVehicle(c, vehicleId)).id : undefined)).filter((d) => d.state === state);

const maintenanceFields = {
  vehicleId: vehicleIdArg, category, customName: z.string().optional(), date: dateArg, odometer: z.number().optional(), cost: z.number().optional(),
  workshop: z.string().optional(), notes: z.string().optional(), nextDueDate: dateArg.optional(), nextDueOdometer: z.number().optional(),
};

export const maintenanceTools = [
  maintenance({
    name: 'get_maintenance_history', description: 'Past service records, newest first. Use for "when did I last change the oil".',
    input: z.object({ vehicleId: vehicleIdArg, category: category.optional() }),
    run: async (c, a) => maintenanceService.list(c.userId, { ...(await withVehicle(c, a)), limit: 10 }),
  }),
  maintenance({ name: 'get_upcoming_maintenance', description: 'Services due soon, based on recorded next-due values.', input: forVehicle, run: (c, a) => dueList(c, a.vehicleId, 'upcoming') }),
  maintenance({ name: 'get_overdue_maintenance', description: 'Services that are overdue.', input: forVehicle, run: (c, a) => dueList(c, a.vehicleId, 'overdue') }),
  maintenance({
    name: 'add_maintenance_record', effect: 'write', description: 'Save a completed service. Only call when the user states it was done; ask for missing essentials.',
    input: z.object(maintenanceFields), run: async (c, a) => maintenanceService.create(c.userId, maintenanceInput.parse(await withVehicle(c, a))),
  }),
  maintenance({
    name: 'update_maintenance_record', effect: 'write', description: 'Correct an existing service record.',
    input: z.object({ recordId: z.string(), cost: z.number().optional(), notes: z.string().optional(), date: dateArg.optional(), odometer: z.number().optional(), nextDueDate: dateArg.optional(), nextDueOdometer: z.number().optional() }),
    run: (c, { recordId, ...changes }) => maintenanceService.update(c.userId, recordId, changes),
  }),
  maintenance({
    name: 'create_maintenance_reminder', effect: 'write', description: 'Remind the user about a future service such as an oil change.',
    input: z.object({ vehicleId: vehicleIdArg, title: z.string(), dueDate: dateArg, dueOdometer: z.number().optional() }),
    run: async (c, { dueDate, ...a }) => reminderService.create(c.userId, reminderInput.parse({ ...(await withVehicle(c, a)), type: 'maintenance', dueAt: dueDate })),
  }),
];

export const expenseTools = [
  money({
    name: 'add_fuel_record', effect: 'write', description: 'Save a fuel fill. Quantity, price per unit and odometer reading are required: ask if missing.',
    input: z.object({ vehicleId: vehicleIdArg, quantity: z.number(), unitPrice: z.number(), odometer: z.number(), date: dateArg.optional(), fullTank: z.boolean().optional(), fuelType: z.enum(FUEL_TYPES).optional(), station: z.string().optional() }),
    run: async (c, a) => fuelService.create(c.userId, fuelInput.parse({ date: today(c.timezone), ...(await withVehicle(c, a)) })),
  }),
  money({ name: 'get_fuel_history', description: 'Recent fuel fills.', input: forVehicle, run: async (c, a) => fuelService.list(c.userId, { ...(await withVehicle(c, a)), limit: 10 }) }),
  money({ name: 'calculate_fuel_efficiency', description: 'Fuel efficiency from full-tank records, or why it cannot be calculated.', input: forVehicle, run: (c, a) => fuelService.efficiency(c.userId, a.vehicleId || c.vehicleId) }),
  money({
    name: 'add_vehicle_expense', effect: 'write', description: 'Save a general expense such as insurance, parking or repairs.',
    input: z.object({ vehicleId: vehicleIdArg, category: z.enum(EXPENSE_CATEGORIES), amount: z.number(), title: z.string(), date: dateArg.optional() }),
    run: async (c, a) => expenseService.create(c.userId, expenseInput.parse({ date: today(c.timezone), ...(await withVehicle(c, a)) })),
  }),
  money({
    name: 'get_expense_summary', description: 'Totals by category across fuel, maintenance, washes and other expenses for a date range.',
    input: z.object({ vehicleId: z.string().optional().describe('Omit for all vehicles'), from: dateArg.optional(), to: dateArg.optional() }),
    run: (c, a) => expenseReportService.summary(c.userId, a),
  }),
  money({
    name: 'get_monthly_expense_report', description: 'Spending for one calendar month (default: this month).',
    input: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).optional(), vehicleId: z.string().optional() }),
    run: async (c, a) => {
      const month = a.month ?? today(c.timezone).slice(0, 7);
      const [year, index] = month.split('-').map(Number) as [number, number];
      const last = new Date(Date.UTC(year, index, 0)).getUTCDate();
      return { month, ...(await expenseReportService.summary(c.userId, { vehicleId: a.vehicleId, from: `${month}-01`, to: `${month}-${last}` })) };
    },
  }),
];

export const washTools = [
  wash({
    name: 'log_vehicle_wash', effect: 'write', description: 'Record that the vehicle was washed.',
    input: z.object({ vehicleId: vehicleIdArg, date: dateArg.optional(), cost: z.number().optional(), location: z.string().optional(), notes: z.string().optional(), nextWashDate: dateArg.optional() }),
    run: async (c, a) => washService.create(c.userId, washInput.parse({ date: today(c.timezone), ...(await withVehicle(c, a)) })),
  }),
  wash({ name: 'get_vehicle_wash_history', description: 'Past washes.', input: forVehicle, run: async (c, a) => washService.list(c.userId, { ...(await withVehicle(c, a)), limit: 10 }) }),
  wash({ name: 'get_last_wash_date', description: 'The most recent wash of a vehicle.', input: forVehicle, run: async (c, a) => ({ lastWash: await washService.last(c.userId, a.vehicleId || c.vehicleId) }) }),
];

const reminderId = z.string().describe('Reminder id from get_user_reminders');
export const reminderTools = [
  reminder({ name: 'get_user_reminders', description: 'Pending reminders, soonest first.', input: none, run: (c) => reminderService.pending(c.userId) }),
  reminder({
    name: 'create_reminder', effect: 'write', description: 'Create a general, wash or document-expiry reminder.',
    input: z.object({ title: z.string(), dueDate: dateArg, type: z.enum(REMINDER_TYPES).optional(), vehicleId: z.string().optional(), notes: z.string().optional() }),
    run: (c, { dueDate, ...a }) => reminderService.create(c.userId, reminderInput.parse({ vehicleId: c.vehicleId ?? null, ...a, dueAt: dueDate })),
  }),
  reminder({
    name: 'update_reminder', effect: 'write', description: 'Change the title or date of a reminder.',
    input: z.object({ reminderId, title: z.string().optional(), dueDate: dateArg.optional() }),
    run: (c, a) => reminderService.update(c.userId, a.reminderId, reminderPatch.parse({ title: a.title, ...(a.dueDate && { dueAt: a.dueDate }) }) as object),
  }),
  reminder({ name: 'complete_reminder', effect: 'write', description: 'Mark a reminder as done.', input: z.object({ reminderId }), run: (c, a) => reminderService.setStatus(c.userId, a.reminderId, 'completed') }),
  reminder({
    name: 'cancel_reminder', effect: 'destructive', description: 'Cancel a reminder.', input: z.object({ reminderId, title: z.string().describe('Reminder title for confirmation') }),
    confirmation: (a) => `Cancel the reminder "${a.title}"?`,
    run: (c, a) => reminderService.setStatus(c.userId, a.reminderId, 'cancelled'),
  }),
];

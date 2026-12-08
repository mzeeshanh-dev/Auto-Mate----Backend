import { track } from '@/server/core/telemetry';
import { Executions, PendingActions, ToolExecutions } from '@/server/modules/agent/agent.models';
import { conversationService } from '@/server/modules/agent/conversation.service';
import { sessionService } from '@/server/modules/auth/session.service';
import { notificationService } from '@/server/modules/notifications/notification.service';
import { expenseService, fuelService, maintenanceService, reminderService, washService } from '@/server/modules/records/record.services';
import { UserVehicles } from '@/server/modules/vehicles/vehicle.service';
import { Users } from './user.model';

type Purge = (userId: string) => Promise<unknown>;

const PURGES: Purge[] = [
  (id) => sessionService.revokeAll(id),
  (id) => notificationService.removeAllFor(id),
  (id) => conversationService.removeAll(id),
  (id) => Promise.all([maintenanceService, fuelService, washService, expenseService, reminderService].map((s) => s.removeAllFor(id))),
  (id) => UserVehicles.deleteMany({ userId: id }),
  (id) => Promise.all([Executions.deleteMany({ userId: id }), ToolExecutions.deleteMany({ userId: id }), PendingActions.deleteMany({ userId: id })]),
];

export class AccountService {
  constructor(private readonly purges: Purge[] = PURGES) {}

  async deleteAccount(userId: string): Promise<void> {
    for (const purge of this.purges) await purge(userId);
    await Users.deleteOne({ _id: userId });
    await track('deleted-account', 'account.delete');
  }
}

export const accountService = new AccountService();

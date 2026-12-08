import type { Types } from 'mongoose';
import { DEFAULT_PREFERENCES, type Preferences, type PublicUser } from '@/contracts/auth';
import { ROLES, type Role } from '@/contracts/enums';
import { defineModel, mixed } from '@/server/core/model';

export interface UserDoc {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: Role;
  status: 'active' | 'disabled';
  timezone: string;
  demographics: PublicUser['demographics'];
  marketingConsent: boolean;
  preferences: Preferences;
  activeVehicleId?: Types.ObjectId | null;
  lastActiveAt?: Date;
  lastLoginAt?: Date;
  createdAt: Date;
}

export const Users = defineModel<UserDoc>(
  'User',
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, lowercase: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: 'user', index: true },
    status: { type: String, enum: ['active', 'disabled'], default: 'active' },
    timezone: { type: String, default: 'Asia/Karachi' },
    demographics: { type: mixed, default: {} },
    marketingConsent: { type: Boolean, default: false },
    preferences: { type: mixed, default: () => structuredClone(DEFAULT_PREFERENCES) },
    activeVehicleId: { type: 'ObjectId', default: null },
    lastActiveAt: Date,
    lastLoginAt: Date,
  },
  [[{ createdAt: -1 }], [{ lastActiveAt: -1 }]],
);

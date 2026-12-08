import mongoose, { Schema, type Model, type SchemaDefinition } from 'mongoose';

type Index = [Record<string, 1 | -1>, Record<string, unknown>?];

/** Hot-reload safe model factory with consistent timestamps and JSON shape. */
export function defineModel<T>(name: string, definition: SchemaDefinition, indexes: Index[] = []): Model<T> {
  const existing = mongoose.models[name] as unknown as Model<T> | undefined;
  if (existing) return existing;
  const schema = new Schema(definition, {
    timestamps: true,
    minimize: false,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (_doc: unknown, ret: object) => {
        delete (ret as Record<string, unknown>)._id;
        return ret;
      },
    },
  });
  for (const [fields, options] of indexes) schema.index(fields, options ?? {});
  return mongoose.model(name, schema) as unknown as Model<T>;
}

export const ref = (model: string, required = true) => ({ type: Schema.Types.ObjectId, ref: model, required });
export const mixed = Schema.Types.Mixed;
export const ttlDays = (days: number): Index => [{ createdAt: 1 }, { expireAfterSeconds: days * 86_400 }];

/** Loads the initial catalogue entries into the database in MONGODB_URI. Safe to run repeatedly. */
import { connectDb, disconnectDb } from '@/server/core/db';
import { catalogService, Makes, VehicleModels, Variants } from '@/server/modules/catalog/catalog.service';

const CATALOG = [
  { make: 'Toyota', model: 'Corolla', type: 'car', variants: [['GLi', 2014, '1.3 / 1.6 L'], ['Altis', 2014, '1.6 / 1.8 L']] },
  { make: 'Honda', model: 'Civic', type: 'car', variants: [['Oriel', 2016, '1.8 L']] },
  { make: 'Suzuki', model: 'Alto', type: 'car', variants: [['VXR', 2019, '660 cc']] },
  { make: 'Honda', model: 'CD 70', type: 'motorcycle', variants: [['Standard', 2010, '70 cc']] },
  { make: 'Yamaha', model: 'YBR 125', type: 'motorcycle', variants: [['Standard', 2015, '125 cc']] },
] as const;

async function main() {
  await connectDb();
  for (const entry of CATALOG) {
    const make = await Makes.findOneAndUpdate({ name: entry.make }, { $addToSet: { types: entry.type }, $set: { published: true } }, { upsert: true, returnDocument: 'after' });
    const model = await VehicleModels.findOneAndUpdate({ makeId: make!._id, name: entry.model }, { type: entry.type, published: true }, { upsert: true, returnDocument: 'after' });
    for (const [name, yearFrom, engine] of entry.variants) {
      await Variants.updateOne(
        { modelId: model!._id, name, yearFrom },
        { $setOnInsert: { yearTo: null, engine, fuelType: 'petrol', transmission: '', specifications: {}, imageUrl: null, gallery: [], model3dUrl: null, published: true } },
        { upsert: true },
      );
    }
  }
  await catalogService.reindex();
  console.log('Catalogue seeded. Verify years and engine details in the admin panel before relying on them.');
  await disconnectDb();
}

main().catch((error: Error) => { console.error(error.message); process.exit(1); });

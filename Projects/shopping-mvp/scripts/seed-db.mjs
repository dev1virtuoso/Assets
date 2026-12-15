#!/usr/bin/env node
/**
 * Seed or reset the SQLite product database from src/catalog.js.
 *
 *   node scripts/seed-db.mjs          # create the DB if empty; otherwise leave data as-is
 *   node scripts/seed-db.mjs --reset  # delete all product rows and reseed from the catalogue
 */
import { ProductRepository } from '../src/database.js';

const reset = process.argv.includes('--reset');
const repository = new ProductRepository();
repository.init({ seed: false });
if (reset) {
  const count = repository.reset();
  console.log(`Reset and reseeded ${count} products.`);
} else if (repository.count() === 0) {
  const count = repository.seed();
  console.log(`Seeded ${count} products into the empty database.`);
} else {
  console.log(`Database already has ${repository.count()} products; no changes made.`);
}
console.log(JSON.stringify(repository.stats(), null, 2));
repository.close();

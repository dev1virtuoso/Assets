#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/config.js';
import { ProductRepository } from '../src/database.js';
import { HybridRetriever } from '../src/retrieval.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repository = new ProductRepository();
repository.init();
const retriever = new HybridRetriever(repository.list());
await retriever.init();
if (!retriever.dense.ready) {
  console.error('Embedding index unavailable:', retriever.dense.error || 'unknown error');
  process.exit(1);
}
repository.close();
console.log(`Embedding index ready (${config.models.embedding}); cache: ${path.join(ROOT, 'data', 'cache', 'embeddings.json')}`);

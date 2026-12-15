import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { PRODUCTS, enrichProduct } from './catalog.js';

/**
 * SQLite is the runtime product store. The seed catalogue in catalog.js is only
 * used to create a database on first run; after that, products can be changed
 * with ordinary SQL (or the seed script) without editing application code.
 */
const SCHEMA = fs.readFileSync(new URL('../data/schema.sql', import.meta.url), 'utf8');

const COLUMNS = [
  'id', 'name', 'brand', 'category', 'price', 'original_price', 'stock', 'origin',
  'materials_json', 'material_label', 'colors_json', 'weight_g', 'features_json',
  'target_users_json', 'use_cases_json', 'styles_json', 'rating', 'review_count',
  'promo', 'warranty_months', 'specs_json', 'description',
];

const INSERT_SQL = `
  INSERT OR REPLACE INTO products (${COLUMNS.join(', ')})
  VALUES (${COLUMNS.map(() => '?').join(', ')})
`;

function parseJson(text, fallback) {
  try {
    const value = JSON.parse(text);
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

export function rowToProduct(row) {
  return enrichProduct({
    id: row.id,
    name: row.name,
    brand: row.brand,
    category: row.category,
    price: row.price,
    originalPrice: row.original_price,
    stock: row.stock,
    origin: row.origin,
    materials: parseJson(row.materials_json, []),
    materialLabel: row.material_label || '',
    colors: parseJson(row.colors_json, []),
    weight_g: row.weight_g,
    features: parseJson(row.features_json, []),
    targetUsers: parseJson(row.target_users_json, []),
    useCases: parseJson(row.use_cases_json, []),
    styles: parseJson(row.styles_json, []),
    rating: row.rating,
    reviewCount: row.review_count,
    promo: row.promo,
    warrantyMonths: row.warranty_months,
    specs: parseJson(row.specs_json, {}),
    description: row.description || '',
  });
}

function toInsertParams(product) {
  return [
    product.id,
    product.name,
    product.brand,
    product.category,
    product.price,
    product.originalPrice ?? null,
    product.stock,
    product.origin,
    JSON.stringify(product.materials || []),
    product.materialLabel || '',
    JSON.stringify(product.colors || []),
    product.weight_g,
    JSON.stringify(product.features || []),
    JSON.stringify(product.targetUsers || []),
    JSON.stringify(product.useCases || []),
    JSON.stringify(product.styles || []),
    product.rating,
    product.reviewCount,
    product.promo ?? null,
    product.warrantyMonths,
    JSON.stringify(product.specs || {}),
    product.description || '',
  ];
}

export class ProductRepository {
  constructor({ databasePath = config.data.database } = {}) {
    this.databasePath = databasePath;
    this.db = null;
    this.products = [];
    this.byId = new Map();
  }

  /** Opens the DB, creates the schema, seeds an empty DB, then loads products. */
  init({ seed = true } = {}) {
    fs.mkdirSync(path.dirname(this.databasePath), { recursive: true });
    this.db = new DatabaseSync(this.databasePath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA);
    if (seed) {
      const { count } = this.db.prepare('SELECT COUNT(*) AS count FROM products').get();
      if (Number(count) === 0) this.seed(PRODUCTS);
    }
    this.reload();
    return this;
  }

  seed(products = PRODUCTS) {
    const insert = this.db.prepare(INSERT_SQL);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const product of products) insert.run(...toInsertParams(product));
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    this.reload();
    return products.length;
  }

  reset(products = PRODUCTS) {
    this.db.exec('DELETE FROM products');
    return this.seed(products);
  }

  reload() {
    const rows = this.db.prepare('SELECT * FROM products ORDER BY category, id').all();
    this.products = rows.map(rowToProduct);
    this.byId = new Map(this.products.map((product) => [product.id, product]));
    return this.products;
  }

  list() {
    return this.products;
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  count() {
    return Number(this.db.prepare('SELECT COUNT(*) AS count FROM products').get().count);
  }

  countsByCategory() {
    const rows = this.db.prepare('SELECT category, COUNT(*) AS count FROM products GROUP BY category ORDER BY category').all();
    return Object.fromEntries(rows.map((row) => [row.category, Number(row.count)]));
  }

  /**
   * SQL-backed catalogue query used by the /api/catalog endpoint. Full-text and
   * vector retrieval still use in-memory indexes built from the same SQL rows.
   */
  query({ category = null, brand = null, maxPrice = null, inStockOnly = false, limit = 100 } = {}) {
    const clauses = ['1 = 1'];
    const params = [];
    if (category) {
      clauses.push('category = ?');
      params.push(category);
    }
    if (brand) {
      clauses.push('LOWER(brand) = LOWER(?)');
      params.push(brand);
    }
    if (maxPrice !== null && maxPrice !== undefined && Number.isFinite(Number(maxPrice))) {
      clauses.push('price <= ?');
      params.push(Number(maxPrice));
    }
    if (inStockOnly) clauses.push('stock > 0');
    const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
    const rows = this.db.prepare(
      `SELECT * FROM products WHERE ${clauses.join(' AND ')} ORDER BY price ASC, rating DESC LIMIT ?`,
    ).all(...params, safeLimit);
    return rows.map(rowToProduct);
  }

  stats() {
    return {
      databasePath: this.databasePath,
      engine: 'node:sqlite',
      productCount: this.count(),
      countsByCategory: this.countsByCategory(),
    };
  }

  close() {
    this.db?.close();
    this.db = null;
  }
}

export default ProductRepository;

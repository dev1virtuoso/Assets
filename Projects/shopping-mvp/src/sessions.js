import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';

function blankSession(id) {
  const now = new Date().toISOString();
  return {
    id,
    messages: [],
    need: null,
    clarifyRounds: 0,
    awaitingClarification: false,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Tiny disk-backed session store. Keeps the last few turns for follow-up
 * resolution, plus the structured need so a user can refine a previous result
 * ("更輕一點", "預算提高到 2500") without restating everything.
 */
export class SessionStore {
  constructor(dir = config.data.sessionsDir) {
    this.dir = dir;
    this.cache = new Map();
  }

  newId() {
    return crypto.randomUUID();
  }

  #safeId(id) {
    return typeof id === 'string' && /^[a-zA-Z0-9_-]{8,80}$/.test(id) ? id : null;
  }

  #file(id) {
    return path.join(this.dir, `${id}.json`);
  }

  async getOrCreate(rawId) {
    const safe = this.#safeId(rawId);
    if (safe && this.cache.has(safe)) return this.cache.get(safe);
    if (safe) {
      try {
        const loaded = JSON.parse(await fs.readFile(this.#file(safe), 'utf8'));
        if (loaded && loaded.id === safe) {
          this.cache.set(safe, loaded);
          return loaded;
        }
      } catch {
        // A new session is created below.
      }
    }
    const session = blankSession(safe || this.newId());
    this.cache.set(session.id, session);
    return session;
  }

  async save(session) {
    session.updatedAt = new Date().toISOString();
    this.cache.set(session.id, session);
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.#file(session.id), JSON.stringify(session, null, 2), 'utf8');
    return session;
  }

  async reset(id) {
    const safe = this.#safeId(id);
    if (!safe) return blankSession(this.newId());
    const session = blankSession(safe);
    this.cache.set(safe, session);
    await fs.unlink(this.#file(safe)).catch(() => {});
    return session;
  }
}

import { Redis } from "@upstash/redis";
import { promises as fs } from "fs";
import path from "path";
import type { Card, Tags } from "./types";
import { DEFAULT_TAGS } from "./defaults";

/**
 * Storage: Upstash Redis on Vercel (env vars set by the Vercel Marketplace integration),
 * or a local JSON file in .data/ for `npm run dev` with no env vars.
 */
interface Store {
  allCards(): Promise<Card[]>;
  getCard(id: string): Promise<Card | null>;
  putCard(card: Card): Promise<void>;
  deleteCard(id: string): Promise<void>;
  getTags(): Promise<Tags>;
  putTags(tags: Tags): Promise<void>;
}

const CARDS = "devboard:cards";
const TAGS = "devboard:tags";

function redisStore(redis: Redis): Store {
  return {
    async allCards() {
      const all = await redis.hgetall<Record<string, Card>>(CARDS);
      return all ? Object.values(all) : [];
    },
    async getCard(id) {
      return (await redis.hget<Card>(CARDS, id)) ?? null;
    },
    async putCard(card) {
      await redis.hset(CARDS, { [card.id]: card });
    },
    async deleteCard(id) {
      await redis.hdel(CARDS, id);
    },
    async getTags() {
      return (await redis.get<Tags>(TAGS)) ?? DEFAULT_TAGS;
    },
    async putTags(tags) {
      await redis.set(TAGS, tags);
    },
  };
}

function fileStore(): Store {
  const file = path.join(process.cwd(), ".data", "board.json");
  type Data = { cards: Record<string, Card>; tags: Tags };
  async function load(): Promise<Data> {
    try {
      return JSON.parse(await fs.readFile(file, "utf8"));
    } catch {
      return { cards: {}, tags: DEFAULT_TAGS };
    }
  }
  async function save(d: Data) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(d, null, 2));
  }
  return {
    async allCards() {
      return Object.values((await load()).cards);
    },
    async getCard(id) {
      return (await load()).cards[id] ?? null;
    },
    async putCard(card) {
      const d = await load();
      d.cards[card.id] = card;
      await save(d);
    },
    async deleteCard(id) {
      const d = await load();
      delete d.cards[id];
      await save(d);
    },
    async getTags() {
      return (await load()).tags;
    },
    async putTags(tags) {
      const d = await load();
      d.tags = tags;
      await save(d);
    },
  };
}

let cached: Store | null = null;
export function store(): Store {
  if (cached) return cached;
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    cached = redisStore(new Redis({ url, token }));
  } else if (process.env.VERCEL) {
    throw new Error(
      "No Redis configured. In Vercel: Storage → add Upstash Redis to this project, then redeploy."
    );
  } else {
    cached = fileStore();
  }
  return cached;
}

import type { CardSchema, Envelope } from "../../model/types.js";
import { assertCardId, cardPath, idListPath, type RequestOptions, type ResourceContext } from "./shared.js";

/**
 * JSON Schemas generated from the live cards: every field's type, unit and range, with
 * `x-write` hints on writable sections and `readOnly` on `state.out`. Read before writing.
 */
export class SchemasApi {
  readonly #ctx: ResourceContext;

  constructor(ctx: ResourceContext) {
    this.#ctx = ctx;
  }

  /** Schemas for every card, keyed by card id. */
  async list(options: RequestOptions = {}): Promise<Record<string, CardSchema>> {
    const res = await this.#ctx.http.request<Envelope & { schemas: Record<string, CardSchema> }>({
      method: "GET",
      path: "/schemas",
      signal: options.signal,
    });
    return res.schemas;
  }

  async get(id: string, options: RequestOptions = {}): Promise<CardSchema> {
    assertCardId(id, "schemas.get");
    const res = await this.#ctx.http.request<Envelope & { schemas: CardSchema }>({
      method: "GET",
      path: cardPath(id).replace(/^\/cards/, "/schemas"),
      signal: options.signal,
    });
    return res.schemas;
  }

  async getMany(ids: readonly string[], options: RequestOptions = {}): Promise<CardSchema[]> {
    const res = await this.#ctx.http.request<Envelope & { schemas: CardSchema | CardSchema[] }>({
      method: "GET",
      path: idListPath("/schemas", ids, "schemas.getMany"),
      signal: options.signal,
    });
    return Array.isArray(res.schemas) ? res.schemas : [res.schemas];
  }
}

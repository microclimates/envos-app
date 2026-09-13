import type { Envelope, Wire, WireQuery } from "../../model/types.js";
import type { RequestOptions, ResourceContext } from "./shared.js";

/** The site graph: every directed wire between cards. */
export class WiresApi {
  readonly #ctx: ResourceContext;

  constructor(ctx: ResourceContext) {
    this.#ctx = ctx;
  }

  /**
   * Wires with both endpoints resolved to a title and category.
   *
   * @example await site.wires.list({ card: climateId }) // everything in or out of one card
   */
  async list(query: WireQuery = {}, options: RequestOptions = {}): Promise<Wire[]> {
    const res = await this.#ctx.http.request<Envelope & { wires: Wire[] }>({
      method: "GET",
      path: "/wires",
      query: { from: query.from, to: query.to, card: query.card },
      signal: options.signal,
    });
    return res.wires;
  }
}

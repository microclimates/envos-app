import type { Card, CardWire, Category, Component } from "../model/types.js";

export interface CardFixtureInput {
  id: string;
  /** Component class id. Default `test-<category>`. */
  componentId?: string;
  category?: Category;
  /** Extra component fields (outputs, tasks, activeVersion ...). */
  component?: Partial<Component>;
  title?: string;
  zone?: string;
  tags?: string[];
  config?: Record<string, unknown>;
  wires?: CardWire[];
  in?: Record<string, unknown>;
  out?: Record<string, unknown>;
}

/** A well-formed card with sensible defaults (in service, health ok). */
export function cardFixture(input: CardFixtureInput): Card {
  const category = input.category ?? input.component?.category ?? "monitor";
  const component: Component = {
    activeVersion: "2026.9.0",
    outputs: [],
    ...input.component,
    id: input.componentId ?? input.component?.id ?? `test-${category}`,
    category,
  };
  return {
    id: input.id,
    component,
    config: {
      title: input.title ?? input.id,
      zone: input.zone ?? "",
      tags: input.tags ?? [],
      notes: "",
      wires: input.wires ?? [],
      ...input.config,
    },
    state: {
      in: { running: true, alert: null, warning: null, ...input.in },
      out: { running: true, health: "ok", alerts: [], warnings: [], ...input.out },
    },
  };
}

/** Card ids used by {@link sampleSite}. */
export const SAMPLE_IDS = Object.freeze({
  weatherStation: "e69cc8ee.f41488",
  climate: "33002660.88319a",
  recipe: "b7e08c21.5d31aa",
  fogger: "a1b2c3d4.9f0e21",
  relays: "c0ffee00.1a2b3c",
});

const wire = (id: string, from: string, out: string, to: string, into: string): CardWire => ({
  id,
  from,
  out,
  outType: "",
  to,
  in: into,
  inType: "",
  op: "",
  value: null,
  mgr: "to",
  delaySecs: 0,
});

/**
 * A small, realistic greenhouse following the EnvOS signal path:
 * weather station (device) → climate (monitor) → recipe (automation) → fogger (control) → relays (device).
 */
export function sampleSite(): Card[] {
  const ids = SAMPLE_IDS;
  return [
    cardFixture({
      id: ids.weatherStation,
      category: "device",
      componentId: "mcd-scap-weather",
      component: {
        mfr: "SenseCAP",
        model: "S2120",
        outputs: [
          { key: "tempC-d1", label: "Outdoor Temperature", dataType: "num", unit: "°C" },
          { key: "humid-d1", label: "Outdoor Humidity", dataType: "num", unit: "%" },
        ],
      },
      title: "Weather Station",
      zone: "Outdoors",
      tags: ["Sensor", "Wireless", "Weather Station"],
      wires: [wire("8e2c1f10.4a91c", ids.weatherStation, "humid-d1", ids.climate, "outdoorHumid")],
      out: { "tempC-d1": 18.2, "humid-d1": 64, rssi: -71 },
    }),
    cardFixture({
      id: ids.climate,
      category: "monitor",
      componentId: "mcc-multi-climate",
      component: {
        mfr: "Microclimates",
        model: "Multi-Climate",
        outputs: [
          { key: "temp", label: "Temperature", dataType: "num", unit: "°F" },
          { key: "humid", label: "Humidity", dataType: "num", unit: "%" },
          { key: "vpd", label: "VPD", dataType: "num", unit: "kPa" },
        ],
      },
      title: "Greenhouse 1 Climate",
      zone: "Greenhouse 1",
      tags: ["Climate Sensors", "Temperature", "Humidity"],
      config: { tempUnits: "F" },
      wires: [wire("1c9f4d22.b7e08", ids.climate, "humid", ids.recipe, "humid")],
      out: { temp: 77.4, humid: 71, vpd: 1.02 },
    }),
    cardFixture({
      id: ids.recipe,
      category: "automation",
      componentId: "mca-climate-recipe",
      component: {
        tasks: [
          {
            key: "boost",
            name: "Humidity Boost",
            mutex: ["singleton"],
            inputs: [{ key: "mins", name: "Minutes", dataType: "num" }],
            defaults: { mins: 10 },
          },
        ],
        outputs: [{ key: "humidDemand", label: "Humidity Demand", dataType: "num", unit: "%" }],
      },
      title: "Greenhouse 1 Recipe",
      zone: "Greenhouse 1",
      config: { humidSetpoint: 70 },
      wires: [wire("5a6b7c8d.0e1f2", ids.recipe, "humidDemand", ids.fogger, "value")],
      in: { humid: 71 },
      out: { humidDemand: 0, currentTask: "" },
    }),
    cardFixture({
      id: ids.fogger,
      category: "control",
      componentId: "mcc-humidity-control",
      component: { outputs: [{ key: "value", label: "Output", dataType: "num", unit: "%" }] },
      title: "Greenhouse 1 Fogger",
      zone: "Greenhouse 1",
      wires: [wire("9d8c7b6a.5f4e3", ids.fogger, "stage1", ids.relays, "relay-k1")],
      in: { value: 0 },
      out: { value: 0, stage1: false },
    }),
    cardFixture({
      id: ids.relays,
      category: "device",
      componentId: "mcd-relay-8",
      component: { mfr: "Microclimates", model: "Relay-8" },
      title: "Greenhouse 1 Relays",
      zone: "Greenhouse 1",
      in: { "relay-k1": false },
      out: { "relay-k1": false },
    }),
  ];
}

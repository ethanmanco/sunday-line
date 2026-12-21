// The "best driving roads in <state>" pages (/best-driving-roads/<state>):
// each state's top driver's roads from public/data/us/states.json, written by
// the pipeline (pipeline/tiles.py state_tops) with every road data release.

import type { Road } from "./types";

export const STATES_PATH = "/best-driving-roads";

export interface StateTop {
  /** How many driver's roads the state has in all. */
  drivers: number;
  /** The best of them by Overall, light (no full line). */
  roads: Road[];
}

export interface StatesFile {
  generated: string;
  states: Record<string, StateTop>;
}

export interface StatePage extends StateTop {
  name: string;
  slug: string;
}

/** Fewer driver's roads than this and a state gets no page (Washington, DC has one). */
export const MIN_STATE_ROADS = 10;

/** "New Mexico" -> "new-mexico". */
export function stateSlug(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Every state with a page, A to Z. */
export function statePages(file: StatesFile): StatePage[] {
  return Object.entries(file.states)
    .filter(([, s]) => s.drivers >= MIN_STATE_ROADS && s.roads.length > 0)
    .map(([name, s]) => ({ name, slug: stateSlug(name), ...s }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function stateBySlug(file: StatesFile, slug: string): StatePage | null {
  return statePages(file).find((s) => s.slug === slug) ?? null;
}

export function statePath(s: Pick<StatePage, "slug">): string {
  return `${STATES_PATH}/${s.slug}`;
}

export const stateTitle = (name: string): string => `Best driving and motorcycle roads in ${name}`;

/** "1,234". */
export const countText = (n: number): string => n.toLocaleString("en-US");

/** The search and share description: what's on the page and the best few roads. */
export function stateDescription(s: StatePage): string {
  const top = s.roads.slice(0, 3).map((r) => r.name);
  return (
    `The ${s.roads.length} best of ${countText(s.drivers)} rated driving and motorcycle roads in ${s.name}` +
    (top.length ? `, led by ${listText(top)}` : "") +
    ". Scores, length, and speed limits for each."
  );
}

/** "a", "a and b", "a, b, and c". */
export function listText(items: string[]): string {
  if (items.length <= 2) return items.join(" and ");
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

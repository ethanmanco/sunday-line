import { describe, expect, it } from "vitest";
import { lunarNear, nightDate, nightOf, phaseNear, skyNext, skyNights, skyTonight, solarAt, sunMoon, townLight, type LL } from "../sky";

const at = (s: string) => Date.parse(s);
const near = (ms: number, s: string, minutes: number) => expect(Math.abs(ms - at(s)) / 60000, `${new Date(ms).toISOString()} is near ${s}`).toBeLessThan(minutes);
const DALLAS: LL = [-96.8, 32.78], SHREVEPORT: LL = [-93.75, 32.52], TZ = "America/Chicago";

describe("where the moon is", () => {
  it("matches the worked example in the book", () => {
    const { moon } = sunMoon(at("1992-04-12T00:00:00Z") - 70_000);
    expect(moon.lon).toBeCloseTo(133.1627, 2);
    expect(moon.lat).toBeCloseTo(-3.2291, 2);
    expect(Math.abs(moon.km - 368409.7)).toBeLessThan(40);
  });
  it("is new and full when the Naval Observatory says", () => {
    near(phaseNear(at("2027-01-20T00:00:00Z"), 180), "2027-01-22T12:17:00Z", 3);
    near(phaseNear(at("2027-02-22T00:00:00Z"), 180), "2027-02-20T23:23:00Z", 3);
    near(phaseNear(at("2027-01-05T00:00:00Z"), 0), "2027-01-07T20:24:00Z", 3);
    near(phaseNear(at("2027-03-10T00:00:00Z"), 0), "2027-03-08T09:29:00Z", 3);
  });
});

describe("eclipses", () => {
  it("finds the one over Dallas in April 2024, total there and not in Shreveport", () => {
    const e = solarAt(phaseNear(at("2024-04-08T18:00:00Z"), 0), DALLAS)!;
    expect(e.kind).toBe("solar-total");
    near(e.when, "2024-04-08T18:42:40Z", 2);
    near(e.start, "2024-04-08T17:23:20Z", 2);
    near(e.end, "2024-04-08T20:02:40Z", 2);
    const s = solarAt(phaseNear(at("2024-04-08T18:00:00Z"), 0), SHREVEPORT)!;
    expect(s.kind).toBe("solar");
    expect(s.deep).toBeGreaterThan(0.9);
  });
  it("finds the ring over Albuquerque in October 2023", () => {
    const e = solarAt(phaseNear(at("2023-10-14T17:00:00Z"), 0), [-106.65, 35.08])!;
    expect(e.kind).toBe("solar-ring");
    near(e.when, "2023-10-14T16:36:50Z", 2);
  });
  it("finds the moon's, and when it's all in shadow", () => {
    const e = lunarNear(phaseNear(at("2025-03-14T06:00:00Z"), 180))!;
    near(e.start, "2025-03-14T05:09:00Z", 3);
    near(e.totalFrom, "2025-03-14T06:26:00Z", 3);
    near(e.totalTo, "2025-03-14T07:31:00Z", 3);
    near(e.end, "2025-03-14T08:48:00Z", 3);
    expect(lunarNear(phaseNear(at("2027-01-22T06:00:00Z"), 180))).toBeNull();
  });
});

describe("tonight", () => {
  it("counts the small hours as the night before", () => {
    const noon = nightOf(at("2027-01-04T09:00:00Z"), -93.75);
    expect(nightDate(noon, -93.75)).toBe("2027-01-03");
    expect(nightDate(nightOf(at("2027-01-04T20:00:00Z"), -93.75), -93.75)).toBe("2027-01-04");
  });
  it("has the big showers on one night each, the right one", () => {
    const nights = (year: number, name: string) => {
      const out: string[] = [];
      for (let d = 0; d < 365; d++) {
        const now = Date.UTC(year, 0, 1 + d, 24);
        if (skyTonight(now, SHREVEPORT, [], TZ).some((e) => e.name.startsWith(name))) out.push(nightDate(nightOf(now, SHREVEPORT[0]), SHREVEPORT[0]).slice(5));
      }
      return out;
    };
    expect(["Quadrantid", "Lyrid", "Eta Aquariid", "Perseid", "Orionid", "Geminid"].map((n) => nights(2027, n))).toMatchInlineSnapshot(`
      [
        [
          "01-03",
        ],
        [
          "04-22",
        ],
        [
          "05-05",
        ],
        [
          "08-12",
        ],
        [
          "10-21",
        ],
        [
          "12-13",
        ],
      ]
    `);
    expect(["Quadrantid", "Perseid", "Geminid"].map((n) => nights(2028, n))).toMatchInlineSnapshot(`
      [
        [
          "01-03",
        ],
        [
          "08-11",
        ],
        [
          "12-13",
        ],
      ]
    `);
  }, 60_000);
  it("says what the card needs", () => {
    expect(skyTonight(at("2027-01-04T00:00:00Z"), SHREVEPORT, [], TZ)).toMatchInlineSnapshot(`
      [
        {
          "facts": [
            [
              "Best time",
              "3 AM to dawn",
            ],
            [
              "Look",
              "Northeast",
            ],
            [
              "Moon",
              "Thin, so a dark sky",
            ],
          ],
          "from": 1799054700000,
          "kind": "meteor",
          "name": "Quadrantid meteor shower",
          "note": "Away from town lights you'll see the most.",
          "rank": 44,
          "short": "Meteor shower tonight",
          "since": 1799000100000,
          "to": 1799064900000,
        },
      ]
    `);
    expect(skyTonight(at("2025-03-14T02:00:00Z"), SHREVEPORT, [], TZ)).toMatchInlineSnapshot(`
      [
        {
          "facts": [
            [
              "Starts",
              "12:11 AM",
            ],
            [
              "All red",
              "1:27 AM to 2:31 AM",
            ],
            [
              "Look",
              "South",
            ],
          ],
          "from": 1741929101711.2349,
          "kind": "lunar-total",
          "name": "Total lunar eclipse",
          "note": "Safe to look at, and easy to see even in town.",
          "rank": 70,
          "short": "Lunar eclipse tonight",
          "since": 1741889700000,
          "to": 1741942121711.2349,
        },
        {
          "facts": [
            [
              "Rises",
              "About 7:05 PM",
            ],
            [
              "Look",
              "East",
            ],
          ],
          "from": 1741910700000,
          "kind": "moon",
          "name": "Full moon",
          "note": "It looks its biggest just as it comes up.",
          "rank": 10,
          "short": "Full moon tonight",
          "since": 1741889700000,
          "to": 1741955100000,
        },
      ]
    `);
    expect(skyTonight(at("2024-04-08T01:00:00Z"), DALLAS, [], TZ)).toMatchInlineSnapshot(`
      [
        {
          "facts": [
            [
              "Starts",
              "12:24 PM",
            ],
            [
              "Deepest",
              "1:43 PM",
            ],
            [
              "Ends",
              "3:02 PM",
            ],
            [
              "Sun covered",
              "100% across",
            ],
          ],
          "from": 1712597040922.872,
          "kind": "solar-total",
          "name": "Total solar eclipse",
          "note": "Never look without eclipse glasses. Sunglasses don't protect your eyes.",
          "rank": 100,
          "short": "Solar eclipse tomorrow",
          "since": 1712514432000,
          "to": 1712606520922.872,
        },
      ]
    `);
    expect(skyTonight(at("2024-04-08T14:00:00Z"), DALLAS, [], TZ).map((e) => e.short)).toEqual(["Solar eclipse today"]);
    expect(skyTonight(at("2024-04-08T21:00:00Z"), DALLAS, [], TZ)).toEqual([]);
  });
  it("knows the biggest and harvest moons, and only the night they're full", () => {
    const kinds = (s: string) => skyTonight(at(s), SHREVEPORT, [], TZ).map((e) => e.kind);
    expect(kinds("2026-12-24T01:00:00Z")).toEqual(["supermoon"]);
    expect(kinds("2026-12-25T01:00:00Z")).toEqual([]);
    expect(kinds("2027-01-23T01:00:00Z")).toEqual([]);
    expect(kinds("2027-01-22T01:00:00Z")).toEqual(["supermoon"]);
    expect(kinds("2027-04-21T01:00:00Z")).toEqual(["moon"]);
    expect(kinds("2027-09-16T01:00:00Z")).toEqual(["harvest"]);
  });
  it("shows northern lights only where a storm reaches", () => {
    const storm = (kp: number): [number, number][] => [[at("2027-01-10T03:00:00Z"), kp]];
    const seen = (p: LL, kp: number) => skyTonight(at("2027-01-10T02:00:00Z"), p, storm(kp), TZ).some((e) => e.kind === "aurora");
    const FARGO: LL = [-96.8, 46.9], FAIRBANKS: LL = [-147.7, 64.8];
    expect([seen(FARGO, 3), seen(FARGO, 6), seen(SHREVEPORT, 8), seen(FAIRBANKS, 4), seen(FAIRBANKS, 2)]).toEqual([false, true, false, true, false]);
    // Never dark in an Alaska summer.
    expect(skyTonight(at("2027-06-20T08:00:00Z"), FAIRBANKS, [[at("2027-06-20T06:00:00Z"), 8]], TZ)).toEqual([]);
  });
  it("says what's next", () => {
    const n = skyNext(at("2026-12-25T06:00:00Z"), SHREVEPORT)!;
    expect([n.name, nightDate(n.at, SHREVEPORT[0])]).toEqual(["Quadrantid meteor shower", "2027-01-03"]);
    const m = skyNext(at("2027-01-04T02:00:00Z"), SHREVEPORT)!;
    expect([m.name, nightDate(m.at, SHREVEPORT[0])]).toEqual(["biggest full moon of the year", "2027-01-21"]);
  });
});

describe("town light", () => {
  it("is brighter near a big town", () => {
    const towns: [string, string, number, number, number][] = [["Big", "TX", -96.8, 32.8, 1_300_000], ["Small", "TX", -98, 32.8, 2_000]];
    expect(townLight([-96.6, 32.8], towns)).toBeGreaterThan(20 * townLight([-97.9, 32.6], towns));
  });
});

describe("the loading screen's list", () => {
  it("has the rarest thing on each night there is one", () => {
    expect(skyNights(at("2026-12-25T06:00:00Z"), 130)).toMatchInlineSnapshot(`
      {
        "2027-01-03": "meteor",
        "2027-01-21": "supermoon",
        "2027-02-20": "moon",
        "2027-03-21": "moon",
        "2027-04-20": "moon",
        "2027-04-22": "meteor",
      }
    `);
  });
});

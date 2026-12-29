import { describe, expect, it } from "vitest";
import { alertWhen, drivingAlerts, placesAsk, placesIn } from "../roadWeather";

const now = Date.parse("2026-12-24T20:00:00-06:00");
const alert = (event: string, more = {}) => ({ properties: { event, severity: "Moderate", status: "Actual", messageType: "Alert", onset: "2026-12-24T18:00:00-06:00", ends: "2026-12-25T16:00:00-06:00", expires: null, ...more } });

describe("drivingAlerts", () => {
  it("keeps what matters on a drive", () => {
    const names = ["Winter Storm Warning", "Flood Watch", "Heat Advisory", "Freeze Warning", "Frost Advisory", "Rip Current Statement", "Air Quality Alert", "Dense Fog Advisory", "Gale Warning", "Wind Chill Advisory", "Red Flag Warning", "Freezing Fog Advisory", "Coastal Flood Advisory"];
    expect(drivingAlerts([names.map((n) => alert(n))], now).map((a) => a.event)).toEqual(["Dense Fog Advisory", "Flood Watch", "Freezing Fog Advisory", "Winter Storm Warning"]);
  });
  it("is one of each, over every road it covers, the worst first", () => {
    const got = drivingAlerts([[alert("Wind Advisory")], null, [alert("Wind Advisory", { onset: "2026-12-24T12:00:00-06:00", ends: "2026-12-26T06:00:00-06:00" }), alert("Flash Flood Warning", { severity: "Severe" })]], now);
    expect(got.map((a) => [a.event, a.at])).toEqual([["Flash Flood Warning", [2]], ["Wind Advisory", [0, 2]]]);
    expect(got[1]).toMatchObject({ from: "2026-12-24T12:00:00-06:00", until: "2026-12-26T06:00:00-06:00" });
  });
  it("drops ones that are over, canceled, or a drill", () => {
    expect(drivingAlerts([[alert("Flood Warning", { ends: "2026-12-24T19:00:00-06:00" }), alert("Snow Squall Warning", { messageType: "Cancel" }), alert("Tornado Warning", { status: "Exercise" })]], now)).toEqual([]);
  });
});

describe("alertWhen", () => {
  it("is on the place's own clock", () => {
    expect(alertWhen({ from: "2026-12-24T18:00:00-06:00", until: "2026-12-25T16:00:00-06:00" }, now)).toBe("Until Fri 4 PM");
    expect(alertWhen({ from: "2026-12-25T18:30:00-08:00", until: "2026-12-26T00:00:00-08:00" }, now)).toBe("Fri 6:30 PM to Sat 12 AM");
    expect(alertWhen({ from: null, until: null }, now)).toBe("Now");
  });
});

describe("places", () => {
  it("rounds for asking, and reads only that back", () => {
    const at = placesAsk([[-92.1234, 35.9412], [-158.004, 21.5]]);
    expect(at).toBe("35.94,-92.12;21.50,-158.00");
    expect(placesIn(at)).toEqual([[35.94, -92.12], [21.5, -158]]);
    for (const bad of [null, "", "1,2", "48.85,2.35", "35.94,-92.12;x", "35.94123,-92.12", "99.00,-92.12", Array(21).fill("35.94,-92.12").join(";")]) expect(placesIn(bad)).toBeNull();
  });
});

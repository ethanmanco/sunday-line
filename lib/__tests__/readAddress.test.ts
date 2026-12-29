import { describe, expect, it } from "vitest";
import file from "../../public/data/places.json";
import { norm, type Places } from "../places";
import { readAddress } from "../roadSearch";

const places = { ...file, norm: file.places.map((p) => norm(p[0] as string)) } as unknown as Places;
const read = (s: string) => {
  const a = readAddress(s, places);
  return a && [a.number, a.street, norm(a.town), a.st, a.where];
};

describe("a street address in the search", () => {
  it("is read the same with or without commas, ZIP code, apartment or country", () => {
    const want = ["505", "travis st", "shreveport", "LA", true];
    for (const s of [
      "505 Travis St, Shreveport, LA", "505 travis st shreveport la", "505 Travis Street Shreveport, LA", "505 Travis St, Shreveport LA 71101",
      "505 Travis St, Shreveport, LA 71101, USA", "505 Travis St Apt 2, Shreveport, LA 71101-1234", "505 Travis St #2B Shreveport Louisiana",
      "505 N Travis St, Shreveport, Louisiana, United States",
    ]) expect(read(s), s).toEqual(want);
  });

  it("finds the town after a road number, a direction or a street with no kind", () => {
    expect(read("4500 Hwy 80 E Haughton LA")).toEqual(["4500", "hwy 80", "haughton", "LA", true]);
    expect(read("4500 Highway 80 Haughton")).toEqual(["4500", "hwy 80", "haughton", null, true]);
    expect(read("100 Broadway Nashville TN")).toEqual(["100", "broadway", "nashville", "TN", true]);
    expect(read("1234 Moon Lake Rd Bossier City")).toEqual(["1234", "moon lake rd", "bossier city", null, true]);
  });

  it("without a town, is just the street", () => {
    expect(read("1234 Moon Lake Rd")).toEqual(["1234", "moon lake rd", "", null, false]);
    expect(read("12 Oak Ct")).toEqual(["12", "oak ct", "", null, false]);
    expect(read("12 Old Virginia")).toEqual(["12", "old virginia", "", null, false]);
    expect(read("33 Mile Loop Road")).toEqual(["33", "mile loop rd", "", null, false]);
    expect(read("99 County Road 12345")).toEqual(["99", "cr 12345", "", null, false]);
    expect(read("1234 Moon Lake Rd 71111")).toEqual(["1234", "moon lake rd", "", null, true]);
  });

  it("leaves everything else alone", () => {
    for (const s of ["Shreveport, LA", "tail of the dragon", "129", "31422 Road", "12 oa", "US 129"]) expect(read(s), s).toBeNull();
  });
});

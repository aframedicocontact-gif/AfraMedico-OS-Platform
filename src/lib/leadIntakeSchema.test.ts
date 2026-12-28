import { describe, expect, it } from "vitest";
import { getCountryOptionByName } from "../data/countryDataset";
import { followCountry } from "./leadIntakeSchema";

function typeCountries(names: string[], start = "") {
  let code = start;
  let previous = "";
  for (const name of names) {
    code = followCountry(code, getCountryOptionByName(previous)?.callingCode, getCountryOptionByName(name)?.callingCode);
    previous = name;
  }
  return code;
}

describe("followCountry", () => {
  it("sets the code from the chosen country and updates it when the country changes", () => {
    expect(typeCountries(["Pakistan"])).toBe("+92");
    expect(typeCountries(["Pakistan", "Kenya"])).toBe("+254");
  });

  it("does not keep the code of a country name typed on the way to another", () => {
    expect(typeCountries(["Nige", "Niger", "Nigeri", "Nigeria"])).toBe("+234");
  });

  it("keeps a code the user typed", () => {
    expect(typeCountries(["Pakistan", "Kenya"], "+44")).toBe("+44");
  });
});

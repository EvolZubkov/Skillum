/**
 * @module tests/config-difference-colors
 * @description PRD-56 FR-07: the two colours of the difference matrices come from the settings file
 * of the installation; a value that is not a colour is not accepted.
 */
import { describe, expect, it } from "vitest";

import { shape } from "../server/config";

const colorsOf = (differenceColors: unknown) => shape({ analytics: { differenceColors } }).analytics.differenceColors;

describe("config.analytics.differenceColors", () => {
  it("is teal and ochre when nothing is set", () => {
    expect(shape({}).analytics.differenceColors).toEqual({ higher: "#0891B2", lower: "#C98A1B" });
  });

  it("takes the colours of the installation", () => {
    expect(colorsOf({ higher: "#123456", lower: " #abc " })).toEqual({ higher: "#123456", lower: "#abc" });
  });

  it("refuses what is not a hex colour, each field on its own", () => {
    expect(colorsOf({ higher: "red; background: url(x)", lower: "#654321" }))
      .toEqual({ higher: "#0891B2", lower: "#654321" });
    expect(colorsOf({ higher: 5, lower: "#12345" })).toEqual({ higher: "#0891B2", lower: "#C98A1B" });
    expect(colorsOf("teal")).toEqual({ higher: "#0891B2", lower: "#C98A1B" });
  });
});

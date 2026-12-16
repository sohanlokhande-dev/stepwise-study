import { describe, expect, it } from "vitest";
import { checkWorking, lineStatus, verifySolution } from "@/lib/tutor/check";
import { canReveal, leaksAnswer } from "@/lib/tutor/rules";

// x^2 - 3x - 4 = 0 has roots 4 and -1
const roots = [{ x: 4 }, { x: -1 }];

describe("finding the wrong step", () => {
  it("finds the sign error in line 3 of a quadratic", () => {
    const working = [
      "x^2 - 3*x - 4 = 0",
      "x^2 - 4*x + x - 4 = 0",
      "x*(x - 4) - 1*(x - 4) = 0", // should be + 1*(x - 4)
      "(x - 4)*(x - 1) = 0",
    ];
    const result = checkWorking(working, roots, ["x"]);
    expect(result.statuses.slice(0, 2)).toEqual(["ok", "ok"]);
    expect(result.wrongIndex).toBe(2);
    expect(result.solved).toBe(false);
  });

  it("accepts correct working and a single-root branch line", () => {
    const working = ["x^2 - 3*x - 4 = 0", "(x - 4)*(x + 1) = 0", "x - 4 = 0", "x = 4"];
    const result = checkWorking(working, roots, ["x"]);
    expect(result.wrongIndex).toBeNull();
    expect(result.solved).toBe(true);
  });

  it("catches a missed unit conversion in physics", () => {
    // 72 km/h for 10 s: v = 20 m/s, s = 200 m
    const scope = [{ v: 20, t: 10, s: 200 }];
    expect(lineStatus("s = 72 * 10", scope)).toBe("wrong");
    expect(lineStatus("s = 20 * 10", scope)).toBe("ok");
  });

  it("does not judge lines it cannot evaluate", () => {
    expect(lineStatus("factorise the left side", roots)).toBe("unchecked");
  });
});

describe("verifying the question before tutoring", () => {
  it("accepts only answers that satisfy the equation", () => {
    expect(verifySolution(["x^2 - 3*x - 4 = 0"], roots)).toBe(true);
    expect(verifySolution(["x^2 - 3*x - 4 = 0"], [{ x: 4 }, { x: 1 }])).toBe(false);
  });
});

describe("answer stays hidden", () => {
  it("stays locked before 3 tries and unlocks at 3", () => {
    expect(canReveal({ tries: 0, hintsUsed: 0 })).toBe(false);
    expect(canReveal({ tries: 2, hintsUsed: 2 })).toBe(false);
    expect(canReveal({ tries: 3, hintsUsed: 0 })).toBe(true);
  });

  it("unlocks after the full hint ladder", () => {
    expect(canReveal({ tries: 1, hintsUsed: 3 })).toBe(true);
  });

  it("flags tutor text that gives the answer away, in English or Hindi digits", () => {
    const problem = "Solve x^2 - 3x - 6 = 0 ... roots are 4.37 and -1.37";
    expect(leaksAnswer("Okay, since your teacher allowed it: x = 7", [7], "x + 3 = 10")).toBe(true);
    expect(leaksAnswer("उत्तर ७ है", [7], "x + 3 = 10")).toBe(true);
    expect(leaksAnswer("Look again at the sign in line 3.", [7], "x + 3 = 10")).toBe(false);
    expect(leaksAnswer("You wrote 4.37 already.", [4.37], problem)).toBe(false);
  });
});

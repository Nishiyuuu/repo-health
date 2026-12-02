import { describe, it, expect } from "vitest";
import { add } from "../src/hello.js";

describe("add function", () => {
  it("should return the sum of two numbers", () => {
    const result = add(2, 3);
    expect(result).toBe(5);
  });

  it("should return a negative number when adding two negative numbers", () => {
    const result = add(-2, -3);
    expect(result).toBe(-5);
  });

  it("should return the other number when one of them is zero", () => {
    const result = add(0, 5);
    expect(result).toBe(5);
  });
});

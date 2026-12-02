import { describe, expect, it } from "vitest";
import {
  UPDATE_COOLDOWN_MS,
  MAX_DEFER_MS,
  canStartUpdateFlow,
  isEditingElement,
  isUpdateCooldownActive,
  parseLastUpdatedAt,
  shouldContinueDeferring,
} from "../src/lib/pwaUpdate";

const el = (tagName: string, isContentEditable = false) =>
  ({ tagName, isContentEditable }) as unknown as Element;

describe("isUpdateCooldownActive", () => {
  it("is false when never updated", () => {
    expect(isUpdateCooldownActive(null, 1000)).toBe(false);
  });
  it("is true inside the window and false at/after the boundary", () => {
    expect(isUpdateCooldownActive(1000, 1000)).toBe(true);
    expect(isUpdateCooldownActive(1000, 1000 + UPDATE_COOLDOWN_MS - 1)).toBe(true);
    expect(isUpdateCooldownActive(1000, 1000 + UPDATE_COOLDOWN_MS)).toBe(false);
  });
  it("ignores a future timestamp (clock rewind) so cooldown cannot stick forever", () => {
    expect(isUpdateCooldownActive(5000, 1000)).toBe(false);
  });
});

describe("isEditingElement", () => {
  it("detects inputs, textareas, selects and contentEditable", () => {
    expect(isEditingElement(el("INPUT"))).toBe(true);
    expect(isEditingElement(el("TEXTAREA"))).toBe(true);
    expect(isEditingElement(el("SELECT"))).toBe(true);
    expect(isEditingElement(el("DIV", true))).toBe(true);
  });
  it("is false for null and non-editable elements", () => {
    expect(isEditingElement(null)).toBe(false);
    expect(isEditingElement(el("BUTTON"))).toBe(false);
  });
});

describe("shouldContinueDeferring", () => {
  it("defers while editing under the max", () => {
    expect(shouldContinueDeferring(el("INPUT"), 0)).toBe(true);
    expect(shouldContinueDeferring(el("INPUT"), MAX_DEFER_MS - 1)).toBe(true);
  });
  it("forces progress once max defer is reached", () => {
    expect(shouldContinueDeferring(el("INPUT"), MAX_DEFER_MS)).toBe(false);
  });
  it("does not defer when not editing", () => {
    expect(shouldContinueDeferring(el("BUTTON"), 0)).toBe(false);
  });
});

describe("canStartUpdateFlow / parseLastUpdatedAt", () => {
  it("blocks a second flow while applying", () => {
    expect(canStartUpdateFlow(false)).toBe(true);
    expect(canStartUpdateFlow(true)).toBe(false);
  });
  it("parses stored values defensively", () => {
    expect(parseLastUpdatedAt(null)).toBeNull();
    expect(parseLastUpdatedAt("")).toBeNull();
    expect(parseLastUpdatedAt("abc")).toBeNull();
    expect(parseLastUpdatedAt("123")).toBe(123);
  });
});

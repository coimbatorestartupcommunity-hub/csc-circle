import { expect, it } from "vitest";
import { greetingName } from "@/lib/greeting-name";

it.each([
  ["S Vikash", "Vikash"],
  ["Vikash Saravanan", "Vikash"],
  ["A.R. Rahman", "Rahman"],
  ["S. Priya", "Priya"],
  ["Jo Mathew", "Jo"],
  ["S", "S"],
  ["", "there"],
])("greets %s as %s", (name, expected) => expect(greetingName(name)).toBe(expected));

import { describe, expect, it } from "vitest";
import { resolveAccountFlowRole } from "./account-roles";

describe("resolveAccountFlowRole", () => {
  it("honors explicit flowRole overrides over account type or name", () => {
    expect(
      resolveAccountFlowRole({
        type: "checking",
        name: "My New Cushion Bank Account",
        flowRole: "cushion",
      })
    ).toBe("cushion");

    expect(
      resolveAccountFlowRole({
        type: "investment",
        name: "Brokerage",
        flowRole: "excluded",
      })
    ).toBe("excluded");

    expect(
      resolveAccountFlowRole({
        type: "savings",
        name: "Emergency Vault",
        flowRole: "operating",
      })
    ).toBe("operating");
  });

  it("infers sensible defaults when flowRole is unset", () => {
    expect(
      resolveAccountFlowRole({
        type: "investment",
        name: "Nordnet Depot",
        flowRole: null,
      })
    ).toBe("investment");

    expect(
      resolveAccountFlowRole({
        type: "checking",
        name: "Revolut Cushion Pocket",
        flowRole: null,
      })
    ).toBe("cushion");

    expect(
      resolveAccountFlowRole({
        type: "checking",
        name: "Danske NemKonto",
        flowRole: null,
      })
    ).toBe("operating");

    expect(
      resolveAccountFlowRole({
        type: "savings",
        name: "General Savings",
      })
    ).toBe("operating");
  });
});

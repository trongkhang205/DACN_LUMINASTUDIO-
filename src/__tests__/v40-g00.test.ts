import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { assertQaContext } from "./support/v40-context.mjs";

const id = "20261224_110512_7a2ef187da";
const qa = {
  id, db: "LuminaV39_QA_" + id,
  uploads: path.resolve("backups", id, "qa-uploads"),
  projectId: "9667d88d-c0db-4b4e-a813-719a88a16d37",
};
describe("V40 QA isolation", () => {
  it("allows a QA-only fixture", () => expect(() => assertQaContext(qa)).not.toThrow());
  it.each([
    { db: "LuminaNovel" }, { db: qa.db + "0" }, { id: "../" },
    { uploads: path.resolve("public/uploads") }, { uploads: qa.uploads + "-other" },
    { projectId: "348ce9d3-e705-4555-ae68-16de7b09b625" },
    { projectId: "77913623-5454-4F11-A7E6-A581D3BA68A6" },
    { projectId: "" }
  ])("blocks before mutation %j", (override) => {
    const write = vi.fn();
    expect(() => { assertQaContext({...qa, ...override}); write(); }).toThrow();
    expect(write).not.toHaveBeenCalled();
  });
});

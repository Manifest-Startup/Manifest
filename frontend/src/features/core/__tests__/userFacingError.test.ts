import { asSentence, userFacingError } from "features/core/userFacingError";

describe("userFacingError", () => {
  const fallback = "Couldn't save. Try again.";

  it("passes through a message written for people, as a sentence", () => {
    expect(userFacingError(new Error("you can only edit your own ideas"), fallback)).toBe(
      "You can only edit your own ideas.",
    );
    expect(userFacingError({ errors: [{ message: "That email is already invited." }] }, fallback)).toBe(
      "That email is already invited.",
    );
  });

  it("replaces technical messages with the fallback", () => {
    for (const raw of [
      "Response not successful: Received status code 500",
      "Failed to fetch",
      "TypeError: Cannot read properties of undefined (reading 'id')",
      "Unexpected token < in JSON at position 0",
    ]) {
      expect(userFacingError(new Error(raw), fallback)).toBe(fallback);
    }
    expect(userFacingError(undefined, fallback)).toBe(fallback);
  });

  it("keeps a reason after 'Failed to …:' and drops a bare one", () => {
    expect(userFacingError(new Error("Failed to delete idea"), fallback)).toBe(fallback);
    expect(userFacingError(new Error("Failed to delete idea: related records prevent deletion"), fallback)).toBe(
      "Related records prevent deletion.",
    );
  });

  it("asSentence capitalises and ends with a full stop once", () => {
    expect(asSentence("role updated")).toBe("Role updated.");
    expect(asSentence("Done!")).toBe("Done!");
  });
});

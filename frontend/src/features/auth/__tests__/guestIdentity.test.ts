import { isGuestEmail, isGuestIdentity, visibleEmail } from "../guestIdentity";

describe("guest identity", () => {
  it("recognises the placeholder guest address and never shows it", () => {
    const placeholder = "guest+6f1e2c4a-1b2c-4d5e-8f90-123456789abc@guest.manifest";
    expect(isGuestEmail(placeholder)).toBe(true);
    expect(isGuestEmail(placeholder.toUpperCase())).toBe(true);
    expect(visibleEmail(placeholder)).toBeNull();
    expect(isGuestIdentity(false, placeholder)).toBe(true);
    expect(isGuestIdentity(true, null)).toBe(true);
  });

  it("keeps real addresses", () => {
    expect(isGuestEmail("founder@example.com")).toBe(false);
    expect(visibleEmail(" founder@example.com ")).toBe("founder@example.com");
    expect(visibleEmail("")).toBeNull();
    expect(isGuestIdentity(false, "founder@example.com")).toBe(false);
  });
});

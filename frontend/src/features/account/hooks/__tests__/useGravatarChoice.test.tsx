import { act, renderHook } from "@testing-library/react";

import { useGravatarChoice } from "../useGravatarChoice";

const HASH = "205e460b479e2e5b48aec07710c08d50";
const LINK = `https://www.gravatar.com/avatar/${HASH}`;

// jest.setup.js stubs @apollo/client/react; hand the hook our own mutation.
const apolloReact = jest.requireMock("@apollo/client/react") as { useMutation: unknown };
const stubbedUseMutation = apolloReact.useMutation;

function mockUpdateAccount(impl: jest.Mock) {
  apolloReact.useMutation = () => [impl, {}];
}

afterEach(() => {
  apolloReact.useMutation = stubbedUseMutation;
});

describe("useGravatarChoice", () => {
  it("saves the Gravatar in place of an uploaded picture and keeps the pasted link on screen", async () => {
    const updateAccount = jest.fn().mockResolvedValue({
      data: { updateAccount: { userId: "u1", email: "a@example.com", gravatarHash: HASH, profilePictureUrl: "" } },
    });
    mockUpdateAccount(updateAccount);
    const { result, rerender } = renderHook(({ saved }) => useGravatarChoice(saved), {
      initialProps: { saved: "" as string | null },
    });

    act(() => result.current.setValue(LINK));
    expect(result.current.dirty).toBe(true);
    await act(async () => {
      await result.current.apply();
    });

    expect(updateAccount).toHaveBeenCalledWith({ variables: { input: { gravatarHash: LINK, profilePictureUrl: "" } } });
    expect(result.current.message).toBe("Your Gravatar is now your profile picture.");
    rerender({ saved: HASH });
    expect(result.current.value).toBe(LINK);
    expect(result.current.dirty).toBe(false);
  });

  it("shows the server's reason when the Gravatar can't be used", async () => {
    mockUpdateAccount(jest.fn().mockRejectedValue(new Error("No Gravatar profile called “nobody”.")));
    const { result } = renderHook(() => useGravatarChoice(""));

    act(() => result.current.setValue("gravatar.com/nobody"));
    await act(async () => {
      await result.current.apply();
    });

    expect(result.current.failed).toBe(true);
    expect(result.current.message).toContain("No Gravatar profile");
    expect(result.current.value).toBe("gravatar.com/nobody");
  });
});

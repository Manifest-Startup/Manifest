import { emailConversationCandidates, findEmailConversation } from "../emailConversation";

// Ids from Open Media's emailConversationId (src/domain/emailNormalization.ts), for the same keys.
test("names a person's and a company's conversation the way Open Media does", () => {
  expect(emailConversationCandidates("Hello@StartupsDecoded.com")).toEqual([
    expect.stringMatching(/^mail-conversation-[0-9a-z]+$/),
    "mail-conversation-1q095x1",
  ]);
  expect(emailConversationCandidates("stephen@stephencollins.tech")[0]).toBe("mail-conversation-l0ozdl");
  expect(emailConversationCandidates("innovation@mail.tulane.edu")[1]).toBe(emailConversationCandidates("x@tulane.edu")[1]);
  expect(emailConversationCandidates("not an address")).toEqual([]);
});

test("picks whichever candidate is in the inbox", () => {
  expect(findEmailConversation("hello@startupsdecoded.com", ["c1", "mail-conversation-1q095x1"])).toBe("mail-conversation-1q095x1");
  expect(findEmailConversation("stephen@stephencollins.tech", ["c1"])).toBeNull();
});

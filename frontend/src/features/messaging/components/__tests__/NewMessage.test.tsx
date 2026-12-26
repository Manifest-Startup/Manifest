import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { MockedProvider } from "@apollo/client/testing/react";

import NewMessage from "../NewMessage";
import { emailConversationCandidates } from "../../utils/emailConversation";
import { EMAIL_PERSON, FIND_PEOPLE_TO_MESSAGE, MESSAGE_PERSON, OPEN_MEDIA_CONTACTS } from "features/core/apollo/queries";
import type { InboxConversation } from "features/core/apollo/operationTypes";

// jest.setup stubs useMutation; these tests need the server's answer.
jest.mock("@apollo/client/react", () => jest.requireActual("@apollo/client/react"));

const contact = (name: string, handle: string | null, email: string | null) => ({ __typename: "MessageContact", id: name, name, handle, email });
const contacts = {
  request: { query: OPEN_MEDIA_CONTACTS },
  result: {
    data: {
      openMediaContacts: [
        contact("Ada Lovelace", "ada", null),
        contact("Alan Phone", null, null),
        contact("Lin Mei", null, "lin@example.com"),
      ],
    },
  },
};
const conversation = (conversationId: string, title: string) =>
  ({ conversationId, title, kind: "chat", preview: "Hi", avatarUrl: null }) as unknown as InboxConversation;

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;
const onBack = jest.fn();
const show = (mocks: unknown[] = [], conversations: InboxConversation[] = [], after: InboxConversation[] = []) =>
  render(
    <MockedProvider mocks={[contacts, ...mocks] as never}>
      <MemoryRouter initialEntries={["/new"]}>
        <Routes>
          <Route
            path="/new"
            element={<NewMessage conversations={conversations} onBack={onBack} onInboxChanged={async () => ({ data: { myInbox: after } })} />}
          />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </MockedProvider>,
  );
const to = () => screen.getByTestId("new-message-to");

it("lists every contact, and starts a chat with the one chosen", async () => {
  show([
    {
      request: { query: MESSAGE_PERSON, variables: { handle: "ada" } },
      result: { data: { messagePerson: { __typename: "Conversation", conversationId: "c9" } } },
    },
  ]);
  const ada = await screen.findByRole("option", { name: /Ada Lovelace/ });
  expect(screen.getByRole("option", { name: /Alan Phone/ })).toBeDisabled();
  expect(screen.getByText("Only a phone number saved")).toBeInTheDocument();
  fireEvent.click(ada);
  await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/messages/c9"));
});

it("says why when a chat can't start", async () => {
  show([{ request: { query: MESSAGE_PERSON, variables: { handle: "ada" } }, error: new Error("Failed to fetch") }]);
  fireEvent.click(await screen.findByRole("option", { name: /Ada Lovelace/ }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Ada Lovelace");
});

it("emails a contact without an account, then opens that conversation", async () => {
  const sent = jest.fn();
  const [id] = emailConversationCandidates("lin@example.com");
  show(
    [
      {
        request: { query: EMAIL_PERSON, variables: (v: Record<string, string>) => (sent(v), true) },
        result: { data: { emailPerson: true } },
      },
    ],
    [],
    [conversation(id!, "Lin Mei")],
  );
  await screen.findByRole("option", { name: /Lin Mei/ });
  fireEvent.change(to(), { target: { value: "lin" } });
  fireEvent.keyDown(to(), { key: "Enter" });
  fireEvent.change(screen.getByTestId("inbox-composer"), { target: { value: "Are you free on Friday?" } });
  fireEvent.click(screen.getByTestId("inbox-send"));
  expect(screen.getByRole("alert")).toHaveTextContent("Add a subject first.");
  fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "Friday" } });
  fireEvent.click(screen.getByTestId("inbox-send"));
  await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent(`/messages/${id}`));
  expect(sent).toHaveBeenCalledWith(
    expect.objectContaining({ email: "lin@example.com", name: "Lin Mei", subject: "Friday", content: "Are you free on Friday?" }),
  );
});

it("finds conversations, people on Open Media and a typed address; arrows and Enter choose", async () => {
  show(
    [
      {
        request: { query: FIND_PEOPLE_TO_MESSAGE, variables: { query: "gra" } },
        result: { data: { findPeopleToMessage: [{ __typename: "MessagePerson", id: "p1", handle: "graham", displayName: "Graham B", avatarUrl: null }] } },
      },
    ],
    [conversation("c1", "Grace Hopper")],
  );
  await screen.findByRole("option", { name: /Ada Lovelace/ });
  fireEvent.change(to(), { target: { value: "gra" } });
  await screen.findByRole("option", { name: /Graham B/ });
  expect(screen.getByRole("option", { name: /Grace Hopper/ })).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(to(), { key: "ArrowDown" });
  expect(screen.getByRole("option", { name: /Graham B/ })).toHaveAttribute("aria-selected", "true");
  fireEvent.keyDown(to(), { key: "ArrowUp" });
  fireEvent.keyDown(to(), { key: "Enter" });
  await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/messages/c1"));
});

it("takes an address that isn't a contact yet", async () => {
  show();
  await screen.findByRole("option", { name: /Ada Lovelace/ });
  fireEvent.change(to(), { target: { value: "new@example.com" } });
  fireEvent.click(screen.getByRole("option", { name: /new@example.com/ }));
  expect(screen.getByLabelText("Subject")).toBeInTheDocument();
});

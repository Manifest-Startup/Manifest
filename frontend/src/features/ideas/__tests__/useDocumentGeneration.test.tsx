import React from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MockedProvider } from "@apollo/client/testing/react";

import { GET_DOCUMENT_GENERATION, GET_IDEA_DOCUMENTS } from "features/core/apollo/queries";
import type { DocumentGeneration } from "features/core/apollo/operationTypes";
import { useDocumentGeneration } from "../hooks/useDocumentGeneration";

const mockQuery = jest.fn();
jest.mock("features/core/apollo/client", () => ({
  client: { query: (options: unknown) => mockQuery(options) },
}));

const ALL = ["business_model_canvas", "pitch_deck", "product_requirements_document", "provisional_patent"];
const run = (overrides: Partial<DocumentGeneration>): DocumentGeneration => ({
  id: "job-1",
  status: "running",
  documentTypes: ALL,
  savedDocuments: [],
  failedDocuments: [],
  errorMessage: null,
  createdAt: "2026-12-26T03:00:00+00:00",
  ...overrides,
});

const open = (...answers: (DocumentGeneration | null)[]) =>
  renderHook(() => useDocumentGeneration("idea-1", true), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <MockedProvider
        mocks={answers.map((documentGeneration) => ({
          request: { query: GET_DOCUMENT_GENERATION, variables: { ideaId: "idea-1" } },
          result: {
            data: {
              documentGeneration: documentGeneration && { __typename: "GenerationJob", ...documentGeneration },
            },
          },
        }))}
      >
        <>{children}</>
      </MockedProvider>
    ),
  });

beforeEach(() => mockQuery.mockReset().mockResolvedValue({ data: {} }));

it("still shows drafting after a reload, because the server knows", async () => {
  const { result } = open(run({ savedDocuments: ["pitch_deck"] }));
  await waitFor(() => expect(result.current.stateFor("provisional_patent", false)?.mode).toBe("initial"));
  // One being replaced stays readable; one that is saved and here is simply shown.
  expect(result.current.stateFor("business_model_canvas", true)?.mode).toBe("refresh");
  expect(result.current.stateFor("pitch_deck", true)).toBeNull();
});

it("fetches a document as soon as it is saved, and never offers Generate meanwhile", async () => {
  let arrive: (value: unknown) => void = () => undefined;
  mockQuery.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  const { result } = open(run({ status: "succeeded", savedDocuments: ALL }));
  await waitFor(() =>
    expect(mockQuery).toHaveBeenCalledWith(
      expect.objectContaining({ query: GET_IDEA_DOCUMENTS, fetchPolicy: "network-only" }),
    ),
  );
  expect(result.current.stateFor("pitch_deck", false)).not.toBeNull();
  await act(async () => arrive({ data: {} }));
  await waitFor(() => expect(result.current.stateFor("pitch_deck", false)).toBeNull());
});

it("says why a document didn't finish, only for the ones that didn't", async () => {
  const { result } = open(
    run({
      status: "failed",
      savedDocuments: ["pitch_deck"],
      failedDocuments: ["provisional_patent"],
      errorMessage: "Your computer isn't answering.",
    }),
  );
  await waitFor(() =>
    expect(result.current.problemFor("provisional_patent")).toBe("Your computer isn't answering."),
  );
  expect(result.current.problemFor("pitch_deck")).toBeNull();
  expect(result.current.stateFor("provisional_patent", false)).toBeNull();
});

it("shows drafting the moment Generate is pressed", async () => {
  const { result } = open(null, run({}));
  await waitFor(() => expect(result.current.stateFor("pitch_deck", false)).toBeNull());
  let begin: (started: boolean) => void = () => undefined;
  act(() => void result.current.track(() => new Promise((resolve) => (begin = resolve))));
  expect(result.current.stateFor("pitch_deck", false)?.mode).toBe("initial");
  await act(async () => begin(true));
  await waitFor(() => expect(result.current.stateFor("pitch_deck", false)?.mode).toBe("initial"));
});

it("doesn't call Generate failed when only the status refresh was lost", async () => {
  const { result } = open(null);
  await waitFor(() => expect(result.current.stateFor("pitch_deck", false)).toBeNull());
  // No second answer is mocked, so the refresh after starting fails.
  await act(async () => expect(await result.current.track(async () => true)).toBe(true));
});

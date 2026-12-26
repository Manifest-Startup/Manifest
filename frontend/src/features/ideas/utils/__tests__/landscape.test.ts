import type { ApolloClient } from "@apollo/client";
import { landscapeVar } from "features/core/apollo/localState";
import { refreshLandscape } from "features/ideas/utils/landscape";

const note = { text: "An app that tells bakeries what to bake", title: "Bake" };

test("an older, slower answer never replaces a newer one", async () => {
  const answers: Array<(value: unknown) => void> = [];
  const query = jest.fn(() => new Promise((resolve) => answers.push(resolve)));
  const client = { query } as unknown as ApolloClient;
  const older = refreshLandscape(client, "i1", note);
  const newer = refreshLandscape(client, "i1", { ...note, title: "Dentists" });
  answers[1]({ data: { ideaLandscape: { query: "new" } } });
  await newer;
  answers[0]({ data: { ideaLandscape: { query: "old" } } });
  await older;
  expect(landscapeVar().i1).toMatchObject({ loading: false, data: { query: "new" } });
  expect(query).toHaveBeenLastCalledWith(expect.objectContaining({ variables: { ...note, title: "Dentists", ideaId: "i1" } }));
});

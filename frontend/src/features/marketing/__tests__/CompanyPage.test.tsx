import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import CompanyPage from "../components/CompanyPage";

jest.mock("@apollo/client/react", () => ({
  ...jest.requireActual("@apollo/client/react"),
  useReactiveVar: () => ({ isLoggedIn: false }),
}));

describe("CompanyPage", () => {
  it("introduces anyfound, Inc. as the parent company of Manifest", () => {
    render(
      <MemoryRouter initialEntries={["/company"]}>
        <CompanyPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "anyfound, Inc." })).toBeInTheDocument();
    expect(screen.getByText(/is the parent company of Manifest/i)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /hello@manifeststartup.com/i }).length).toBeGreaterThan(0);
  });
});

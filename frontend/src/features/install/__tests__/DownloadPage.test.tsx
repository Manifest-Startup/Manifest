import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

import DownloadPage from "../DownloadPage";
import { resetInstallStateForTests } from "../installApp";

const setUserAgent = (ua: string) => Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });
const renderPage = () =>
  render(
    <MemoryRouter>
      <DownloadPage />
    </MemoryRouter>,
  );

describe("DownloadPage", () => {
  beforeEach(() => resetInstallStateForTests());

  it("leads with one install button and shows how when Chrome has no one-click prompt yet", async () => {
    setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36");
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: /Manifest, in its own window/i })).toBeInTheDocument();
    expect(screen.queryByText(/install icon at the right of the address bar/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Install Manifest/i }));
    expect(screen.getByRole("status")).toHaveTextContent(/install icon at the right of the address bar/i);
  });

  it("says Add to Dock in Safari on a Mac", () => {
    setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15");
    renderPage();
    expect(screen.getByRole("button", { name: /Add to Dock/i })).toBeInTheDocument();
  });

  it("offers the iPhone beta on an iPhone", () => {
    setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile Safari/604.1");
    renderPage();
    expect(screen.getByRole("link", { name: /Get the iPhone beta/i })).toHaveAttribute(
      "href",
      expect.stringContaining("testflight.apple.com"),
    );
  });
});

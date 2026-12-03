import React from "react";
import { render, screen } from "@testing-library/react";

import DownloadPage from "../DownloadPage";
import { resetInstallStateForTests } from "../installApp";

const setUserAgent = (ua: string) => Object.defineProperty(window.navigator, "userAgent", { value: ua, configurable: true });

describe("DownloadPage", () => {
  beforeEach(() => resetInstallStateForTests());

  it("explains how to install in Chrome when no one-click prompt is offered yet", () => {
    setUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36");
    render(<DownloadPage />);
    expect(screen.getByRole("heading", { name: /Manifest on your computer and phone/i })).toBeInTheDocument();
    expect(screen.getAllByText(/install icon at the right of the address bar/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Always the newest Manifest/i)).toBeInTheDocument();
  });

  it("offers the iPhone beta on an iPhone", () => {
    setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile Safari/604.1");
    render(<DownloadPage />);
    expect(screen.getByRole("link", { name: /Get the iPhone beta/i })).toHaveAttribute(
      "href",
      expect.stringContaining("testflight.apple.com"),
    );
  });
});

import React from "react";
import { render } from "@testing-library/react";

import AnswerText from "../components/AnswerText";

describe("AnswerText", () => {
  it("renders paragraphs, lists and bold as text, never as HTML", () => {
    const { container } = render(
      <AnswerText text={"Start with **clinics**.\n\n- One\n- Two <img src=x onerror=alert(1)>\n\nThen ask."} />
    );
    expect(container.querySelectorAll("p")).toHaveLength(2);
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("strong")?.textContent).toBe("clinics");
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });
});

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StatCard from "./StatCard";

describe("StatCard tags", () => {
  it("keeps a tagged status on one line and truncates it inside the card", () => {
    render(<StatCard label="Latest status" value="Not started" tag="Not started" />);
    const tag = screen.getByTitle("Not started");
    expect(tag.textContent).toBe("Not started");
    expect(tag.className).toContain("whitespace-nowrap");
    expect(tag.className).toContain("truncate");
    expect(screen.getAllByText("Not started")).toHaveLength(2);
  });
});

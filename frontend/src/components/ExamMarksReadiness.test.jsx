import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ExamMarksReadiness from "./ExamMarksReadiness";

describe("ExamMarksReadiness", () => {
  it("shows complete student and subject mark counts before result calculation", () => {
    render(
      <ExamMarksReadiness
        readiness={{
          eligibleStudents: 32,
          completeStudents: 31,
          marksEntered: 124,
          marksRequired: 128,
        }}
      />,
    );

    expect(screen.getByRole("status").textContent).toContain("Marks entered: 31/32 students");
    expect(screen.getByRole("status").textContent).toContain("(124/128 subject marks)");
  });
});

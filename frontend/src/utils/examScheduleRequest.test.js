import { afterEach, describe, expect, it, vi } from "vitest";
import { requestExamSchedule } from "./examScheduleRequest";

describe("requestExamSchedule", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("aborts and rejects a schedule request that never completes", async () => {
    vi.useFakeTimers();
    let requestOptions;
    const api = {
      get: vi.fn((_url, options) => {
        requestOptions = options;
        return new Promise(() => {});
      }),
    };

    const request = requestExamSchedule(api, "exam-1", 1000);
    const rejection = expect(request).rejects.toThrow("Exam schedule request timed out.");
    await vi.advanceTimersByTimeAsync(1000);

    await rejection;
    expect(requestOptions.signal.aborted).toBe(true);
  });
});

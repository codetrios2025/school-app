export async function requestExamSchedule(api, examId, timeoutMs = 15000, signal) {
  const controller = new AbortController();
  const abortRequest = () => controller.abort();
  let timeoutId;
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", abortRequest, { once: true });
  const timeout = new Promise((resolve, reject) => {
    timeoutId = window.setTimeout(() => {
      controller.abort();
      const error = new Error("Exam schedule request timed out.");
      error.name = "TimeoutError";
      reject(error);
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      api.get(`/exams/${examId}/schedule`, { signal: controller.signal }),
      timeout,
    ]);
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abortRequest);
  }
}

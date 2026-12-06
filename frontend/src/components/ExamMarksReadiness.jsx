export default function ExamMarksReadiness({ readiness }) {
  if (!readiness) return null;
  if (!readiness.eligibleStudents) {
    return <p role="status">No active students are enrolled in this class for the selected year.</p>;
  }
  return (
    <p role="status">
      Marks entered: {readiness.completeStudents}/{readiness.eligibleStudents} students
      {" "}({readiness.marksEntered}/{readiness.marksRequired} subject marks)
    </p>
  );
}

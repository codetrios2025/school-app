const summarizeMarksReadiness = (scheduleIds, eligibleStudentIds, marks) => {
  const scheduleKeys = [...new Set(scheduleIds.map(String))];
  const studentKeys = [...new Set(eligibleStudentIds.map(String))];
  const eligible = new Set(studentKeys);
  const marksByStudent = new Map(studentKeys.map((studentId) => [studentId, new Set()]));

  for (const mark of marks) {
    const studentId = String(mark.studentId?._id || mark.studentId);
    const scheduleId = String(mark.scheduleId?._id || mark.scheduleId);
    if (eligible.has(studentId) && scheduleKeys.includes(scheduleId)) {
      marksByStudent.get(studentId).add(scheduleId);
    }
  }

  const completeStudents = [...marksByStudent.values()]
    .filter((studentMarks) => scheduleKeys.length > 0 && studentMarks.size === scheduleKeys.length)
    .length;
  const marksEntered = [...marksByStudent.values()]
    .reduce((total, studentMarks) => total + studentMarks.size, 0);
  const marksRequired = studentKeys.length * scheduleKeys.length;

  return {
    eligibleStudents: studentKeys.length,
    completeStudents,
    marksEntered,
    marksRequired,
    ready: studentKeys.length > 0 && scheduleKeys.length > 0 && completeStudents === studentKeys.length,
  };
};

module.exports = { summarizeMarksReadiness };

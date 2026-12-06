const currentSchoolAcademicYear = (date = new Date()) => {
  const startYear = date.getUTCMonth() >= 3
    ? date.getUTCFullYear()
    : date.getUTCFullYear() - 1;
  return {
    name: `${startYear}-${String(startYear + 1).slice(-2)}`,
    startDate: new Date(Date.UTC(startYear, 3, 1)),
    endDate: new Date(Date.UTC(startYear + 1, 2, 31, 23, 59, 59, 999)),
  };
};

module.exports = { currentSchoolAcademicYear };

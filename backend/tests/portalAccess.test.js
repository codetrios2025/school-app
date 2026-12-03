const assert = require("node:assert/strict");
const test = require("node:test");
const ParentStudentLink = require("../models/ParentStudentLink");
const Student = require("../models/Student");
const StudentEnrollment = require("../models/StudentEnrollment");
const { getPortalChildren, getPortalStudent } = require("../services/portalAccess");

const parentId = "111111111111111111111111";
const childIds = [
  "222222222222222222222222",
  "333333333333333333333333",
];
const foreignStudentId = "444444444444444444444444";
const schoolId = "555555555555555555555555";
const yearId = "666666666666666666666666";

const query = (value) => ({
  populate() {
    return this;
  },
  lean: async () => value,
});

test("parents can select linked siblings and receive 403 for another student's records", async (t) => {
  const originals = {
    parentLinksFind: ParentStudentLink.find,
    studentFind: Student.find,
    studentExists: Student.exists,
    enrollmentFind: StudentEnrollment.find,
  };
  t.after(() => {
    ParentStudentLink.find = originals.parentLinksFind;
    Student.find = originals.studentFind;
    Student.exists = originals.studentExists;
    StudentEnrollment.find = originals.enrollmentFind;
  });

  const students = childIds.map((id) => ({
    _id: id,
    userId: { _id: `${id.slice(0, 23)}1`, name: "Student", email: "student@example.test" },
    status: "active",
  }));
  ParentStudentLink.find = (filter) => ({
    distinct: async () => {
      assert.equal(String(filter.parentUserId), parentId);
      assert.equal(String(filter.schoolId), schoolId);
      return childIds;
    },
  });
  Student.find = (filter) => query(
    filter._id
      ? students.filter((student) => filter._id.$in.includes(student._id))
      : [],
  );
  Student.exists = async ({ _id }) => String(_id) === foreignStudentId;
  StudentEnrollment.find = () => query(childIds.map((studentId) => ({
    studentId,
    classId: { _id: "777777777777777777777777", className: "Class 1", section: "A" },
    rollNumber: "1",
    status: "enrolled",
  })));

  const req = {
    user: { id: parentId, role: "parent", branchId: schoolId },
    academicYear: { _id: yearId },
  };
  const children = await getPortalChildren(req);
  assert.equal(children.length, 2);
  assert.equal((await getPortalStudent(req, childIds[1])).student._id, childIds[1]);

  await assert.rejects(
    getPortalStudent(req, foreignStudentId),
    (error) => error.status === 403 && /do not have access/.test(error.message),
  );
});

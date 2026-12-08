const CERTIFICATE_TYPES = [
  { key: "transfer", label: "Transfer Certificate", prefix: "TC" },
  { key: "bonafide", label: "Bonafide Certificate", prefix: "BON" },
  { key: "character", label: "Character Certificate", prefix: "CC" },
  { key: "study", label: "Study Certificate", prefix: "SC" },
  { key: "fee", label: "Fee Certificate", prefix: "FC" },
  { key: "dob", label: "Date of Birth Certificate", prefix: "DOB" },
  { key: "migration_no_dues", label: "Migration / No Dues Letter", prefix: "ND" },
];

const CERTIFICATE_VARIABLES = [
  "studentName",
  "parentName",
  "admissionNo",
  "className",
  "academicYear",
  "dob",
  "dateOfAdmission",
  "dateOfLeaving",
  "conduct",
  "reason",
  "issueDate",
  "certificateNo",
  "schoolName",
  "principalName",
  "lastClassStudied",
  "promotionStatus",
  "feePaidUpTo",
  "remarks",
];

const DEFAULT_CERTIFICATE_BODIES = {
  transfer: "This certifies that {studentName}, child of {parentName}, admission number {admissionNo}, studied in {lastClassStudied}. The student is relieved on {dateOfLeaving}. Conduct: {conduct}. Reason: {reason}. Promotion status: {promotionStatus}. Fees paid up to: {feePaidUpTo}. {remarks}",
  bonafide: "This is to certify that {studentName}, child of {parentName}, is a bonafide student of {schoolName} in {className} during the academic year {academicYear}. Date of birth: {dob}.",
  character: "This is to certify that {studentName}, child of {parentName}, studied in {className} at {schoolName}. The student's conduct during the period of study was {conduct}.",
  study: "This is to certify that {studentName}, child of {parentName}, was a student of {schoolName} in {className} during {academicYear}. Date of admission: {dateOfAdmission}.",
  fee: "This is to certify that {studentName}, admission number {admissionNo}, is a student of {schoolName} in {className} for the academic year {academicYear}.",
  dob: "This is to certify that the date of birth of {studentName}, child of {parentName}, as recorded in our register is {dob}.",
  migration_no_dues: "This is to certify that {studentName}, admission number {admissionNo}, studied in {lastClassStudied} at {schoolName}. No dues are recorded as of {issueDate}. Reason: {reason}.",
};

const CERTIFICATE_TYPE_KEYS = CERTIFICATE_TYPES.map(({ key }) => key);

module.exports = {
  CERTIFICATE_TYPES,
  CERTIFICATE_TYPE_KEYS,
  CERTIFICATE_VARIABLES,
  DEFAULT_CERTIFICATE_BODIES,
};

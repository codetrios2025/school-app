import { useCallback, useEffect, useMemo, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { FiArrowRight, FiCheckCircle, FiUsers } from "react-icons/fi";
import API from "../services/api";
import PageHeader from "../components/UI/PageHeader";
import StatCard from "../components/UI/StatCard";
import PremiumDataTable from "../components/UI/PremiumDataTable";
import Card from "../components/UI/Card";
import Select from "../components/UI/Select";
import PrimaryButton from "../components/UI/PrimaryButton";
import SecondaryButton from "../components/UI/SecondaryButton";
import ConfirmPopup from "../components/UI/ConfirmPopup";
import StatusBadge from "../components/UI/StatusBadge";
import { PersonCell } from "../components/UI/tableTemplates";
import { setAcademicYears } from "../features/academicYear/academicYearSlice";
import { notify } from "../utils/toast.jsx";

const classLabel = (schoolClass) => `${schoolClass.className} · ${schoolClass.section}`;

export default function PromotionPage() {
  const dispatch = useDispatch();
  const years = useSelector((state) => state.academicYear.years);
  const [classes, setClasses] = useState([]);
  const [fromYearId, setFromYearId] = useState("");
  const [toYearId, setToYearId] = useState("");
  const [fromClassId, setFromClassId] = useState("");
  const [toClassId, setToClassId] = useState("");
  const [students, setStudents] = useState([]);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState("");
  const [historyYearId, setHistoryYearId] = useState("");
  const [historyClassId, setHistoryClassId] = useState("");

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError("");
    try {
      const response = await API.get("/academic-years/promotions/history", {
        params: {
          ...(historyYearId ? { academicYearId: historyYearId } : {}),
          ...(historyClassId ? { classId: historyClassId } : {}),
        },
      });
      setHistory(response.data.data || []);
    } catch (requestError) {
      setHistoryError(requestError.response?.data?.message || "Unable to load promotion history");
    } finally {
      setHistoryLoading(false);
    }
  }, [historyClassId, historyYearId]);

  useEffect(() => {
    let active = true;
    API.get("/academic-years/promotions/history")
      .then((response) => {
        if (active) setHistory(response.data.data || []);
      })
      .catch((requestError) => {
        if (active) setHistoryError(requestError.response?.data?.message || "Unable to load promotion history");
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    Promise.all([API.get("/academic-years"), API.get("/classes", { params: { page: 1, limit: 100 } })])
      .then(([yearResponse, classResponse]) => {
        if (!active) return;
        const availableYears = yearResponse.data.data || [];
        dispatch(setAcademicYears(availableYears));
        setClasses(classResponse.data.data || []);
        const current = availableYears.find((year) => year.isCurrent);
        const next = availableYears
          .filter((year) => year.status !== "closed" && year._id !== current?._id)
          .sort((left, right) => new Date(left.startDate) - new Date(right.startDate))[0];
        setFromYearId(current?._id || "");
        setToYearId(next?._id || "");
        setError("");
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || "Unable to load years and classes");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [dispatch]);

  const fromYear = years.find((year) => year._id === fromYearId);
  const toYear = years.find((year) => year._id === toYearId);
  const actionCounts = useMemo(() => students.reduce((counts, student) => {
    counts[student.action] = (counts[student.action] || 0) + 1;
    return counts;
  }, { promote: 0, repeat: 0, left: 0 }), [students]);
  const fromClass = classes.find((item) => item._id === fromClassId);
  const toClass = classes.find((item) => item._id === toClassId);

  const loadPreview = async () => {
    if (!fromYearId || !toYearId || !fromClassId || !toClassId) {
      notify.error("Select the source and destination year, class, and section");
      return;
    }
    if (fromYearId === toYearId) {
      notify.error("Choose two different academic years");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await API.get("/academic-years/promotions/preview", {
        params: { fromYearId, fromClassId, toYearId, toClassId },
      });
      setStudents((response.data.data || []).map((student) => ({
        ...student,
        action: "promote",
        repeatToClassId: fromClassId,
      })));
      setResult(null);
      setStep(2);
    } catch (requestError) {
      const message = requestError.response?.data?.message || "Unable to load students for promotion";
      setError(message);
      notify.error(message);
    } finally {
      setBusy(false);
    }
  };

  const updateStudentAction = (studentId, action) => {
    setStudents((current) => current.map((student) => (
      student.studentId === studentId ? {
        ...student,
        action,
        ...(action === "repeat" && !student.repeatToClassId
          ? { repeatToClassId: fromClassId }
          : {}),
      } : student
    )));
  };
  const updateStudentRepeatClass = (studentId, repeatToClassId) => {
    setStudents((current) => current.map((student) => (
      student.studentId === studentId ? { ...student, repeatToClassId } : student
    )));
  };
  const promoteAll = () => setStudents((current) => current.map((student) => ({ ...student, action: "promote" })));
  const runPromotion = async () => {
    setBusy(true);
    try {
      const response = await notify.promise(
        API.post("/academic-years/promotions", {
          fromYearId,
          fromClassId,
          toYearId,
          toClassId,
          decisions: students.map(({ studentId, action, repeatToClassId }) => ({
            studentId,
            action,
            ...(action === "repeat" ? { toClassId: repeatToClassId } : {}),
          })),
        }),
        {
          loading: "Processing student promotions...",
          success: "Promotion process completed",
          error: (requestError) => requestError.response?.data?.message || "Unable to complete promotion",
        },
      );
      setResult(response.data.data);
      setConfirmOpen(false);
    } catch {
      return;
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    {
      field: "name",
      header: "Student",
      body: (student) => <PersonCell name={student.name} subtext={student.admissionNo || "Admission number not set"} />,
      style: { minWidth: "16rem" },
    },
    { field: "rollNumber", header: "Roll no.", style: { minWidth: "8rem" } },
    {
      field: "action",
      header: "Promotion action",
      body: (student) => (
        <div className="space-y-2">
          <Select
            aria-label={`Promotion action for ${student.name}`}
            value={student.action}
            disabled={Boolean(result)}
            onChange={(event) => updateStudentAction(student.studentId, event.target.value)}
          >
            <option value="promote">Promote</option>
            <option value="repeat">Repeat</option>
            <option value="left">Left school</option>
          </Select>
          {student.action === "repeat" && (
            <Select
              aria-label={`Repeat section for ${student.name}`}
              value={student.repeatToClassId || fromClassId}
              disabled={Boolean(result)}
              onChange={(event) => updateStudentRepeatClass(student.studentId, event.target.value)}
            >
              {classes
                .filter((schoolClass) => schoolClass.className === fromClass?.className)
                .map((schoolClass) => (
                  <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>
                ))}
            </Select>
          )}
        </div>
      ),
      style: { minWidth: "15rem" },
    },
  ];

  return (
    <section className="min-h-full animate-fade-in space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Student Promotion"
        subtitle="Review student decisions and carry enrollments into the next academic year."
        breadcrumbs={[{ label: "Dashboard", to: "/dashboard" }, { label: "Academic Years", to: "/academic-years" }, "Student Promotion"]}
        actions={<StatusBadge tone="info">Step {step} of 3</StatusBadge>}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard label="Students in source class" value={students.length} icon={<FiUsers />} loading={loading || busy} />
        <StatCard label="Marked to promote" value={actionCounts.promote} icon={<FiArrowRight />} loading={loading || busy} />
        <StatCard label="Repeat or leave" value={actionCounts.repeat + actionCounts.left} icon={<FiCheckCircle />} loading={loading || busy} />
      </div>

      <Card className="p-5">
        <ol className="grid gap-3 sm:grid-cols-3">
          {["Choose years and class", "Review student decisions", "Confirm and results"].map((label, index) => (
            <li key={label} aria-current={step === index + 1 ? "step" : undefined} className={`flex items-center gap-3 rounded-control border p-3 text-sm font-semibold ${step === index + 1 ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-text)]" : "border-[var(--color-border)] text-muted"}`}>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--color-card)] tabular-nums">{index + 1}</span>
              {label}
            </li>
          ))}
        </ol>
      </Card>

      {step === 1 && (
        <Card className="grid gap-4 p-5 sm:grid-cols-2 xl:grid-cols-4">
          <Select label="From academic year *" required value={fromYearId} disabled={loading} onChange={(event) => setFromYearId(event.target.value)}>
            <option value="">Select source year</option>
            {years.filter((year) => year.status !== "closed").map((year) => <option key={year._id} value={year._id}>{year.name}{year.isCurrent ? " · Current" : ""}</option>)}
          </Select>
          <Select label="From class and section *" required value={fromClassId} disabled={loading} onChange={(event) => setFromClassId(event.target.value)}>
            <option value="">Select source class</option>
            {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
          </Select>
          <Select label="To academic year *" required value={toYearId} disabled={loading} onChange={(event) => setToYearId(event.target.value)}>
            <option value="">Select destination year</option>
            {years.filter((year) => year.status !== "closed").map((year) => <option key={year._id} value={year._id}>{year.name}</option>)}
          </Select>
          <Select label="To class and section *" required value={toClassId} disabled={loading} onChange={(event) => setToClassId(event.target.value)}>
            <option value="">Select destination class</option>
            {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
          </Select>
          {error && <p role="alert" className="text-sm text-danger sm:col-span-2 xl:col-span-4">{error}</p>}
          <div className="flex justify-end sm:col-span-2 xl:col-span-4">
            <PrimaryButton disabled={loading || busy} loading={busy} onClick={loadPreview}>Load students</PrimaryButton>
          </div>
        </Card>
      )}

      {step === 2 && (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-sm text-muted">
              {fromYear?.name} · {fromClass ? classLabel(fromClass) : "Source class"}
              <FiArrowRight className="mx-2 inline" aria-hidden="true" />
              {toYear?.name} · {toClass ? classLabel(toClass) : "Destination class"}
            </p>
            <SecondaryButton onClick={promoteAll} disabled={!students.length || Boolean(result)}>Promote all</SecondaryButton>
          </Card>
          <PremiumDataTable
            permissionModule="academic_year"
            columns={columns}
            data={students}
            loading={busy}
            error={error}
            title="Review students"
            subtitle="Choose Promote, Repeat, or Left school for each student."
            searchPlaceholder="Search students"
            globalFilterFields={["name", "admissionNo", "rollNumber"]}
            emptyTitle="No students in the selected class"
            emptyMessage="Choose another source class or confirm that this class has enrollments."
          />
          <div className="flex flex-wrap justify-between gap-2">
            <SecondaryButton onClick={() => setStep(1)}>Back</SecondaryButton>
            <PrimaryButton disabled={!students.length} onClick={() => setStep(3)}>Review promotion</PrimaryButton>
          </div>
        </>
      )}

      {step === 3 && (
        <Card className="space-y-5 p-5">
          {result ? (
            <>
              <div>
                <h2 className="text-section-title font-semibold text-[var(--color-text)]">Promotion results</h2>
                <p className="mt-1 text-sm text-muted">Completed records remain available in promotion history and the source-year records are retained.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {[
                  ["Promoted", result.promoted || 0, "success"],
                  ["Repeated", result.repeated || 0, "warning"],
                  ["Left school", result.left || 0, "neutral"],
                  ["Failed", result.failed?.length || 0, result.failed?.length ? "danger" : "success"],
                ].map(([label, value, tone]) => (
                  <div key={label} className="rounded-control border border-[var(--color-border)] p-4">
                    <StatusBadge tone={tone}>{label}</StatusBadge>
                    <p className="mt-3 text-stat-number font-bold tabular-nums text-[var(--color-text)]">{value}</p>
                  </div>
                ))}
              </div>
              {result.failed?.length > 0 && (
                <ul role="alert" className="space-y-2 rounded-control border border-danger/30 bg-danger/5 p-4 text-sm text-danger">
                  {result.failed.map((item) => <li key={item.studentId}>{item.studentName}: {item.message}</li>)}
                </ul>
              )}
              <div className="flex flex-wrap gap-2 text-sm" aria-label="Selected action totals">
                <StatusBadge tone="success">{result.selectedCounts?.promote ?? actionCounts.promote} selected to promote</StatusBadge>
                <StatusBadge tone="warning">{result.selectedCounts?.repeat ?? actionCounts.repeat} selected to repeat</StatusBadge>
                <StatusBadge tone="neutral">{result.selectedCounts?.left ?? actionCounts.left} selected to leave</StatusBadge>
              </div>
              <div className="space-y-2">
                {["promoted", "repeated", "left"].map((status) => {
                  const records = (result.results || []).filter((item) => item.status === status);
                  if (!records.length) return null;
                  return (
                    <div key={status} className="rounded-control border border-[var(--color-border)] p-3">
                      <h3 className="mb-2 text-sm font-semibold capitalize text-[var(--color-text)]">{status.replace("_", " ")}</h3>
                      <ul className="space-y-1 text-sm text-muted">
                        {records.map((item) => (
                          <li key={item.studentId}>
                            {item.studentName}{item.message ? ` — ${item.message}` : ""}
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <PrimaryButton onClick={() => { setStep(1); setStudents([]); setResult(null); }}>Start another promotion</PrimaryButton>
              </div>
            </>
          ) : (
            <>
              <div>
                <h2 className="text-section-title font-semibold text-[var(--color-text)]">Confirm promotion</h2>
                <p className="mt-1 text-sm text-muted">Review the totals before creating next-year enrollments. Existing attendance and fee records are not moved.</p>
              </div>
              <p className="text-sm text-[var(--color-text)]">
                {fromYear?.name} · {fromClass ? classLabel(fromClass) : ""} <FiArrowRight className="mx-2 inline" aria-hidden="true" />
                {toYear?.name} · {toClass ? classLabel(toClass) : ""}
              </p>
              <div className="flex flex-wrap gap-2 text-sm">
                <StatusBadge tone="success">{actionCounts.promote} promote</StatusBadge>
                <StatusBadge tone="warning">{actionCounts.repeat} repeat</StatusBadge>
                <StatusBadge tone="neutral">{actionCounts.left} left school</StatusBadge>
              </div>
              <div className="flex justify-between gap-2">
                <SecondaryButton onClick={() => setStep(2)}>Back</SecondaryButton>
                <PrimaryButton disabled={!students.length || busy} loading={busy} onClick={() => setConfirmOpen(true)}>Confirm promotion</PrimaryButton>
              </div>
            </>
          )}
        </Card>
      )}

      <ConfirmPopup
        visible={confirmOpen}
        onHide={() => setConfirmOpen(false)}
        header="Run student promotion?"
        message={`This will apply ${students.length} student decisions. Existing attendance and fee records remain linked to ${fromYear?.name || "the source year"}.`}
        acceptLabel="Run promotion"
        accept={runPromotion}
      />
      <Card className="space-y-4 p-5">
        <div>
          <h2 className="text-section-title font-semibold text-[var(--color-text)]">Promotion history</h2>
          <p className="mt-1 text-sm text-muted">Review completed runs and their student-level outcomes.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
          <Select label="Filter by academic year" value={historyYearId} onChange={(event) => setHistoryYearId(event.target.value)}>
            <option value="">All years</option>
            {years.map((year) => <option key={year._id} value={year._id}>{year.name}</option>)}
          </Select>
          <Select label="Filter by class and section" value={historyClassId} onChange={(event) => setHistoryClassId(event.target.value)}>
            <option value="">All classes</option>
            {classes.map((schoolClass) => <option key={schoolClass._id} value={schoolClass._id}>{classLabel(schoolClass)}</option>)}
          </Select>
          <div className="flex items-end">
            <SecondaryButton loading={historyLoading} onClick={loadHistory}>Apply filters</SecondaryButton>
          </div>
        </div>
        {historyError && <p role="alert" className="text-sm text-danger">{historyError}</p>}
        <PremiumDataTable
          permissionModule="academic_year"
          columns={[
            {
              field: "createdAt",
              header: "Run date",
              body: (run) => new Date(run.createdAt).toLocaleString(),
              style: { minWidth: "12rem" },
            },
            {
              field: "fromYearId",
              header: "From → to year",
              body: (run) => `${run.fromYearId?.name || "—"} → ${run.toYearId?.name || "—"}`,
              style: { minWidth: "11rem" },
            },
            {
              field: "fromClassId",
              header: "Classes",
              body: (run) => `${run.fromClassId ? classLabel(run.fromClassId) : "—"} → ${run.toClassId ? classLabel(run.toClassId) : "—"}`,
              style: { minWidth: "15rem" },
            },
            {
              field: "outcomeCounts",
              header: "Promoted · repeated · left · failed",
              body: (run) => {
                const counts = run.outcomeCounts || {};
                return `${counts.promoted || 0} · ${counts.repeated || 0} · ${counts.left || 0} · ${counts.failed || 0}`;
              },
              style: { minWidth: "14rem" },
            },
            {
              field: "results",
              header: "Student outcomes",
              body: (run) => (
                <ul className="max-h-32 space-y-1 overflow-y-auto text-sm">
                  {(run.results || []).map((item) => (
                    <li key={`${run._id}-${item.studentId}`}>
                      <span className="font-medium">{item.studentName}</span>
                      <span className="text-muted"> · {item.status}{item.message ? ` — ${item.message}` : ""}</span>
                    </li>
                  ))}
                </ul>
              ),
              style: { minWidth: "20rem" },
            },
          ]}
          data={history}
          loading={historyLoading}
          error={historyError}
          title="Promotion runs"
          globalFilterFields={["status"]}
          emptyTitle="No promotion runs found"
          emptyMessage="Runs will appear here after students are promoted, repeated, or marked as left."
        />
      </Card>
    </section>
  );
}

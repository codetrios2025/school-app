import Select from "react-select";
import { Link } from "react-router-dom";

const styles = {
  control: (base) => ({
    ...base,
    minHeight: 40,
    borderColor: "var(--color-border)",
    backgroundColor: "var(--color-card)",
    boxShadow: "none",
    "&:hover": { borderColor: "var(--color-accent)" },
  }),
  menu: (base) => ({ ...base, zIndex: 1500, backgroundColor: "var(--color-card)" }),
  menuPortal: (base) => ({ ...base, zIndex: 1500 }),
  option: (base, state) => ({
    ...base,
    backgroundColor: state.isFocused ? "var(--color-app-bg)" : "var(--color-card)",
    color: "var(--color-text)",
  }),
  singleValue: (base) => ({ ...base, color: "var(--color-text)" }),
  input: (base) => ({ ...base, color: "var(--color-text)" }),
};

export default function AdmissionsStaffSelect({
  staff = [],
  value = "",
  onChange,
  label = "Assigned staff",
  emptyLabel = "Unassigned",
}) {
  const options = [
    { value: "", name: emptyLabel, role: "" },
    ...staff.map((person) => ({
      value: person._id,
      name: person.name,
      role: person.role,
    })),
  ];
  const renderLabel = ({ name, role }) => (
    <span className="flex items-center justify-between gap-3">
      <span>{name}</span>
      {role && <span className="text-xs text-muted">· {role}</span>}
    </span>
  );

  return (
    <div>
      <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">{label}</label>
      <Select
        aria-label={label}
        options={options}
        value={options.find((option) => String(option.value) === String(value)) || options[0]}
        onChange={(option) => onChange(option?.value || "")}
        getOptionLabel={(option) => `${option.name} ${option.role}`}
        formatOptionLabel={renderLabel}
        isSearchable
        classNamePrefix="admissionsStaff"
        styles={styles}
        menuPortalTarget={typeof document === "undefined" ? undefined : document.body}
        menuPosition="fixed"
      />
      {staff.length === 1 && (
        <p className="mt-1 text-xs text-muted">
          Only you can be assigned. Add staff with the Admission Officer role{" "}
          <Link className="font-medium text-primary-700 underline" to="/users-staff">Users &amp; Staff</Link>
        </p>
      )}
    </div>
  );
}

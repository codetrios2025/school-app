import { useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import PageHeader from "../components/UI/PageHeader";
import PrimaryButton from "../components/UI/PrimaryButton";
import { loginSuccess } from "../features/auth/authSlice";
import API from "../services/api";
import { notify } from "../utils/toast.jsx";

export default function ChooseBranchPage() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const user = useSelector((state) => state.auth.user);
  const [selectedBranchId, setSelectedBranchId] = useState("");
  const [saving, setSaving] = useState(false);

  const chooseBranch = async () => {
    if (!selectedBranchId || saving) return;
    setSaving(true);
    try {
      const response = await API.post("/auth/switch-branch", {
        branchId: selectedBranchId,
      });
      dispatch(loginSuccess(response.data));
      notify.success("Branch selected");
      navigate(
        response.data.user.mustChangePassword ? "/change-password" : "/dashboard",
        { replace: true },
      );
    } catch (error) {
      notify.error(error.response?.data?.message || "Unable to select this branch");
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--color-app-bg)] px-4 py-8">
      <section className="w-full max-w-xl space-y-6 rounded-card border border-[var(--color-border)] bg-[var(--color-card)] p-5 shadow-card sm:p-8">
        <PageHeader
          title="Choose a branch"
          subtitle="Select the school branch you want to work in. You can switch branches later from the header."
          breadcrumbs={["Account", "Choose branch"]}
        />
        <div className="grid gap-3">
          {(user?.branches || []).map((branch) => (
            <label
              key={branch._id}
              className={`flex cursor-pointer items-start gap-3 rounded-card border p-4 transition-colors ${
                selectedBranchId === String(branch._id)
                  ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)]"
                  : "border-[var(--color-border)] hover:bg-[var(--color-app-bg)]"
              }`}
            >
              <input
                type="radio"
                name="branch"
                value={branch._id}
                checked={selectedBranchId === String(branch._id)}
                onChange={() => setSelectedBranchId(String(branch._id))}
                className="mt-1 accent-[var(--color-primary)]"
              />
              <span>
                <span className="block font-semibold text-[var(--color-text)]">{branch.name}</span>
                <span className="mt-1 block text-sm text-muted">{branch.slug}{branch.isMain ? " · Main campus" : ""}</span>
              </span>
            </label>
          ))}
        </div>
        <PrimaryButton
          className="w-full justify-center"
          disabled={!selectedBranchId || saving}
          onClick={chooseBranch}
        >
          {saving ? "Opening branch..." : "Continue"}
        </PrimaryButton>
      </section>
    </main>
  );
}

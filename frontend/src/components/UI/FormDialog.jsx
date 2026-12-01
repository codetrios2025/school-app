import React, { useId, useState } from "react";
import { Dialog } from "primereact/dialog";
import PrimaryButton from "./PrimaryButton";
import SecondaryButton from "./SecondaryButton";
import IconButton from "./IconButton";
import { FiX } from "react-icons/fi";

export default function FormDialog({
  visible,
  onHide,
  title,
  subtitle,
  children,
  onSubmit,
  saving = false,
  submitDisabled = false,
  submitLabel = "Save changes",
  cancelLabel = "Cancel",
  size = "md",
  footer: customFooter,
  formClassName = "",
  className = "",
  ...props
}) {
  const formId = useId();
  const [dirty, setDirty] = useState(false);

  const handleHide = () => {
    setDirty(false);
    onHide?.();
  };
  const footer = typeof customFooter === "function"
    ? customFooter({ formId, close: handleHide })
    : customFooter || (
    <div className="flex justify-end gap-2">
      <SecondaryButton onClick={handleHide} disabled={saving}>{cancelLabel}</SecondaryButton>
      <PrimaryButton type="submit" form={formId} loading={saving} disabled={submitDisabled}>
        {submitLabel}
      </PrimaryButton>
    </div>
  );

  return (
    <Dialog
      visible={visible}
      onHide={handleHide}
      header={(
        <div className="flex w-full items-start justify-between gap-4">
          <div className="premium-dialog-heading">
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <IconButton
            icon={<FiX aria-hidden="true" />}
            aria-label="Close dialog"
            size="sm"
            onClick={handleHide}
          />
        </div>
      )}
      footer={footer}
      modal
      draggable={false}
      resizable={false}
      closable={false}
      dismissableMask={!dirty}
      className={`premium-dialog premium-dialog--${size} ${className}`}
      contentClassName="premium-dialog-content"
      breakpoints={{ "640px": "calc(100vw - 2rem)" }}
      {...props}
    >
      <form
        id={formId}
        onSubmit={async (event) => {
          event.preventDefault();
          const result = await onSubmit?.(event);
          if (result === true) setDirty(false);
        }}
        onChangeCapture={() => setDirty(true)}
        onInvalidCapture={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          window.setTimeout(() => {
            const firstInvalid = form.querySelector(":invalid");
            firstInvalid?.focus?.();
            firstInvalid?.scrollIntoView?.({ block: "center", behavior: "smooth" });
          }, 0);
        }}
        className={`premium-dialog-form grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2 md:gap-y-6 ${formClassName}`}
      >
        {children}
      </form>
    </Dialog>
  );
}

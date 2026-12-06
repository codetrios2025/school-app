import React from "react";
import { ConfirmDialog } from "primereact/confirmdialog";
import { FiX } from "react-icons/fi";
import IconButton from "./IconButton";

export default function ConfirmPopup({
  visible,
  onHide,
  message = "Are you sure you want to continue?",
  header = "Please confirm",
  accept,
  acceptLoading = false,
  acceptDisabled = false,
  reject,
  acceptLabel = "Confirm",
  rejectLabel = "Cancel",
  acceptClassName = "p-button-sm p-button-danger premium-confirm-danger",
  rejectClassName = "p-button-sm p-button-outlined premium-confirm-cancel",
  acceptIcon,
  ...props
}) {
  return (
    <ConfirmDialog
      visible={visible}
      onHide={onHide}
      message={message}
      header={(
        <div className="flex w-full items-center justify-between gap-4">
          <span>{header}</span>
          <IconButton
            icon={<FiX aria-hidden="true" />}
            aria-label="Close confirmation"
            size="sm"
            onClick={onHide}
          />
        </div>
      )}
      icon="pi pi-exclamation-triangle"
      closable={false}
      accept={() => {
        if (!acceptDisabled && !acceptLoading) accept?.();
      }}
      reject={reject ?? onHide}
      acceptLabel={acceptLabel}
      rejectLabel={rejectLabel}
      acceptClassName={acceptClassName}
      rejectClassName={rejectClassName}
      acceptIcon={acceptLoading ? "pi pi-spin pi-spinner" : acceptIcon}
      className="premium-confirm-dialog"
      {...props}
      pt={{
        ...props.pt,
        acceptButton: {
          ...props.pt?.acceptButton,
          disabled: acceptDisabled || acceptLoading,
        },
      }}
    />
  );
}

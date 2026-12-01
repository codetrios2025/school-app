import React from "react";
import { Dialog } from "primereact/dialog";
import { FiUser } from "react-icons/fi";
import PrimaryButton from "./PrimaryButton";
import SecondaryButton from "./SecondaryButton";
import IconButton from "./IconButton";
import { FiX } from "react-icons/fi";

export default function ViewDialog({
  visible,
  onHide,
  title,
  subtitle,
  avatar,
  status,
  children,
  onEdit,
  editLabel = "Edit",
  size = "md",
}) {
  const header = (
    <div className="premium-dialog-view-heading">
      <span className="premium-dialog-avatar" aria-hidden="true">
        {avatar || <FiUser />}
      </span>
      <div className="min-w-0 flex-1">
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {status}
      <IconButton
        icon={<FiX aria-hidden="true" />}
        aria-label="Close dialog"
        size="sm"
        onClick={onHide}
      />
    </div>
  );
  const footer = (
    <div className="flex justify-end gap-2">
      <SecondaryButton onClick={onHide}>Close</SecondaryButton>
      {onEdit && <PrimaryButton onClick={onEdit}>{editLabel}</PrimaryButton>}
    </div>
  );

  return (
    <Dialog
      visible={visible}
      onHide={onHide}
      header={header}
      footer={footer}
      modal
      draggable={false}
      resizable={false}
      closable={false}
      className={`premium-dialog premium-dialog--${size}`}
      contentClassName="premium-dialog-content premium-view-dialog-content"
      breakpoints={{ "640px": "calc(100vw - 2rem)" }}
    >
      <div className="premium-view-dialog-body">{children}</div>
    </Dialog>
  );
}

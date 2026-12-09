import React, { useMemo, useRef, useState } from "react";
import { Column } from "primereact/column";
import { DataTable } from "primereact/datatable";
import { FiAlertCircle, FiDownload, FiPlus, FiUsers } from "react-icons/fi";
import ConfirmPopup from "./ConfirmPopup";
import EmptyState from "./EmptyState";
import PremiumCard from "./PremiumCard";
import PrimaryButton from "./PrimaryButton";
import SearchInput from "./SearchInput";
import SecondaryButton from "./SecondaryButton";
import SkeletonLoader from "./SkeletonLoader";
import { ActionCell } from "./tableTemplates";
import { usePermission } from "../../features/auth/permissions";

function TableSkeleton({ columns, rows, hasActions, selectableRows }) {
  const count = columns.length + Number(hasActions) + Number(selectableRows);

  return (
    <div className="premium-table-skeleton overflow-x-auto" role="status" aria-label="Loading table records">
      <table className="w-full min-w-[720px] border-collapse text-left">
        <thead>
          <tr>
            {selectableRows && <th className="w-12" aria-hidden="true" />}
            {columns.map((column, index) => <th key={column.field || index}>{column.header}</th>)}
            {hasActions && <th className="text-right">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: rows }, (_, rowIndex) => (
            <tr key={rowIndex}>
              {Array.from({ length: count }, (_, cellIndex) => (
                <td key={cellIndex}><SkeletonLoader ariaHidden height="12px" width={cellIndex === 0 ? "48%" : "72%"} /></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <span className="sr-only">Loading</span>
    </div>
  );
}

export default function PremiumDataTable({
  columns = [],
  data = [],
  loading = false,
  title,
  subtitle,
  searchPlaceholder = "Search...",
  onAdd,
  addLabel = "Add New",
  onExport,
  hideExport = false,
  toolbarActions,
  filters,
  rowActions,
  emptyTitle = "No records found",
  emptyMessage = "There are no records to display.",
  rows = 10,
  rowsPerPageOptions = [10, 25, 50],
  error,
  onRetry,
  searchValue,
  onSearchChange,
  totalRecords,
  first = 0,
  lazy = false,
  onPage,
  sortField,
  sortOrder,
  onSort,
  scrollHeight,
  selectableRows = false,
  selection,
  onSelectionChange,
  dataKey = "_id",
  globalFilterFields,
  onRowClick,
  addIcon = <FiPlus aria-hidden="true" />,
  permissionModule,
}) {
  const dataTableRef = useRef(null);
  const [localSearch, setLocalSearch] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const canCreate = usePermission(permissionModule, "create");
  const canView = usePermission(
    permissionModule,
    rowActions?.permissionActions?.view || "view",
  );
  const canEdit = usePermission(
    permissionModule,
    rowActions?.permissionActions?.edit || "edit",
  );
  const canDelete = usePermission(
    permissionModule,
    rowActions?.permissionActions?.delete || "delete",
  );
  const canExport = usePermission(permissionModule, "export");
  const showAdd = onAdd && (!permissionModule || canCreate);
  const search = searchValue ?? localSearch;
  const hasActions = Boolean(
    (rowActions?.view && (!permissionModule || canView)) ||
    (rowActions?.edit && (!permissionModule || canEdit)) ||
    (rowActions?.delete && (!permissionModule || canDelete)) ||
    Boolean(rowActions?.moreActions),
  );
  const resolvedFilterFields = useMemo(
    () => globalFilterFields || columns.map((column) => column.filterField || column.field).filter(Boolean),
    [columns, globalFilterFields],
  );
  const dataTotal = totalRecords ?? data.length;

  const updateSearch = (event) => {
    const value = event.target.value;
    setLocalSearch(value);
    onSearchChange?.(value);
  };

  const exportRows = () => {
    if (onExport) {
      onExport();
      return;
    }
    dataTableRef.current?.exportCSV();
  };

  const confirmDelete = async () => {
    if (!deleteTarget || !rowActions?.delete) return;
    setConfirmingDelete(true);
    try {
      await rowActions.delete(deleteTarget);
    } finally {
      setConfirmingDelete(false);
      setDeleteTarget(null);
    }
  };

  return (
    <PremiumCard className="!overflow-hidden !p-0">
      <div className="premium-table-toolbar space-y-4 border-b border-[var(--color-border)] p-4 sm:p-6 xl:p-4">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            {title && <h2 className="premium-heading text-section-title font-semibold text-[var(--color-text)]">{title}</h2>}
            {subtitle && <p className="mt-1 text-muted-copy text-muted">{subtitle}</p>}
          </div>
          {showAdd && <PrimaryButton onClick={onAdd} icon={addIcon}>{addLabel}</PrimaryButton>}
        </div>
        <div className="flex min-w-0 flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center xl:flex-nowrap xl:gap-1">
            <SearchInput
              value={search}
              onChange={updateSearch}
              placeholder={searchPlaceholder}
              label={searchPlaceholder}
              className="w-full min-w-[260px] sm:w-[260px] sm:flex-none"
            />
            {filters && <div className="flex min-w-0 flex-wrap items-center gap-2 xl:gap-1 lg:flex-nowrap">{filters}</div>}
          </div>
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
            {toolbarActions}
            {!hideExport && (!permissionModule || canExport) && (
              <SecondaryButton className="premium-toolbar-control" onClick={exportRows} icon={<FiDownload aria-hidden="true" />}>Export</SecondaryButton>
            )}
          </div>
        </div>
      </div>

      {error ? (
        <div role="alert" className="flex flex-col items-center gap-3 px-4 py-8 text-center sm:px-6">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-danger/10 text-danger"><FiAlertCircle aria-hidden="true" /></span>
          <div>
            <h3 className="font-semibold text-[var(--color-text)]">Unable to load records</h3>
            <p className="mt-1 max-w-md text-sm text-muted">{error}</p>
          </div>
          {onRetry && <SecondaryButton onClick={onRetry}>Retry</SecondaryButton>}
        </div>
      ) : loading ? (
        <TableSkeleton columns={columns} rows={Math.min(rows, 8)} hasActions={hasActions} selectableRows={selectableRows} />
      ) : data.length === 0 ? (
        <EmptyState
          icon={<FiUsers />}
          title={emptyTitle}
          description={emptyMessage}
          action={showAdd && <PrimaryButton onClick={onAdd} icon={addIcon}>{addLabel}</PrimaryButton>}
        />
      ) : (
        <div className="min-w-0">
          <DataTable
            ref={dataTableRef}
            value={data}
            dataKey={dataKey}
            globalFilter={search}
            globalFilterFields={resolvedFilterFields}
            filterDisplay={columns.some((column) => column.filter) ? "menu" : undefined}
            selection={selectableRows ? selection : undefined}
            selectionMode={selectableRows ? "multiple" : undefined}
            onSelectionChange={selectableRows ? onSelectionChange : undefined}
            paginator
            first={first}
            rows={rows}
            rowsPerPageOptions={rowsPerPageOptions}
            totalRecords={dataTotal}
            lazy={lazy}
            onPage={onPage}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={onSort}
            currentPageReportTemplate="Showing {first}-{last} of {totalRecords}"
            paginatorClassName="premium-data-paginator"
            paginatorTemplate="CurrentPageReport FirstPageLink PrevPageLink PageLinks NextPageLink LastPageLink RowsPerPageDropdown"
            responsiveLayout="scroll"
            scrollable
            scrollHeight={scrollHeight}
            rowHover
            stripedRows={false}
            rowClassName={() => `premium-data-row${onRowClick ? " cursor-pointer hover:bg-[var(--color-app-bg)]" : ""}`}
            onRowClick={onRowClick ? (event) => {
              if (event.originalEvent?.target?.closest?.("button, a, input, select, textarea, [role='button']")) return;
              onRowClick(event.data, event);
            } : undefined}
            emptyMessage={(
              <EmptyState
                icon={<FiUsers />}
                title={emptyTitle}
                description={emptyMessage}
                action={showAdd && <PrimaryButton onClick={onAdd} icon={addIcon}>{addLabel}</PrimaryButton>}
              />
            )}
            className="premium-data-table"
          >
            {selectableRows && <Column key="selection" selectionMode="multiple" headerStyle={{ width: "3rem" }} />}
            {columns.map((column, index) => (
              <Column
                key={column.field || column.header || index}
                field={column.field}
                filterField={column.filterField}
                header={column.header}
                body={column.body}
                sortable={column.sortable !== false}
                filter={Boolean(column.filter)}
                filterElement={column.filterElement}
                showFilterMatchModes={column.showFilterMatchModes}
                className={column.className}
                headerClassName={column.headerClassName}
                bodyClassName={column.bodyClassName}
                style={column.style}
                pt={column.pt}
              />
            ))}
            {hasActions && (
              <Column
                header="ACTIONS"
                body={(rowData) => (
                  <ActionCell
                    rowData={rowData}
                    rowLabel={rowActions.getLabel?.(rowData) || "record"}
                    onView={
                      (!permissionModule || canView) &&
                      rowActions.canView?.(rowData) !== false
                        ? rowActions.view
                        : undefined
                    }
                    onEdit={
                      (!permissionModule || canEdit) &&
                      rowActions.canEdit?.(rowData) !== false
                        ? rowActions.edit
                        : undefined
                    }
                    onDeleteRequest={
                      (!permissionModule || canDelete) &&
                      rowActions.canDelete?.(rowData) !== false &&
                      rowActions.delete
                        ? setDeleteTarget
                        : undefined
                    }
                    moreActions={(!permissionModule || canEdit) ? rowActions.moreActions?.(rowData) : []}
                  />
                )}
                sortable={false}
                className="premium-actions-column"
                headerClassName="premium-actions-column"
              />
            )}
          </DataTable>
        </div>
      )}

      <ConfirmPopup
        visible={Boolean(deleteTarget)}
        onHide={() => setDeleteTarget(null)}
        header="Delete record?"
        message="This action cannot be undone. Do you want to delete this record?"
        acceptLabel={confirmingDelete ? "Deleting..." : "Delete"}
        accept={confirmDelete}
        reject={() => setDeleteTarget(null)}
      />
    </PremiumCard>
  );
}

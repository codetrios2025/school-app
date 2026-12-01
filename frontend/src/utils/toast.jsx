import { toast } from "react-hot-toast";
import AppToast from "../components/ui/AppToast.jsx";

const durations = {
  success: 3000,
  error: 5000,
  warning: 4000,
  info: 4000,
};

const titles = {
  success: "Success",
  error: "Error",
  warning: "Warning",
  info: "Info",
  loading: "Loading",
};

const fallbackMessage = "Something went wrong. Please try again.";
const visibleToastIds = new Map();
const toastAliases = new Map();

const aliasKey = (type, message) => `${type}:${message}`;

function releaseToast(id) {
  visibleToastIds.delete(id);
  for (const [key, alias] of toastAliases) {
    if (alias === id) toastAliases.delete(key);
  }
}

function errorText(error) {
  const serverMessage = error?.response?.data?.message;
  if (typeof serverMessage === "string" && serverMessage.trim()) return serverMessage;

  const message = typeof error === "string" ? error : error?.message;
  if (typeof message === "string" && message.trim()) {
    if (/network error|failed to fetch|network request failed/i.test(message)) {
      return fallbackMessage;
    }
    return message;
  }
  return fallbackMessage;
}

function messageText(message, type) {
  if (type === "error") return errorText(message);
  if (typeof message === "string" && message.trim()) return message;
  if (message instanceof Error && message.message) return message.message;
  return fallbackMessage;
}

function normalizeOptions(value) {
  if (typeof value === "string") return { title: value };
  return value || {};
}

function reserveToastId(id) {
  if (visibleToastIds.has(id)) return;

  if (visibleToastIds.size >= 3) {
    const oldestId = visibleToastIds.keys().next().value;
    if (oldestId) {
      releaseToast(oldestId);
      toast.dismiss(oldestId);
    }
  }
  visibleToastIds.set(id, true);
}

function show(type, message, optionsValue, { registerAlias = false } = {}) {
  const options = normalizeOptions(optionsValue);
  const text = messageText(message, type);
  const key = aliasKey(type, text);
  const id = options.id || toastAliases.get(key) || `school-toast:${key}`;
  reserveToastId(id);

  if (registerAlias) toastAliases.set(key, id);

  toast.custom(
    (currentToast) => (
      <AppToast
        type={type}
        title={options.title || titles[type]}
        message={text}
        visible={currentToast.visible}
        onDismiss={() => releaseToast(currentToast.id)}
        onClose={() => {
          releaseToast(currentToast.id);
          toast.dismiss(currentToast.id);
        }}
      />
    ),
    {
      id,
      duration: options.duration ?? durations[type] ?? Infinity,
      removeDelay: 160,
      ariaProps: {
        role: type === "error" ? "alert" : "status",
        "aria-live": type === "error" ? "assertive" : "polite",
      },
    },
  );
  return id;
}

function resolvePromiseResult(template, value, type) {
  const resolved = typeof template === "function" ? template(value) : template;
  if (resolved && typeof resolved === "object" && Object.prototype.hasOwnProperty.call(resolved, "type")) {
    const resolvedType = ["success", "error", "warning", "info"].includes(resolved.type)
      ? resolved.type
      : type;
    return {
      type: resolvedType,
      message: messageText(resolved.message, resolvedType),
    };
  }
  return {
    type,
    message: type === "error"
      ? resolved === undefined ? errorText(value) : errorText(resolved)
      : messageText(resolved, type),
  };
}

function promise(promiseValue, messages = {}, optionsValue) {
  const options = normalizeOptions(optionsValue);
  const loadingMessage = messageText(messages.loading, "loading");
  const promiseId = options.id || `school-toast:promise:${loadingMessage}`;

  show("loading", loadingMessage, {
    id: promiseId,
    title: options.loadingTitle || titles.loading,
    duration: Infinity,
  });

  return Promise.resolve(promiseValue).then(
    (result) => {
      const successToast = resolvePromiseResult(
        messages.success || "Completed successfully.",
        result,
        "success",
      );
      show(successToast.type, successToast.message, {
        id: promiseId,
        title: options.successTitle || options[`${successToast.type}Title`],
      }, { registerAlias: true });
      return result;
    },
    (error) => {
      const failureToast = resolvePromiseResult(messages.error, error, "error");
      show(failureToast.type, failureToast.message, {
        id: promiseId,
        title: options.errorTitle || options[`${failureToast.type}Title`],
      }, { registerAlias: true });
      throw error;
    },
  );
}

export const notify = {
  success: (message, options) => show("success", message, options),
  error: (message, options) => show("error", message, options),
  warning: (message, options) => show("warning", message, options),
  info: (message, options) => show("info", message, options),
  loading: (message, options) => show("loading", message, { ...normalizeOptions(options), duration: Infinity }),
  promise,
};

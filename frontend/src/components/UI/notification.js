let activeToast = null;

export const registerPrimeToast = (instance) => {
  activeToast = instance;
  return () => {
    if (activeToast === instance) activeToast = null;
  };
};

const showNotification = (severity, summary, detail, life = 3000) => {
  if (!activeToast) {
    throw new Error("The PrimeReact notification helper is not mounted.");
  }
  activeToast.show({ severity, summary, detail, life });
};

export const notification = {
  success: (detail, summary = "Success") => showNotification("success", summary, detail),
  error: (detail, summary = "Something went wrong") => showNotification("error", summary, detail),
  warning: (detail, summary = "Please note") => showNotification("warn", summary, detail),
  info: (detail, summary = "Information") => showNotification("info", summary, detail),
};

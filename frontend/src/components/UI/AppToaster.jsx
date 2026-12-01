import { useEffect, useState } from "react";
import { Toaster } from "react-hot-toast";

export default function AppToaster() {
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia("(max-width: 639px)").matches,
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 639px)");
    const updateViewport = (event) => setIsMobile(event.matches);
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  return (
    <Toaster
      position={isMobile ? "top-center" : "top-right"}
      gutter={12}
      containerClassName="app-toast-container"
      containerStyle={isMobile
        ? { top: 16, right: 16, left: 16, bottom: "auto" }
        : { top: 24, right: 24, left: "auto", bottom: "auto", width: 420 }}
      toastOptions={{
        duration: 4000,
        success: { duration: 3000 },
        error: { duration: 5000 },
        loading: { duration: Infinity },
        custom: { duration: 4000, removeDelay: 160 },
      }}
    />
  );
}

import React, { useEffect, useRef } from "react";
import { Toast as PrimeToastComponent } from "primereact/toast";
import { registerPrimeToast } from "./notification";

export default function PrimeToast({ position = "top-right" }) {
  const toastRef = useRef(null);

  useEffect(() => {
    const instance = toastRef.current;
    return registerPrimeToast(instance);
  }, []);

  return <PrimeToastComponent ref={toastRef} position={position} />;
}

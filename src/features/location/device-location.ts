import type { Coordinates } from "./places";

export interface DevicePosition extends Coordinates {
  /** Radius of 68% confidence, metres, as reported by the device. */
  readonly accuracyM: number;
}

export type DeviceLocationError = "unsupported" | "insecure" | "denied" | "unavailable" | "timeout";

export const DEVICE_LOCATION_ERROR_MN: Record<DeviceLocationError, string> = {
  unsupported: "Энэ утас эсвэл browser байршил тодорхойлохыг дэмжихгүй. Газрын нэрээр хайна уу.",
  insecure: "Байршил зөвхөн аюулгүй (https) холболтоор ажиллана. Газрын нэрээр хайна уу.",
  denied: "Байршлын зөвшөөрөл өгөөгүй байна. Утасны тохиргооноос зөвшөөрөх эсвэл газрын нэрээр хайна уу.",
  unavailable: "Байршил тодорхойлж чадсангүй. Гадаа, тэнгэр харагдах газар дахин оролдох эсвэл газрын нэрээр хайна уу.",
  timeout: "Байршил тодорхойлоход хэт удлаа. Дахин оролдох эсвэл газрын нэрээр хайна уу.",
};

/** Accuracy worse than this is shown with a warning (cell-tower or IP fix). */
export const LOW_ACCURACY_M = 2_000;

export class DeviceLocationFailure extends Error {
  readonly reason: DeviceLocationError;
  constructor(reason: DeviceLocationError) {
    super(DEVICE_LOCATION_ERROR_MN[reason]);
    this.reason = reason;
  }
}

/**
 * One position fix. A cached fix up to 2 minutes old is accepted so a slow
 * GPS cold start does not block someone who just located themselves.
 */
export function requestDevicePosition(timeoutMs = 15_000): Promise<DevicePosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new DeviceLocationFailure("unsupported"));
      return;
    }
    if (typeof window !== "undefined" && !window.isSecureContext) {
      reject(new DeviceLocationFailure("insecure"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracyM: position.coords.accuracy,
      }),
      (error) => reject(new DeviceLocationFailure(
        error.code === error.PERMISSION_DENIED ? "denied"
          : error.code === error.TIMEOUT ? "timeout"
            : "unavailable",
      )),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 120_000 },
    );
  });
}

import { HttpsError, onCall } from "firebase-functions/v2/https";
import { getStaffAvailability, getTotalDuration } from "./availability";

export const getAvailability = onCall(
  { region: "us-central1" },
  async (request) => {
    const { tenantId, staffId, dateIso, serviceIds } = request.data as {
      tenantId: string;
      staffId: string;
      dateIso: string;
      serviceIds: string[];
    };
    if (!tenantId || !staffId || !dateIso || !serviceIds?.length) {
      throw new HttpsError("invalid-argument", "Missing availability query parameters.");
    }
    const totalDurationMinutes = await getTotalDuration(tenantId, serviceIds);
    const slots = await getStaffAvailability({
      tenantId,
      staffId,
      dateIso,
      totalDurationMinutes,
    });
    return { slots, totalDurationMinutes };
  }
);

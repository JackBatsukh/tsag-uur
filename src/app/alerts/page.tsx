import type { Metadata } from "next";

import { AlertsPage } from "@/features/alerts/alerts-page";

export const metadata: Metadata = {
  title: "Цаг агаарын анхааруулга",
  description: "Зам, мал, тариалангийн аюултай цаг агаарын анхааруулгыг сонгосон байршилдаа авах.",
};

export default function Page() {
  return <AlertsPage />;
}

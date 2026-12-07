import type { Metadata } from "next";

import { FarmerMode } from "@/features/farmer-mode/farmer-mode";

import "../../features/farmer-mode/farmer.css";

export const metadata: Metadata = {
  title: "Тариаланч горим",
  description: "Талбайн хяруу, шүршлэг, тариалалт, хураалт, усалгааны цаг агаарын зөвлөмж — Open-Meteo урьдчилсан төлөв дээр.",
};

export default function FarmerPage() {
  return <FarmerMode />;
}

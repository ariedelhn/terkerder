import {
  Briefcase,
  Droplets,
  GraduationCap,
  HardHat,
  HeartPulse,
  Landmark,
  Shield,
  Store,
  Trash2,
  Truck,
  Wheat,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { SectorId, ServiceId } from "@/lib/sim/engine";

export const SECTOR_TEXT: Record<SectorId, string> = {
  housing: "text-gold",
  transport: "text-water",
  food: "text-ok",
  energy: "text-gold",
  services: "text-violet",
  government: "text-foreground",
  health: "text-coral",
  education: "text-water",
  law: "text-danger",
  office: "text-accent",
};

export const SECTOR_BAR: Record<SectorId, string> = {
  housing: "bg-gold",
  transport: "bg-water",
  food: "bg-ok",
  energy: "bg-gold",
  services: "bg-violet",
  government: "bg-foreground",
  health: "bg-coral",
  education: "bg-water",
  law: "bg-danger",
  office: "bg-accent",
};

export const SECTOR_ICON: Record<SectorId, LucideIcon> = {
  housing: HardHat,
  transport: Truck,
  food: Wheat,
  energy: Zap,
  services: Store,
  government: Landmark,
  health: HeartPulse,
  education: GraduationCap,
  law: Shield,
  office: Briefcase,
};

export function share(part: number, whole: number): string {
  if (whole <= 0) return "0%";
  return `${Math.round((part / whole) * 100)}%`;
}

export const SERVICE_ICON: Record<ServiceId, LucideIcon> = {
  power: Zap,
  water: Droplets,
  waste: Trash2,
};

export const SERVICE_TONE: Record<ServiceId, { text: string }> = {
  power: { text: "text-gold" },
  water: { text: "text-water" },
  waste: { text: "text-waste" },
};

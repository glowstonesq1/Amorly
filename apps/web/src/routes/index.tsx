import { createFileRoute } from "@tanstack/react-router";
import { ArcadeDashboard } from "@/screens/ArcadeDashboard";

export const Route = createFileRoute("/")({ component: ArcadeDashboard });

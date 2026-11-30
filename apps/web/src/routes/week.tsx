import { createFileRoute } from "@tanstack/react-router";
import { WeekScreen } from "@/screens/WeekScreen";

export const Route = createFileRoute("/week")({ component: WeekScreen });

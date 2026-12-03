import { createFileRoute } from "@tanstack/react-router";
import { RoadScreen } from "@/screens/RoadScreen";

export const Route = createFileRoute("/board")({ component: RoadScreen });

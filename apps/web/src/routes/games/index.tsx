import { createFileRoute } from "@tanstack/react-router";
import { GamesScreen } from "@/components/arcade/GamesScreen";

export const Route = createFileRoute("/games/")({ component: GamesScreen });

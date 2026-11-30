import { createFileRoute } from "@tanstack/react-router";
import { KeepsakeScreen } from "@/screens/KeepsakeScreen";

export const Route = createFileRoute("/keepsake")({ component: KeepsakeScreen });

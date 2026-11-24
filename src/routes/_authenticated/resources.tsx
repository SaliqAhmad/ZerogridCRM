import { LearningLayout } from "@/components/app/learning-layout";
import { createFileRoute } from "@tanstack/react-router";
import { BookOpen } from "lucide-react";

export const Route = createFileRoute("/_authenticated/resources")({
  component: () => <LearningLayout title="Resources" icon={BookOpen} />,
});

import { Navigate } from "react-router";
import type { RouteObject } from "react-router";
import { ConfidencePage } from "@/routes/confidence-page";
import { GoalPage } from "@/routes/goal-page";
import { Home } from "@/routes/home";
import { HomeworkLayout } from "@/routes/homework-layout";
import { ProblemPage } from "@/routes/problem-page";
import { ResumeHomework } from "@/routes/resume-homework";
import { RootLayout } from "@/routes/root-layout";
import { PageError, RouteError } from "@/routes/route-error";
import { StartVariant } from "@/routes/start-variant";
import { WrapUpPage } from "@/routes/wrap-up-page";

export const routes: RouteObject[] = [
  {
    element: <RootLayout />,
    children: [
      {
        errorElement: <PageError />,
        children: [
          { index: true, element: <Home /> },
          {
            path: "homework/:homeworkId",
            element: <HomeworkLayout />,
            children: [
              {
                // Inside the layout, so the homework list stays usable when one screen fails.
                errorElement: <RouteError />,
                children: [
                  { index: true, element: <ResumeHomework /> },
                  { path: "goal", element: <GoalPage /> },
                  { path: "problems/:problemId", element: <ProblemPage /> },
                  { path: "checks/:skill", element: <StartVariant kind="check" /> },
                  { path: "reviews/:skill", element: <StartVariant kind="review" /> },
                  { path: "confidence/:stage", element: <ConfidencePage /> },
                  { path: "wrap-up", element: <WrapUpPage /> },
                ],
              },
            ],
          },
          { path: "*", element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
];

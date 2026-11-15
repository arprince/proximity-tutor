// The homework panel: which homework this is, its reviews, and its list, goal first.

import { useNavigate } from "react-router";
import { HomeworkList } from "@/components/homework-list";
import { Notice } from "@/components/notice";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAppState } from "@/hooks/use-route-data";
import { paths } from "@/lib/paths";
import type { AppState, AssignmentView } from "@/lib/types";

function HomeworkPicker({ homeworkId, assignments }: { homeworkId: string; assignments: AppState["assignments"] }) {
  const navigate = useNavigate();
  return (
    <Select
      value={homeworkId}
      onValueChange={(id) => {
        void navigate(paths.homework(id));
      }}
    >
      <SelectTrigger aria-label="Homework" className="mb-2.5 w-full bg-surface text-base">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {assignments.map((a) => (
          <SelectItem key={a.id} value={a.id} className="text-base">
            {a.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function HomeworkNav({ homework }: { homework: AssignmentView }) {
  const { assignments } = useAppState();
  return (
    <section>
      {assignments.length > 1 && <HomeworkPicker homeworkId={homework.id} assignments={assignments} />}
      <h3 className="mb-1.5 text-base font-bold">{homework.title}</h3>
      {homework.notice && <Notice className="mb-2.5">{homework.notice}</Notice>}
      <HomeworkList homework={homework} />
    </section>
  );
}
